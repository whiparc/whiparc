package runner

// Every project has its own persistent workspace, split by deployment target:
//
//	<root>/projects/<projectID>/<sandbox|live>/
//	    terraform/  the applied configuration, local state, .terraform, lock file
//	    plan/       scratch Terraform directory used only by plan
//	    ansible/ k8s/ app/   rebuilt by every deploy
//	    applied     marker: Terraform state may hold resources, and where it is
//	<root>/plugin-cache/     providers shared by all projects
//
// This keeps one project's runs from reading, overwriting or destroying
// another's files and state. It is not a sandbox: hostile Terraform or Ansible
// content can still read other directories on the API host.

import (
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

const (
	targetSandbox = "sandbox"
	targetLive    = "live"

	// managedStateBucket is the S3 bucket both bundle generators put in the
	// sandbox backend block (bundleGenerator.ts, importer/compiler.go).
	managedStateBucket = "whiparc-state-bucket"

	// Where a target's applied Terraform state lives.
	stateInS3    = "s3"
	stateInLocal = "local"

	appliedMarker        = "applied"
	defaultAccountMarker = "localstack-default-account"
)

var projectIDPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{1,128}$`)

// WorkspaceRoot is the absolute directory holding all runner workspaces. It is
// absolute because Terraform and Ansible run from subdirectories, so any path
// handed to them must not depend on the working directory.
func WorkspaceRoot() (string, error) {
	if os.Getenv("IS_DOCKER") == "true" {
		return "/app/data/workspace", nil
	}
	return filepath.Abs(filepath.Join("data", "workspace"))
}

type workspace struct {
	root      string
	projectID string
	target    string
	dir       string
}

func targetName(sandbox bool) string {
	if sandbox {
		return targetSandbox
	}
	return targetLive
}

func otherTarget(target string) string {
	if target == targetSandbox {
		return targetLive
	}
	return targetSandbox
}

func newWorkspace(projectID, target string) (workspace, error) {
	// The ID becomes a path segment and part of a state key.
	if !projectIDPattern.MatchString(projectID) {
		return workspace{}, fmt.Errorf("invalid project ID %q", projectID)
	}
	root, err := WorkspaceRoot()
	if err != nil {
		return workspace{}, err
	}
	return workspace{
		root:      root,
		projectID: projectID,
		target:    target,
		dir:       filepath.Join(root, "projects", projectID, target),
	}, nil
}

func (w workspace) sibling(target string) workspace {
	w.target = target
	w.dir = filepath.Join(w.root, "projects", w.projectID, target)
	return w
}

func (w workspace) terraformDir() string { return filepath.Join(w.dir, "terraform") }
func (w workspace) planDir() string      { return filepath.Join(w.dir, "plan") }
func (w workspace) pluginCacheDir() string {
	return filepath.Join(w.root, "plugin-cache")
}

// A run's content can leave anything in its workspace, including symlinks out of
// it, and the runner account owns it. The API therefore reads, writes and removes
// there only through confined directories (see confined.go).

// files opens the workspace for the API to change.
func (w workspace) files() (*confinedDir, error) { return openConfinedDir(w.dir) }

// readInside reads the regular file rel below dir, never following a symlink out
// of dir. Reading needs no runner account.
func readInside(dir, rel string) ([]byte, error) {
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, err
	}
	files := &confinedDir{root: root}
	defer files.Close()
	return files.readFile(rel)
}

// clearRunFiles removes everything a deploy rebuilds from its own request, so
// that nothing from an earlier run can be picked up. The Terraform directory is
// deliberately not touched here: see replaceTerraformConfig.
func (w workspace) clearRunFiles() error {
	files, err := w.files()
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	defer files.Close()
	for _, name := range []string{"ansible", "k8s", "app"} {
		if err := files.removeAll(name); err != nil {
			return fmt.Errorf("failed to clear %s: %w", name, err)
		}
	}
	return nil
}

func isTerraformConfig(name string) bool {
	for _, suffix := range []string{".tf", ".tf.json", ".tfvars", ".tfvars.json"} {
		if strings.HasSuffix(name, suffix) {
			return true
		}
	}
	return false
}

// removeTerraformConfig deletes the configuration files in one of the
// workspace's Terraform directories. State, .terraform and the dependency lock
// file stay.
func (w workspace) removeTerraformConfig(dir string) error {
	files, err := w.files()
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	defer files.Close()
	entries, err := fs.ReadDir(files.root.FS(), dir)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	for _, entry := range entries {
		if !entry.IsDir() && isTerraformConfig(entry.Name()) {
			if err := files.remove(filepath.Join(dir, entry.Name())); err != nil {
				return err
			}
		}
	}
	return nil
}

// appliedState reports where this target's applied state lives, or "" when
// nothing has been applied since the last successful destroy.
// readTerraformConfig returns the configuration files in one of the workspace's
// Terraform directories, so that a run which fails before applying can put them
// back. Anything that is not a regular file is left out: it could not have been
// applied.
func (w workspace) readTerraformConfig(dir string) (map[string][]byte, error) {
	config := map[string][]byte{}
	files, err := w.files()
	if errors.Is(err, fs.ErrNotExist) {
		return config, nil
	}
	if err != nil {
		return nil, err
	}
	defer files.Close()
	entries, err := fs.ReadDir(files.root.FS(), dir)
	if errors.Is(err, fs.ErrNotExist) {
		return config, nil
	}
	if err != nil {
		return nil, err
	}
	for _, entry := range entries {
		if entry.IsDir() || !isTerraformConfig(entry.Name()) {
			continue
		}
		data, err := files.readFile(filepath.Join(dir, entry.Name()))
		if err != nil {
			continue
		}
		config[entry.Name()] = data
	}
	return config, nil
}

// restoreTerraformConfig replaces the configuration files in dir with an earlier
// set, which may be empty.
func (w workspace) restoreTerraformConfig(dir string, config map[string][]byte) error {
	if err := w.removeTerraformConfig(dir); err != nil {
		return err
	}
	if len(config) == 0 {
		return nil
	}
	files, err := w.files()
	if err != nil {
		return err
	}
	defer files.Close()
	for name, data := range config {
		if err := files.writeFile(filepath.Join(dir, name), data, 0o644); err != nil {
			return err
		}
	}
	return nil
}

func (w workspace) appliedState() string {
	data, err := readInside(w.dir, appliedMarker)
	if err != nil {
		return ""
	}
	if strings.TrimSpace(string(data)) == stateInS3 {
		return stateInS3
	}
	return stateInLocal
}

// markApplied is written before apply, because a failed apply can still have
// created resources.
func (w workspace) markApplied(location string) error {
	if err := os.MkdirAll(w.dir, 0o755); err != nil {
		return err
	}
	files, err := w.files()
	if err != nil {
		return err
	}
	defer files.Close()
	return files.writeFile(appliedMarker, []byte(location+"\n"), 0o600)
}

// markDestroyed records that this target holds no resources any more. A sandbox
// workspace adopted from the legacy shared state also returns to its own
// LocalStack account from the next deploy on.
func (w workspace) markDestroyed() error {
	files, err := w.files()
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	defer files.Close()
	for _, name := range []string{appliedMarker, defaultAccountMarker} {
		if err := files.remove(name); err != nil {
			return err
		}
	}
	return nil
}

// localStackAccount returns the 12-digit access key ID that gives this project
// its own LocalStack account, or "" for the default account. Both generators use
// fixed resource names (the key pair "whiparc-deploy-key" among them), so
// projects with separate state would otherwise collide inside one account.
func (w workspace) localStackAccount() string {
	// Resources adopted from the legacy shared state are in the default account.
	if fileExists(filepath.Join(w.dir, defaultAccountMarker)) {
		return ""
	}
	sum := sha256.Sum256([]byte(w.projectID))
	return fmt.Sprintf("%012d", 100000000000+binary.BigEndian.Uint64(sum[:8])%900000000000)
}

var providerAccessKeyRe = regexp.MustCompile(`(\baccess_key\s*=\s*)"test"`)

// prepareMainTf adapts a generated main.tf to where this run executes.
func (w workspace) prepareMainTf(content, localstackHost string) string {
	content = strings.ReplaceAll(content, "http://localhost:4566", fmt.Sprintf("http://%s:4566", localstackHost))
	if w.target == targetSandbox {
		if account := w.localStackAccount(); account != "" {
			content = providerAccessKeyRe.ReplaceAllString(content, `${1}"`+account+`"`)
		}
	}
	return content
}

func usesManagedBucket(dir, rel string) bool {
	content, err := readInside(dir, rel)
	return err == nil && strings.Contains(string(content), managedStateBucket)
}

// usesManagedBucket reports whether the configuration in tfDir, a directory of
// this workspace, keeps its state in the managed bucket.
func (w workspace) usesManagedBucket(tfDir string) bool {
	rel, err := filepath.Rel(w.dir, filepath.Join(tfDir, "main.tf"))
	return err == nil && usesManagedBucket(w.dir, rel)
}

// ProjectStateKey is the object key of a project's sandbox state in the managed
// bucket.
func ProjectStateKey(projectID string) string {
	return "projects/" + projectID + "/terraform.tfstate"
}

// initArgs returns the `terraform init` arguments for the configuration in
// tfDir. The state key is set here rather than in the generated backend block,
// so it never depends on what the client sent.
func (w workspace) initArgs(tfDir string, forceCopy bool) []string {
	args := []string{"init", "-reconfigure", "-input=false"}
	if forceCopy {
		args = append(args, "-force-copy")
	}
	if w.usesManagedBucket(tfDir) {
		args = append(args, "-backend-config=key="+ProjectStateKey(w.projectID))
		if w.target == targetSandbox {
			// The bucket stays in LocalStack's default account, whatever
			// credentials the run's own environment carries.
			args = append(args, "-backend-config=access_key=test", "-backend-config=secret_key=test")
		}
	}
	return args
}

var s3BackendStartRe = regexp.MustCompile(`backend\s+"s3"\s*\{`)

// stripS3Backend removes the `backend "s3" { ... }` block, leaving Terraform's
// default local backend. Braces inside quoted strings are ignored.
func stripS3Backend(content string) string {
	loc := s3BackendStartRe.FindStringIndex(content)
	if loc == nil {
		return content
	}
	depth, inString := 1, false
	for i := loc[1]; i < len(content); i++ {
		switch c := content[i]; {
		case inString && c == '\\':
			i++
		case c == '"':
			inString = !inString
		case inString:
		case c == '{':
			depth++
		case c == '}':
			depth--
			if depth == 0 {
				return content[:loc[0]] + content[i+1:]
			}
		}
	}
	return content
}

// preparePlanDir sets up the scratch directory for a plan, so that planning
// never writes the applied configuration or any persistent state. The returned
// cleanup removes the state copy.
//
// When the applied state is in S3, the planned backend block is kept and plan
// only reads that object. Otherwise the block is removed and plan works on a
// throwaway copy of the local state: initialising an S3 backend next to a local
// state file would offer to move that state.
func (w workspace) preparePlanDir(mainTf string, others map[string]string, localstackHost string) (cleanup func(), err error) {
	cleanup = w.removePlanState
	if err := os.MkdirAll(w.dir, 0o755); err != nil {
		return cleanup, err
	}
	files, err := w.files()
	if err != nil {
		return cleanup, err
	}
	defer files.Close()
	// Something other than a directory left under this name is replaced.
	if info, err := files.root.Lstat("plan"); err == nil && !info.IsDir() {
		if err := files.remove("plan"); err != nil {
			return cleanup, err
		}
	}
	if err := files.mkdirAll("plan"); err != nil {
		return cleanup, err
	}
	cleanup()
	if err := w.removeTerraformConfig("plan"); err != nil {
		return cleanup, err
	}

	mainTf = w.prepareMainTf(mainTf, localstackHost)
	inS3 := w.appliedState() == stateInS3
	if !inS3 {
		mainTf = stripS3Backend(mainTf)
		state, err := files.readFile(filepath.Join("terraform", "terraform.tfstate"))
		if err != nil && !errors.Is(err, fs.ErrNotExist) {
			return cleanup, fmt.Errorf("failed to read the applied state: %w", err)
		}
		if len(state) > 0 {
			if err := files.writeFile(filepath.Join("plan", "terraform.tfstate"), state, 0o600); err != nil {
				return cleanup, err
			}
		}
	}

	if err := files.writeFile(filepath.Join("plan", "main.tf"), []byte(mainTf), 0o644); err != nil {
		return cleanup, err
	}
	for name, content := range others {
		if err := files.writeFile(filepath.Join("plan", name), []byte(content), 0o644); err != nil {
			return cleanup, err
		}
	}
	return cleanup, nil
}

// removePlanState deletes the state copy and backend pointer a plan leaves.
func (w workspace) removePlanState() {
	files, err := w.files()
	if err != nil {
		return
	}
	defer files.Close()
	matches, _ := fs.Glob(files.root.FS(), "plan/*.tfstate*")
	for _, match := range matches {
		_ = files.remove(filepath.FromSlash(match))
	}
	_ = files.remove(filepath.Join("plan", ".terraform", "terraform.tfstate"))
}
