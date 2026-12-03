package runner

import (
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

const pathsProject = "proj_paths"

// runWithFiles drives the real RunPipeline file-writing code against a workspace
// that lives entirely inside a temporary directory, with stand-in executables for
// Terraform. IS_DOCKER is cleared so the workspace resolves relative to the
// working directory, and the canvas is a live target with one Terraform node, so
// that both deploy and plan have something to write.
//
// It returns the final run status and the temporary working directory.
func runWithFiles(t *testing.T, action string, files func(workDir string) []FileItem) (string, string) {
	t.Helper()

	installFakeTools(t)
	workDir := t.TempDir()
	t.Chdir(workDir)
	t.Setenv("IS_DOCKER", "")
	t.Setenv("TF_PLUGIN_CACHE_DIR", "")

	logChan := make(chan string, 100)
	drained := make(chan struct{})
	go func() {
		defer close(drained)
		for range logChan {
		}
	}()

	status := ""
	RunPipeline("run-test", pathsProject, liveTfCanvas, files(workDir), action, false, nil, nil, nil, logChan,
		nil, nil, func(finalStatus string, _ string) { status = finalStatus })
	<-drained

	return status, workDir
}

func liveWorkspaceDir(workDir string) string {
	return filepath.Join(workDir, "data", "workspace", "projects", pathsProject, targetLive)
}

// regularFiles lists every regular file below dir.
func regularFiles(t *testing.T, dir string) []string {
	t.Helper()
	var found []string
	err := filepath.WalkDir(dir, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			if os.IsNotExist(err) {
				return nil
			}
			return err
		}
		if d.Type().IsRegular() {
			found = append(found, path)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return found
}

func TestRunPipelineRejectsFilePathsOutsideRunDir(t *testing.T) {
	// The workspace is <workDir>/data/workspace/projects/<id>/live, so five ".."
	// segments land in <workDir>: outside it, but still inside the test's temp
	// directory.
	const escaped = "escaped.txt"
	up := strings.Repeat("../", 5)

	cases := []struct {
		name string
		path func(workDir string) string
	}{
		{"parent traversal", func(string) string { return up + escaped }},
		{"traversal behind an allowed prefix", func(string) string { return "terraform/../" + up + escaped }},
		{"absolute path", func(workDir string) string { return filepath.Join(workDir, escaped) }},
		{"rooted slash path", func(string) string { return "/" + escaped }},
		{"unknown file inside runDir", func(string) string { return "ansible/ansible.cfg" }},
		{"temp credential file name", func(string) string { return "ansible-ssh-key-temp.pem" }},
		{"non-canonical spelling of an allowed file", func(string) string { return "./ansible/hosts.ini" }},
		{"empty path", func(string) string { return "" }},
	}

	for _, action := range []string{"deploy", "plan"} {
		for _, tc := range cases {
			t.Run(action+"/"+tc.name, func(t *testing.T) {
				var requested string
				status, workDir := runWithFiles(t, action, func(workDir string) []FileItem {
					requested = tc.path(workDir)
					// The legitimate file comes first to prove that a bad entry
					// anywhere in the list stops every write.
					return []FileItem{
						{Path: "README.md", Content: "legitimate"},
						{Path: requested, Content: "harmless test content"},
					}
				})

				if status != "FAILED" {
					t.Errorf("path %q: run status = %q, want FAILED", requested, status)
				}
				if fileExists(filepath.Join(workDir, escaped)) {
					t.Errorf("path %q: a file was written outside runDir", requested)
				}
				if written := regularFiles(t, filepath.Join(workDir, "data")); len(written) != 0 {
					t.Errorf("path %q: files were written even though the request was invalid: %v", requested, written)
				}
			})
		}
	}
}

func TestRunPipelineWritesGeneratedBundleFiles(t *testing.T) {
	// Every path apps/web/app/lib/bundleGenerator.ts can emit.
	paths := []string{
		"terraform/main.tf",
		"terraform/variables.tf",
		"terraform/outputs.tf",
		"ansible/playbook.yml",
		"ansible/hosts.ini",
		"k8s/deployment.yaml",
		"README.md",
	}
	bundle := func(string) []FileItem {
		var files []FileItem
		for _, p := range paths {
			files = append(files, FileItem{Path: p, Content: "content of " + p})
		}
		return files
	}
	expect := func(t *testing.T, full, bundlePath string) {
		t.Helper()
		got, err := os.ReadFile(full)
		if err != nil {
			t.Errorf("%s was not written: %v", bundlePath, err)
			return
		}
		if string(got) != "content of "+bundlePath {
			t.Errorf("%s content = %q", bundlePath, got)
		}
	}

	t.Run("deploy", func(t *testing.T) {
		status, workDir := runWithFiles(t, "deploy", bundle)
		if status != "SUCCESS" {
			t.Fatalf("run status = %q, want SUCCESS", status)
		}
		for _, p := range paths {
			expect(t, filepath.Join(liveWorkspaceDir(workDir), filepath.FromSlash(p)), p)
		}
	})

	// A plan writes only the Terraform files, to its scratch directory, and
	// leaves the applied configuration alone.
	t.Run("plan", func(t *testing.T) {
		status, workDir := runWithFiles(t, "plan", bundle)
		if status != "SUCCESS" {
			t.Fatalf("run status = %q, want SUCCESS", status)
		}
		planDir := filepath.Join(liveWorkspaceDir(workDir), "plan")
		for _, p := range paths[:3] {
			expect(t, filepath.Join(planDir, filepath.Base(p)), p)
		}
		for _, written := range regularFiles(t, filepath.Join(workDir, "data")) {
			if filepath.Dir(written) != planDir && !strings.Contains(written, "plugin-cache") {
				t.Errorf("a plan wrote outside its scratch directory: %s", written)
			}
		}
	})
}

// The allowlist is only safe to enforce while it covers everything the web
// client sends. This reads the generator's source so that a new bundle file
// fails here instead of failing every deploy that includes it.
func TestAllowlistCoversWebBundleGenerator(t *testing.T) {
	src, err := os.ReadFile(filepath.FromSlash("../../web/app/lib/bundleGenerator.ts"))
	if err != nil {
		t.Fatalf("read bundle generator: %v", err)
	}

	matches := regexp.MustCompile(`\{ path: '([^']+)', name:`).FindAllStringSubmatch(string(src), -1)
	if len(matches) == 0 {
		t.Fatal("found no bundle file entries; update the pattern to match bundleGenerator.ts")
	}
	for _, m := range matches {
		if err := ValidateFiles([]FileItem{{Path: m[1]}}); err != nil {
			t.Errorf("bundleGenerator.ts emits a file the runner rejects: %v", err)
		}
	}
}
