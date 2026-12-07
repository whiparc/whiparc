package runner

import (
	"fmt"
	"os"
	"strings"
	"sync"
	"testing"
)

// helperModeEnv switches the test binary into a tiny helper process so that
// spawnCommand can be exercised without relying on external executables.
const helperModeEnv = "WHIPARC_SPAWN_TEST_HELPER"

const (
	helperLines  = 500
	helperSecret = "supersecret-token"
)

// runSpawnHelper is the helper process: it reports whether this process was
// started as one, and the exit code to end with. TestMain (child_process_test.go)
// calls it.
func runSpawnHelper() (int, bool) {
	mode := os.Getenv(helperModeEnv)
	if mode != "flood" && mode != "fail" {
		return 0, false
	}
	// Write a lot to both streams, then exit immediately.
	for i := 0; i < helperLines; i++ {
		fmt.Fprintf(os.Stdout, "out %d %s\n", i, helperSecret)
		fmt.Fprintf(os.Stderr, "err %d\n", i)
	}
	if mode == "fail" {
		return 3, true
	}
	return 0, true
}

// runHelper runs spawnCommand against the helper process and returns every
// line delivered to logChan together with spawnCommand's error.
func runHelper(t *testing.T, mode string) ([]string, error) {
	t.Helper()
	logChan := make(chan string, 16)
	var (
		mu    sync.Mutex
		lines []string
		done  = make(chan struct{})
	)
	go func() {
		defer close(done)
		for l := range logChan {
			mu.Lock()
			lines = append(lines, l)
			mu.Unlock()
		}
	}()

	redactor := &SecretRedactor{secrets: []string{helperSecret}}
	err := spawnCommand(os.Args[0], []string{"-test.run=^$"}, "", []string{helperModeEnv + "=" + mode}, redactor, logChan)
	close(logChan)
	<-done
	return lines, err
}

// Regression test: spawnCommand used to close its output channel as soon as
// cmd.Wait returned, while the scanner goroutines could still be sending
// ("send on closed channel" / data race under -race) or have lost lines.
func TestSpawnCommandDeliversAllOutputBeforeReturning(t *testing.T) {
	for i := 0; i < 50; i++ {
		lines, err := runHelper(t, "flood")
		if err != nil {
			t.Fatalf("iteration %d: unexpected error: %v", i, err)
		}
		// One "Executing" line plus every stdout and stderr line.
		if want := 1 + 2*helperLines; len(lines) != want {
			t.Fatalf("iteration %d: got %d log lines, want %d", i, len(lines), want)
		}
		for _, l := range lines {
			if strings.Contains(l, helperSecret) {
				t.Fatalf("iteration %d: secret not redacted in %q", i, l)
			}
		}
	}
}

func TestSpawnCommandReportsExitCode(t *testing.T) {
	lines, err := runHelper(t, "fail")
	if err == nil || err.Error() != "command failed with exit code 3" {
		t.Fatalf("got error %v, want exit code 3 failure", err)
	}
	if want := 1 + 2*helperLines; len(lines) != want {
		t.Fatalf("got %d log lines, want %d", len(lines), want)
	}
}

func TestSpawnCommandStartError(t *testing.T) {
	logChan := make(chan string, 4)
	err := spawnCommand("whiparc-definitely-not-a-real-binary", nil, "", nil, nil, logChan)
	if err == nil {
		t.Fatal("expected a start error for a missing executable")
	}
}
