//go:build unix

package runner

import (
	"os"
	"os/exec"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"
)

// processAlive reports whether pid is a running process. A zombie that nothing
// has reaped, such as an orphan in a container whose PID 1 never waits, is not.
func processAlive(pid int) bool {
	if syscall.Kill(pid, 0) != nil {
		return false
	}
	stat, err := os.ReadFile("/proc/" + strconv.Itoa(pid) + "/stat")
	if err != nil {
		return true
	}
	fields := strings.Fields(string(stat[strings.LastIndexByte(string(stat), ')')+1:]))
	return len(fields) == 0 || fields[0] != "Z"
}

func waitUntilGone(t *testing.T, pid int) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for processAlive(pid) {
		if time.Now().After(deadline) {
			t.Fatalf("process %d is still running", pid)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func TestKillProcessGroupEndsWhatTheCommandLeftRunning(t *testing.T) {
	cmd := exec.Command("sh", "-c", "sleep 300 >/dev/null 2>&1 & echo $!")
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	out, err := cmd.Output()
	if err != nil {
		t.Fatal(err)
	}
	pid, err := strconv.Atoi(strings.TrimSpace(string(out)))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = syscall.Kill(pid, syscall.SIGKILL) })
	if !processAlive(pid) {
		t.Fatal("the background process is not running before the kill")
	}

	killProcessGroup(cmd)
	waitUntilGone(t, pid)
}

func TestKillProcessGroupLeavesACommandWithoutItsOwnGroupAlone(t *testing.T) {
	cmd := exec.Command("sh", "-c", "sleep 300 >/dev/null 2>&1 & echo $!")
	out, err := cmd.Output()
	if err != nil {
		t.Fatal(err)
	}
	pid, _ := strconv.Atoi(strings.TrimSpace(string(out)))
	t.Cleanup(func() { _ = syscall.Kill(pid, syscall.SIGKILL) })

	killProcessGroup(cmd) // would signal our own group if it trusted Pid blindly
	if !processAlive(pid) {
		t.Error("a process outside any group of its own was killed")
	}
}

// A background process that keeps the output pipes open must neither hold up the
// run nor crash the API: the scanners used to send on a channel that Wait's
// goroutine had already closed.
func TestSpawnCommandDoesNotWaitForBackgroundProcesses(t *testing.T) {
	t.Setenv(runnerUserEnv, "")
	done := make(chan error, 1)
	go func() {
		logChan := make(chan string, 100)
		done <- spawnCommand("sh", []string{"-c", "echo started; sleep 4 & exit 0"}, ".", nil, nil, logChan)
	}()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("spawnCommand waited for the background process")
	}
}
