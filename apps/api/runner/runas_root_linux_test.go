//go:build linux

package runner

// These tests switch to a real account, so they need root and skip otherwise.
// Run them in a container, from this directory, with a test binary built for
// Linux:
//
//	GOOS=linux go test -c -o runner.test .
//	docker run --rm --network none -v "$PWD:/src:ro" -w /src --entrypoint sh <image with useradd> -c '
//	    useradd --system --uid 10001 --user-group --create-home runner &&
//	    WHIPARC_TEST_RUNNER_USER=runner /src/runner.test -test.v'
//
// Without WHIPARC_TEST_RUNNER_USER the runner-account cases of the tests in
// runas_test.go skip.

import (
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"testing"
)

func ownerOfPath(t *testing.T, path string) (uid int) {
	t.Helper()
	info, err := os.Lstat(path)
	if err != nil {
		t.Fatal(err)
	}
	uid, _, _, ok := ownerOf(info)
	if !ok {
		t.Fatalf("no owner for %s", path)
	}
	return uid
}

// startVictim starts a root-owned process with a secret in its environment, as
// the API has, and tells the fake tools where to find it. Call it after
// installFakeTools.
func startVictim(t *testing.T) {
	t.Helper()
	victim := exec.Command("sleep", "300")
	victim.Env = []string{"JWT_SECRET=victim-secret"}
	if err := victim.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = victim.Process.Kill(); _ = victim.Wait() })
	binDir := filepath.SplitList(os.Getenv("PATH"))[0]
	if err := os.WriteFile(filepath.Join(binDir, victimPIDFile), []byte(strconv.Itoa(victim.Process.Pid)), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestEveryProcessRunsAsTheRunnerAccountSeparateFromTheAPI(t *testing.T) {
	setAPISecrets(t)
	calls := installFakeTools(t)
	startVictim(t)
	id := useRunnerAccount(t)
	workDir := accessibleDir(t)
	t.Chdir(workDir)

	// A run directory as an older API left it: everything owned by root, and a
	// hard link to a root-only file that the runner account must not end up owning.
	runDir := filepath.Join(workDir, "data", "workspace", "projects", testProjectID, targetLive)
	if err := os.MkdirAll(filepath.Join(runDir, "terraform", ".terraform"), 0o755); err != nil {
		t.Fatal(err)
	}
	mustWrite(t, filepath.Join(runDir, "terraform", "terraform.tfstate"), "{}")
	secret := filepath.Join(workDir, "root-only")
	if err := os.WriteFile(secret, []byte("root's"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Link(secret, filepath.Join(runDir, "linked-secret")); err != nil {
		t.Fatal(err)
	}

	runTestPipeline(t, allPhasesCanvas, allPhasesFiles(), "deploy", perRunEnv(), nil)

	got := calls()
	if len(got) == 0 {
		t.Fatal("no process was started")
	}
	for _, call := range got {
		assertNoAPISecrets(t, call)
		if call.Uid != id.UID || call.Gid != id.GID {
			t.Errorf("%q ran as uid %d gid %d, want %d %d", call, call.Uid, call.Gid, id.UID, id.GID)
		}
		if len(call.Groups) != 0 {
			t.Errorf("%q has supplementary groups %v", call, call.Groups)
		}
		if call.Pgid != call.Pid {
			t.Errorf("%q is in process group %d, want a group of its own (%d)", call, call.Pgid, call.Pid)
		}
		if call.VictimEnvReadable {
			t.Errorf("%q could read the environment of a root process", call)
		}
		if !call.CwdWritable {
			t.Errorf("%q could not write its working directory", call)
		}
		assertEnv(t, call, "HOME", id.Home)
		assertEnv(t, call, "USER", id.Name)
		assertEnv(t, call, "LOGNAME", id.Name)
	}

	// Handing the directory over reached the old files, and only them.
	for _, path := range []string{
		filepath.Join(runDir, "terraform", "terraform.tfstate"),
		filepath.Join(runDir, "terraform", "main.tf"),
		filepath.Join(runDir, "ansible", "hosts.ini"),
		runDir,
	} {
		if uid := ownerOfPath(t, path); uid != id.UID {
			t.Errorf("%s is owned by uid %d, want the runner account (%d)", path, uid, id.UID)
		}
	}
	if uid := ownerOfPath(t, secret); uid != 0 {
		t.Errorf("a root-only file is now owned by uid %d: handing over followed a hard link", uid)
	}
}

// The control for the test above: as the API's own user a child can read the
// API's environment, which is why the account exists.
func TestWithoutARunnerAccountChildrenCanReadARootProcess(t *testing.T) {
	if os.Geteuid() != 0 {
		t.Skip("needs root")
	}
	calls := installFakeTools(t)
	startVictim(t)
	workDir := accessibleDir(t)
	if err := spawnCommand("git", []string{"status"}, workDir, nil, nil, make(chan string, 10)); err != nil {
		t.Fatal(err)
	}
	got := calls()
	if len(got) != 1 || !got[0].VictimEnvReadable {
		t.Errorf("calls = %v; want one that could read /proc/<pid>/environ of a root process", got)
	}
}

func TestHandOverNeverFollowsSymlinksOrHardLinks(t *testing.T) {
	id := useRunnerAccount(t)
	base := accessibleDir(t)
	runDir := filepath.Join(base, "run")
	outside := filepath.Join(base, "outside")
	for _, dir := range []string{runDir, outside} {
		if err := os.Mkdir(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	outsideFile := filepath.Join(outside, "file")
	hardTarget := filepath.Join(outside, "hard")
	mustWrite(t, outsideFile, "x")
	mustWrite(t, hardTarget, "y")
	symlinkOrSkip(t, outsideFile, filepath.Join(runDir, "link-to-file"))
	symlinkOrSkip(t, outside, filepath.Join(runDir, "link-to-dir"))
	if err := os.Link(hardTarget, filepath.Join(runDir, "hard")); err != nil {
		t.Fatal(err)
	}

	c, err := openConfinedDir(runDir)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	if err := c.handOver(); err != nil {
		t.Fatal(err)
	}

	for _, path := range []string{outside, outsideFile, hardTarget, filepath.Join(runDir, "hard")} {
		if uid := ownerOfPath(t, path); uid != 0 {
			t.Errorf("%s was given to uid %d", path, uid)
		}
	}
	// The symlinks themselves are entries of the run directory.
	for _, name := range []string{"link-to-file", "link-to-dir"} {
		if uid := ownerOfPath(t, filepath.Join(runDir, name)); uid != id.UID {
			t.Errorf("%s is owned by uid %d, want %d", name, uid, id.UID)
		}
	}
}

func TestSpawnCommandRemovesProcessesTheRunnerAccountLeftBehind(t *testing.T) {
	useRunnerAccount(t)
	dir := accessibleDir(t)
	if err := os.Chmod(dir, 0o777); err != nil {
		t.Fatal(err)
	}
	pidFile := filepath.Join(dir, "pid")

	err := spawnCommand("sh", []string{"-c", "sleep 300 >/dev/null 2>&1 & echo $! > " + pidFile}, dir, nil, nil, make(chan string, 10))
	if err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(pidFile)
	if err != nil {
		t.Fatal(err)
	}
	pid, err := strconv.Atoi(strings.TrimSpace(string(data)))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = syscall.Kill(pid, syscall.SIGKILL) })
	waitUntilGone(t, pid)
}

// A process the runner account starts cannot signal the API, which is root.
func TestRunnerAccountCannotSignalTheAPI(t *testing.T) {
	useRunnerAccount(t)
	dir := accessibleDir(t)
	err := spawnCommand("sh", []string{"-c", "kill -0 " + strconv.Itoa(os.Getpid())}, dir, nil, nil, make(chan string, 10))
	if err == nil {
		t.Error("a child running as the runner account could signal the API process")
	}
	if _, err := exec.LookPath("sh"); err != nil {
		t.Skip("no sh")
	}
}
