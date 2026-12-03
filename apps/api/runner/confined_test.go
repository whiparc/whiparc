package runner

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func symlinkOrSkip(t *testing.T, target, link string) {
	t.Helper()
	if err := os.Symlink(target, link); err != nil {
		t.Skipf("symlinks are not available here: %v", err)
	}
}

func mustWrite(t *testing.T, path, content string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func assertFile(t *testing.T, path, want string) {
	t.Helper()
	got, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != want {
		t.Errorf("%s = %q, want %q", path, got, want)
	}
}

// confinedFixture returns a confined directory and a sibling directory outside
// it, which nothing done through the confined directory may touch.
func confinedFixture(t *testing.T) (c *confinedDir, runDir, outside string) {
	t.Helper()
	t.Setenv(runnerUserEnv, "")
	base := accessibleDir(t)
	runDir = filepath.Join(base, "run")
	outside = filepath.Join(base, "outside")
	for _, dir := range []string{runDir, outside} {
		if err := os.Mkdir(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	c, err := openConfinedDir(runDir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { c.Close() })
	return c, runDir, outside
}

func TestConfinedWriteFileCreatesParentsAndReplaces(t *testing.T) {
	c, runDir, _ := confinedFixture(t)
	if err := c.writeFile("terraform/main.tf", []byte("one"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := c.writeFile("terraform/main.tf", []byte("two"), 0o644); err != nil {
		t.Fatal(err)
	}
	assertFile(t, filepath.Join(runDir, "terraform", "main.tf"), "two")
}

func TestConfinedWriteFileReplacesASymlinkInsteadOfWritingThroughIt(t *testing.T) {
	c, runDir, outside := confinedFixture(t)
	canary := filepath.Join(outside, "canary")
	mustWrite(t, canary, "original")
	symlinkOrSkip(t, canary, filepath.Join(runDir, "main.tf"))

	if err := c.writeFile("main.tf", []byte("new"), 0o644); err != nil {
		t.Fatal(err)
	}
	assertFile(t, canary, "original")
	assertFile(t, filepath.Join(runDir, "main.tf"), "new")
	if info, _ := os.Lstat(filepath.Join(runDir, "main.tf")); !info.Mode().IsRegular() {
		t.Errorf("main.tf is %v, want a regular file", info.Mode())
	}
}

func TestConfinedWriteFileReplacesAHardLinkInsteadOfWritingThroughIt(t *testing.T) {
	c, runDir, outside := confinedFixture(t)
	canary := filepath.Join(outside, "canary")
	mustWrite(t, canary, "original")
	if err := os.Link(canary, filepath.Join(runDir, "hosts.ini")); err != nil {
		t.Skipf("hard links are not available here: %v", err)
	}

	if err := c.writeFile("hosts.ini", []byte("new"), 0o644); err != nil {
		t.Fatal(err)
	}
	assertFile(t, canary, "original")
	assertFile(t, filepath.Join(runDir, "hosts.ini"), "new")
}

func TestConfinedRefusesToLeaveTheDirectory(t *testing.T) {
	c, runDir, outside := confinedFixture(t)
	symlinkOrSkip(t, outside, filepath.Join(runDir, "terraform"))

	for name, rel := range map[string]string{
		"through a symlinked directory": "terraform/main.tf",
		"parent traversal":              "../outside/main.tf",
		"absolute path":                 filepath.Join(outside, "main.tf"),
	} {
		t.Run(name, func(t *testing.T) {
			if err := c.writeFile(rel, []byte("x"), 0o644); err == nil {
				t.Error("writeFile succeeded")
			}
		})
	}
	if entries, _ := os.ReadDir(outside); len(entries) != 0 {
		t.Errorf("files were written outside the directory: %v", entries)
	}
}

func TestConfinedRemoveDoesNotFollowSymlinks(t *testing.T) {
	c, runDir, outside := confinedFixture(t)
	mustWrite(t, filepath.Join(outside, "keep"), "kept")
	symlinkOrSkip(t, outside, filepath.Join(runDir, "link"))

	if err := c.removeAll("link/keep"); err == nil {
		t.Error("removeAll through a symlinked directory succeeded")
	}
	if err := c.removeAll("link"); err != nil {
		t.Fatal(err)
	}
	assertFile(t, filepath.Join(outside, "keep"), "kept")
	if _, err := os.Lstat(filepath.Join(runDir, "link")); !os.IsNotExist(err) {
		t.Errorf("the symlink itself is still there: %v", err)
	}
}

func TestConfinedReadFileOnlyReadsRegularFiles(t *testing.T) {
	c, runDir, outside := confinedFixture(t)
	mustWrite(t, filepath.Join(outside, "target"), "outside")
	mustWrite(t, filepath.Join(runDir, "plain"), "inside")
	symlinkOrSkip(t, filepath.Join(outside, "target"), filepath.Join(runDir, "link"))

	if got, err := c.readFile("plain"); err != nil || string(got) != "inside" {
		t.Errorf("readFile(plain) = %q, %v", got, err)
	}
	if got, err := c.readFile("link"); err == nil {
		t.Errorf("readFile(link) = %q, nil; want an error", got)
	}
}

// The hydrator rewrites every config file in the run directory after Terraform
// and the client's own provisioners have run there.
func TestHydrationDoesNotRewriteFilesOutsideTheRunDirectory(t *testing.T) {
	installFakeTools(t) // its terraform prints {"public_ip": ...}
	base := accessibleDir(t)
	runDir := filepath.Join(base, "run")
	outside := filepath.Join(base, "outside")
	for _, dir := range []string{filepath.Join(runDir, "terraform"), filepath.Join(runDir, "ansible"), outside} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}

	const placeholder = "host={{ nodes.aws_instance_web_server.public_ip }}\n"
	const resolved = "host=203.0.113.10\n"
	mustWrite(t, filepath.Join(runDir, "ansible", "hosts.ini"), placeholder)

	linkedFile := filepath.Join(outside, "linked.ini")
	hardTarget := filepath.Join(outside, "hard.ini")
	linkedDirFile := filepath.Join(outside, "in-linked-dir.ini")
	for _, path := range []string{linkedFile, hardTarget, linkedDirFile} {
		mustWrite(t, path, placeholder)
	}
	symlinkOrSkip(t, linkedFile, filepath.Join(runDir, "ansible", "link.ini"))
	symlinkOrSkip(t, outside, filepath.Join(runDir, "linked-dir"))
	if err := os.Link(hardTarget, filepath.Join(runDir, "ansible", "hard.ini")); err != nil {
		t.Logf("hard links are not available here: %v", err)
	}

	if err := HydrateDynamicParameters(runDir, "terraform", nil); err != nil {
		t.Fatal(err)
	}

	assertFile(t, filepath.Join(runDir, "ansible", "hosts.ini"), resolved) // the case that must still work
	for _, path := range []string{linkedFile, hardTarget, linkedDirFile} {
		assertFile(t, path, placeholder)
	}
	if info, err := os.Lstat(filepath.Join(runDir, "ansible", "link.ini")); err != nil || info.Mode()&os.ModeSymlink == 0 {
		t.Errorf("the symlink in the run directory was replaced: %v, %v", info, err)
	}
}

func TestSecretsDirHoldsPrivateFilesAndRemovesThemAll(t *testing.T) {
	t.Setenv(runnerUserEnv, "")
	s, err := newSecretsDir()
	if err != nil {
		t.Fatal(err)
	}
	path, err := s.write("key", []byte("secret"))
	if err != nil {
		t.Fatal(err)
	}
	assertFile(t, path, "secret")
	if !strings.HasPrefix(filepath.Base(filepath.Dir(path)), "whiparc-run-") {
		t.Errorf("credential directory %s is not a per-run temporary directory", filepath.Dir(path))
	}
	if _, err := s.write("key", []byte("again")); err == nil {
		t.Error("writing an existing credential file succeeded; it must be created exclusively")
	}
	s.remove()
	if _, err := os.Stat(s.path); !os.IsNotExist(err) {
		t.Errorf("the credential directory is still there: %v", err)
	}
}

// The workspace's own bookkeeping goes through confined directories too: a run's
// content owns the workspace and can leave links where the API will next look.
func TestWorkspaceBookkeepingNeverFollowsPlantedLinks(t *testing.T) {
	base := t.TempDir()
	outside := filepath.Join(base, "outside")
	ws := workspace{root: base, projectID: "p", target: targetSandbox, dir: filepath.Join(base, "ws")}
	for _, dir := range []string{outside, ws.dir} {
		if err := os.Mkdir(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	canary := filepath.Join(outside, "main.tf")
	mustWrite(t, canary, managedStateBucket)
	symlinkOrSkip(t, canary, filepath.Join(ws.dir, appliedMarker))
	symlinkOrSkip(t, outside, filepath.Join(ws.dir, "terraform"))
	symlinkOrSkip(t, outside, filepath.Join(ws.dir, "ansible"))
	symlinkOrSkip(t, outside, filepath.Join(ws.dir, "plan"))

	if got := ws.appliedState(); got != "" {
		t.Errorf("appliedState read through a link: %q", got)
	}
	if ws.usesManagedBucket(ws.terraformDir()) {
		t.Error("usesManagedBucket read through a link")
	}
	if err := ws.removeTerraformConfig("terraform"); err == nil {
		t.Error("removeTerraformConfig followed a link out of the workspace")
	}
	if err := ws.markApplied(stateInLocal); err != nil {
		t.Fatal(err)
	}
	if err := ws.clearRunFiles(); err != nil {
		t.Fatal(err)
	}
	cleanup, err := ws.preparePlanDir("# plan", nil, "localhost")
	if err == nil {
		t.Error("preparePlanDir read the state through a link out of the workspace")
	}
	cleanup()

	assertFile(t, canary, managedStateBucket)
	if entries, err := os.ReadDir(outside); err != nil || len(entries) != 1 {
		t.Errorf("the directory outside the workspace changed: %v, %v", entries, err)
	}
}
