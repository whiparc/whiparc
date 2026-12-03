package runner

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// useRunnerAccount switches the test to a real runner account. It needs root and
// an existing account named by WHIPARC_TEST_RUNNER_USER, so it skips in an
// ordinary `go test`. The container run in runas_root_linux_test.go provides
// both.
func useRunnerAccount(t *testing.T) *runnerIdentity {
	t.Helper()
	name := os.Getenv("WHIPARC_TEST_RUNNER_USER")
	if os.Geteuid() != 0 || name == "" {
		t.Skip("needs root and WHIPARC_TEST_RUNNER_USER; see runas_root_linux_test.go")
	}
	t.Setenv(runnerUserEnv, name)
	id, err := configuredRunner()
	if err != nil {
		t.Fatal(err)
	}
	return id
}

func TestConfiguredRunnerIsOffWhenUnset(t *testing.T) {
	for _, value := range []string{"", "  "} {
		t.Setenv(runnerUserEnv, value)
		if id, err := configuredRunner(); id != nil || err != nil {
			t.Errorf("configuredRunner() with %q = %v, %v; want nil, nil", value, id, err)
		}
	}
}

func TestConfiguredRunnerIsAnErrorWhenTheAPICannotSwitchUser(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root can switch user")
	}
	t.Setenv(runnerUserEnv, "runner")
	if id, err := configuredRunner(); err == nil {
		t.Errorf("configuredRunner() = %v, nil; want an error for a non-root API", id)
	}
}

func TestUnusableRunnerAccountFailsClosed(t *testing.T) {
	calls := installFakeTools(t)
	t.Chdir(accessibleDir(t))
	t.Setenv(runnerUserEnv, "no-such-user-for-whiparc-tests")

	t.Run("command", func(t *testing.T) {
		logChan := make(chan string, 10)
		if err := spawnCommand("terraform", []string{"version"}, ".", nil, nil, logChan); err == nil {
			t.Error("spawnCommand succeeded; want it to refuse to run as the API's own user")
		}
	})

	t.Run("pipeline", func(t *testing.T) {
		status, logs := runPipelineStatus(allPhasesCanvas, allPhasesFiles(), "deploy", perRunEnv(), nil)
		if status != "FAILED" {
			t.Errorf("status = %q, want FAILED", status)
		}
		if !strings.Contains(logs, runnerUserEnv) {
			t.Errorf("log does not name %s:\n%s", runnerUserEnv, logs)
		}
	})

	if got := calls(); len(got) != 0 {
		t.Errorf("processes were started: %v", got)
	}
}

func TestChildEnvForRunnerAccount(t *testing.T) {
	t.Setenv("HOME", "/root")
	t.Setenv("USER", "root")
	t.Setenv("LOGNAME", "root")
	id := &runnerIdentity{Name: "runner", UID: 10001, GID: 10001, Home: "/home/runner"}

	call := toolCall{Env: childEnv(id, []string{"TF_LOG=INFO"})}
	assertEnv(t, call, "HOME", "/home/runner")
	assertEnv(t, call, "USER", "runner")
	assertEnv(t, call, "LOGNAME", "runner")
	assertEnv(t, call, "TF_LOG", "INFO")
}

func TestDescribeRunner(t *testing.T) {
	t.Setenv(runnerUserEnv, "")
	if got := describeRunner(false); got != "" {
		t.Errorf("outside Docker with no runner account: %q, want nothing", got)
	}
	if got := describeRunner(true); !strings.Contains(got, "[WARNING]") || !strings.Contains(got, runnerUserEnv) {
		t.Errorf("in Docker with no runner account: %q, want a warning naming %s", got, runnerUserEnv)
	}
	t.Setenv(runnerUserEnv, "no-such-user-for-whiparc-tests")
	if got := describeRunner(true); !strings.Contains(got, "[ERROR]") {
		t.Errorf("with an unusable runner account: %q, want an error", got)
	}
}

// The files the run writes, and the directories under them, belong to the
// runner account, which can leave anything in them. None of that may make the
// API write outside the run directory. Runs as the API's own user everywhere,
// and again with a real runner account where the tests have one.
func TestPipelineWritesNothingOutsideTheRunDirectoryThroughSymlinks(t *testing.T) {
	for _, mode := range []string{"own user", "runner account"} {
		for _, action := range []string{"plan", "deploy"} {
			t.Run(mode+"/"+action, func(t *testing.T) {
				calls := installFakeTools(t)
				if mode == "runner account" {
					useRunnerAccount(t)
				}
				workDir := accessibleDir(t)
				t.Chdir(workDir)

				outside := filepath.Join(workDir, "outside")
				if err := os.Mkdir(outside, 0o755); err != nil {
					t.Fatal(err)
				}
				runDir := filepath.Join("data", "workspace", "projects", testProjectID, targetLive)
				if err := os.MkdirAll(runDir, 0o755); err != nil {
					t.Fatal(err)
				}
				symlinkOrSkip(t, outside, filepath.Join(runDir, "terraform"))

				status, logs := runPipelineStatus(allPhasesCanvas, allPhasesFiles(), action, perRunEnv(), nil)
				if status != "FAILED" {
					t.Errorf("status = %q, want FAILED; logs:\n%s", status, logs)
				}
				entries, err := os.ReadDir(outside)
				if err != nil {
					t.Fatal(err)
				}
				if len(entries) != 0 {
					t.Errorf("the API wrote through the symlink: %v", entries)
				}
				if got := calls(); len(got) != 0 {
					t.Errorf("processes were started after the write failed: %v", got)
				}
			})
		}
	}
}

// Credentials sit in a directory of their own for the length of the run, are
// readable by the process that needs them, and are gone afterwards. Nothing
// secret is left in the run directory.
func TestRunCredentialsAreKeptOutsideTheRunDirectoryAndRemoved(t *testing.T) {
	for _, mode := range []string{"own user", "runner account"} {
		t.Run(mode, func(t *testing.T) {
			calls := installFakeTools(t)
			if mode == "runner account" {
				useRunnerAccount(t)
			}
			workDir := accessibleDir(t)
			t.Chdir(workDir)
			tmp := filepath.Join(workDir, "tmp")
			if err := os.Mkdir(tmp, 0o777); err != nil {
				t.Fatal(err)
			}
			t.Setenv("TMPDIR", tmp)
			t.Setenv("TMP", tmp)
			t.Setenv("TEMP", tmp)

			runTestPipeline(t, allPhasesCanvas, allPhasesFiles(), "deploy", perRunEnv(), nil)

			sawKey := false
			for _, call := range calls() {
				for path, readable := range call.Readable {
					sawKey = true
					if !strings.HasPrefix(path, tmp) {
						t.Errorf("%q was given a credential file outside the temporary directory: %s", call, path)
					}
					if !readable {
						t.Errorf("%q could not read its credential file %s", call, path)
					}
				}
			}
			if !sawKey {
				t.Error("no process was given a credential file")
			}

			if left, _ := os.ReadDir(tmp); len(left) != 0 {
				t.Errorf("credential files left behind: %v", left)
			}
			err := filepath.WalkDir("data", func(path string, d os.DirEntry, err error) error {
				if err != nil || d.IsDir() {
					return err
				}
				if content, err := os.ReadFile(path); err == nil && strings.Contains(string(content), "run-private-key") {
					t.Errorf("the private key was written into the run directory: %s", path)
				}
				return nil
			})
			if err != nil {
				t.Fatal(err)
			}
		})
	}
}
