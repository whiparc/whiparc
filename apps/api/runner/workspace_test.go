package runner

import (
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

// The test binary doubles as `terraform` and `ansible-playbook`, so these tests
// need neither tool. A copy of it behaves as a fake when the marker file below
// sits next to it; everything the fake needs is found there too, so it does not
// depend on which environment variables a child process receives.
const isolationFakeMarker = "whiparc-isolation-fake"

func init() {
	self, err := os.Executable()
	if err != nil {
		return
	}
	name := strings.TrimSuffix(filepath.Base(self), ".exe")
	if name != "terraform" && name != "ansible-playbook" {
		return
	}
	bin := filepath.Dir(self)
	if _, err := os.Stat(filepath.Join(bin, isolationFakeMarker)); err != nil {
		return
	}
	os.Exit(isolationFake(name, bin, os.Args[1:]))
}

// isolationCall is what one fake tool invocation could see.
type isolationCall struct {
	Tool        string
	Args        []string
	Dir         string
	MainTf      string
	State       string
	Playbook    string
	SSHKey      string
	SSHKeyPath  string
	GCPCreds    string
	GCPPath     string
	PluginCache string
}

func readIfPresent(path string) string {
	data, _ := os.ReadFile(path)
	return string(data)
}

func isolationFake(tool, bin string, args []string) int {
	call := isolationCall{Tool: tool, Args: args}
	call.Dir, _ = os.Getwd()
	switch tool {
	case "terraform":
		if args[0] == "output" {
			return 1 // no outputs
		}
		call.MainTf = readIfPresent("main.tf")
		call.State = readIfPresent("terraform.tfstate")
		call.PluginCache = os.Getenv("TF_PLUGIN_CACHE_DIR")
		call.GCPPath = os.Getenv("GOOGLE_APPLICATION_CREDENTIALS")
		call.GCPCreds = readIfPresent(call.GCPPath)
	case "ansible-playbook":
		// A test can hold this run here while another one writes its files.
		who := readIfPresent("playbook.yml")
		if _, err := os.Stat(filepath.Join(bin, "wait-"+who)); err == nil {
			_ = os.WriteFile(filepath.Join(bin, "waiting-"+who), nil, 0600)
			for i := 0; i < 600; i++ {
				if _, err := os.Stat(filepath.Join(bin, "release-"+who)); err == nil {
					break
				}
				time.Sleep(50 * time.Millisecond)
			}
		}
		call.Playbook = readIfPresent("playbook.yml")
		for _, a := range args {
			if path, ok := strings.CutPrefix(a, "--private-key="); ok {
				call.SSHKeyPath = path
				call.SSHKey = readIfPresent(path)
			}
		}
		call.GCPPath = os.Getenv("GOOGLE_APPLICATION_CREDENTIALS")
		call.GCPCreds = readIfPresent(call.GCPPath)
	}
	line, _ := json.Marshal(call)
	f, err := os.OpenFile(filepath.Join(bin, "calls.jsonl"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0600)
	if err != nil {
		return 2
	}
	_, _ = f.Write(append(line, '\n'))
	_ = f.Close()
	if len(args) > 0 {
		if _, err := os.Stat(filepath.Join(bin, "fail-"+args[0])); err == nil {
			return 1
		}
	}
	return 0
}

type isolationHarness struct {
	t    *testing.T
	bin  string
	root string // workspace root
}

// newIsolationHarness gives a test its own working directory (and so its own
// workspace root) and puts the fake tools first on PATH.
func newIsolationHarness(t *testing.T) *isolationHarness {
	t.Helper()
	t.Setenv("IS_DOCKER", "")
	t.Setenv("TF_PLUGIN_CACHE_DIR", "")
	wd := filepath.Join(t.TempDir(), "apps", "api")
	if err := os.MkdirAll(wd, 0755); err != nil {
		t.Fatal(err)
	}
	t.Chdir(wd)

	bin := t.TempDir()
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"terraform", "ansible-playbook"} {
		if runtime.GOOS == "windows" {
			name += ".exe"
		}
		src, err := os.Open(self)
		if err != nil {
			t.Fatal(err)
		}
		dst, err := os.OpenFile(filepath.Join(bin, name), os.O_CREATE|os.O_WRONLY, 0755)
		if err != nil {
			t.Fatal(err)
		}
		_, err = io.Copy(dst, src)
		src.Close()
		if closeErr := dst.Close(); err != nil || closeErr != nil {
			t.Fatal(err, closeErr)
		}
	}
	writeTestFile(t, filepath.Join(bin, isolationFakeMarker), "")
	t.Setenv("PATH", bin+string(os.PathListSeparator)+os.Getenv("PATH"))

	root, err := WorkspaceRoot()
	if err != nil {
		t.Fatal(err)
	}
	return &isolationHarness{t: t, bin: bin, root: root}
}

func writeTestFile(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0600); err != nil {
		t.Fatal(err)
	}
}

func (h *isolationHarness) path(parts ...string) string {
	return filepath.Join(append([]string{h.root, "projects"}, parts...)...)
}

func (h *isolationHarness) calls() []isolationCall {
	h.t.Helper()
	var calls []isolationCall
	for _, line := range strings.Split(readIfPresent(filepath.Join(h.bin, "calls.jsonl")), "\n") {
		if line == "" {
			continue
		}
		var call isolationCall
		if err := json.Unmarshal([]byte(line), &call); err != nil {
			h.t.Fatal(err)
		}
		calls = append(calls, call)
	}
	return calls
}

// take returns the calls made since the last take.
func (h *isolationHarness) take() []isolationCall {
	calls := h.calls()
	_ = os.Remove(filepath.Join(h.bin, "calls.jsonl"))
	return calls
}

func findCall(t *testing.T, calls []isolationCall, tool, subcommand string) isolationCall {
	t.Helper()
	for _, c := range calls {
		if c.Tool == tool && (subcommand == "" || (len(c.Args) > 0 && c.Args[0] == subcommand)) {
			return c
		}
	}
	t.Fatalf("no %s %s call in %+v", tool, subcommand, calls)
	return isolationCall{}
}

type runResult struct {
	status string
	logs   string
}

type isolationRun struct {
	project, canvas, action string
	files                   []FileItem
	env                     []string
	autoDestroy             bool
	onComplete              func()
}

func execRun(r isolationRun) runResult {
	logChan := make(chan string, 100)
	var logs strings.Builder
	drained := make(chan struct{})
	go func() {
		for m := range logChan {
			logs.WriteString(m)
		}
		close(drained)
	}()
	status := ""
	RunPipeline("run-"+r.project, r.project, r.canvas, r.files, r.action, r.autoDestroy, r.env, nil, nil, logChan, nil, nil,
		func(s, _ string) {
			status = s
			if r.onComplete != nil {
				r.onComplete()
			}
		})
	<-drained
	return runResult{status: status, logs: logs.String()}
}

func mustSucceed(t *testing.T, r isolationRun) runResult {
	t.Helper()
	res := execRun(r)
	if res.status != "SUCCESS" {
		t.Fatalf("%s %s: status %q\n%s", r.project, r.action, res.status, res.logs)
	}
	return res
}

const (
	liveTfCanvas    = `{"nodes":[{"id":"gcp_target_1","data":{"tech":"Target"}},{"id":"tf1","data":{"tech":"Terraform"}}]}`
	sandboxTfCanvas = `{"nodes":[{"id":"aws_target_1","data":{"tech":"Target","environment":"localstack"}},{"id":"tf1","data":{"tech":"Terraform"}}]}`
	liveAnsCanvas   = `{"nodes":[{"id":"gcp_target_1","data":{"tech":"Target"}},{"id":"a1","data":{"tech":"Ansible"}}]}`
	liveEmptyCanvas = `{"nodes":[{"id":"gcp_target_1","data":{"tech":"Target"}}]}`
)

// managedBackendTf mirrors the sandbox backend and provider blocks both
// generators emit.
const managedBackendTf = `terraform {
  backend "s3" {
    bucket                      = "whiparc-state-bucket"
    key                         = "terraform.tfstate"
    region                      = "us-east-1"
    endpoints                   = { s3 = "http://localhost:4566" }
    use_path_style              = true
    skip_credentials_validation = true
    skip_metadata_api_check     = true
    skip_requesting_account_id  = true
  }
}

provider "aws" {
  region                      = "us-east-1"
  access_key                  = "test"
  secret_key                  = "test"
}
`

func tfFiles(mainTf string) []FileItem {
	return []FileItem{{Path: "terraform/main.tf", Content: mainTf}}
}

func ansibleFiles(who string) []FileItem {
	return []FileItem{
		{Path: "ansible/playbook.yml", Content: who},
		{Path: "ansible/hosts.ini", Content: "[webservers]\n"},
	}
}

func liveCreds(who string) []string {
	return []string{"ANSIBLE_SSH_KEY_CONTENT=ssh-key-of-" + who, "GOOGLE_CREDENTIALS_CONTENT=gcp-creds-of-" + who}
}

func TestProjectsHaveSeparateWorkspacesStateKeysAndAccounts(t *testing.T) {
	h := newIsolationHarness(t)

	mustSucceed(t, isolationRun{project: "proj_a", canvas: sandboxTfCanvas, action: "deploy", files: tfFiles(managedBackendTf + "# a\n")})
	callsA := h.take()
	mustSucceed(t, isolationRun{project: "proj_b", canvas: sandboxTfCanvas, action: "deploy", files: tfFiles(managedBackendTf + "# b\n")})
	callsB := h.take()

	for project, calls := range map[string][]isolationCall{"proj_a": callsA, "proj_b": callsB} {
		wantDir := h.path(project, "sandbox", "terraform")
		init := findCall(t, calls, "terraform", "init")
		apply := findCall(t, calls, "terraform", "apply")
		for _, c := range []isolationCall{init, apply} {
			if !sameDir(t, c.Dir, wantDir) {
				t.Errorf("%s: terraform %s ran in %s, want %s", project, c.Args[0], c.Dir, wantDir)
			}
		}
		args := strings.Join(init.Args, " ")
		for _, want := range []string{"-backend-config=key=projects/" + project + "/terraform.tfstate", "-backend-config=access_key=test", "-force-copy"} {
			if !strings.Contains(args, want) {
				t.Errorf("%s: init args %q lack %q", project, args, want)
			}
		}
		ws, err := newWorkspace(project, targetSandbox)
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(apply.MainTf, `access_key                  = "`+ws.localStackAccount()+`"`) {
			t.Errorf("%s: main.tf does not use the project's LocalStack account:\n%s", project, apply.MainTf)
		}
		if ws.appliedState() != stateInS3 {
			t.Errorf("%s: applied state = %q, want s3", project, ws.appliedState())
		}
		if !filepath.IsAbs(apply.PluginCache) {
			t.Errorf("%s: TF_PLUGIN_CACHE_DIR = %q, want an absolute path", project, apply.PluginCache)
		}
	}
	if got := readIfPresent(h.path("proj_a", "sandbox", "terraform", "main.tf")); !strings.HasSuffix(got, "# a\n") {
		t.Errorf("project B's deploy changed project A's configuration:\n%s", got)
	}

	// Destroy acts on the requesting project's own configuration, even though
	// another project deployed after it.
	mustSucceed(t, isolationRun{project: "proj_a", canvas: sandboxTfCanvas, action: "destroy"})
	calls := h.take()
	destroy := findCall(t, calls, "terraform", "destroy")
	if !sameDir(t, destroy.Dir, h.path("proj_a", "sandbox", "terraform")) || !strings.HasSuffix(destroy.MainTf, "# a\n") {
		t.Errorf("destroy of proj_a ran in %s with:\n%s", destroy.Dir, destroy.MainTf)
	}
	if args := strings.Join(findCall(t, calls, "terraform", "init").Args, " "); strings.Contains(args, "-force-copy") || !strings.Contains(args, "key=projects/proj_a/") {
		t.Errorf("destroy init args = %q", args)
	}
	if ws, _ := newWorkspace("proj_b", targetSandbox); ws.appliedState() == "" {
		t.Error("destroying proj_a cleared proj_b's applied marker")
	}
}

func sameDir(t *testing.T, a, b string) bool {
	t.Helper()
	ai, aerr := os.Stat(a)
	bi, berr := os.Stat(b)
	return aerr == nil && berr == nil && os.SameFile(ai, bi)
}

func TestLiveDeployNeverForceCopiesState(t *testing.T) {
	h := newIsolationHarness(t)
	mustSucceed(t, isolationRun{project: "proj_a", canvas: liveTfCanvas, action: "deploy", files: tfFiles("# live\n")})
	init := findCall(t, h.take(), "terraform", "init")
	if args := strings.Join(init.Args, " "); strings.Contains(args, "-force-copy") || strings.Contains(args, "-backend-config") {
		t.Errorf("live init args = %q", args)
	}
}

func TestConcurrentProjectsSeeOnlyTheirOwnFiles(t *testing.T) {
	h := newIsolationHarness(t)
	writeTestFile(t, filepath.Join(h.bin, "wait-A"), "")

	resultA := make(chan runResult, 1)
	go func() {
		resultA <- execRun(isolationRun{project: "proj_a", canvas: liveAnsCanvas, action: "deploy", files: ansibleFiles("A"), env: liveCreds("A")})
	}()
	deadline := time.Now().Add(20 * time.Second)
	for !fileExists(filepath.Join(h.bin, "waiting-A")) {
		if time.Now().After(deadline) {
			t.Fatal("project A never reached ansible-playbook")
		}
		time.Sleep(20 * time.Millisecond)
	}

	// B runs from start to finish, including its cleanup, while A is waiting.
	mustSucceed(t, isolationRun{project: "proj_b", canvas: liveAnsCanvas, action: "deploy", files: ansibleFiles("B"), env: liveCreds("B")})
	writeTestFile(t, filepath.Join(h.bin, "release-A"), "")
	if res := <-resultA; res.status != "SUCCESS" {
		t.Fatalf("A: status %q\n%s", res.status, res.logs)
	}

	seen := map[string]isolationCall{}
	for _, c := range h.calls() {
		if c.Tool == "ansible-playbook" {
			seen[c.Playbook] = c
		}
	}
	for _, who := range []string{"A", "B"} {
		c, ok := seen[who]
		if !ok {
			t.Fatalf("no ansible run saw playbook %s: %+v", who, seen)
		}
		if c.SSHKey != "ssh-key-of-"+who || c.GCPCreds != "gcp-creds-of-"+who {
			t.Errorf("run %s saw SSH key %q and GCP credentials %q", who, c.SSHKey, c.GCPCreds)
		}
	}
}

func TestCredentialsStayOutsideWorkspaceAndAreGoneBeforeCompletion(t *testing.T) {
	h := newIsolationHarness(t)
	var leftAtCompletion []string
	res := mustSucceed(t, isolationRun{
		project: "proj_a", canvas: liveAnsCanvas, action: "deploy", files: ansibleFiles("A"), env: liveCreds("A"),
		onComplete: func() {
			for _, c := range h.calls() {
				for _, path := range []string{c.SSHKeyPath, c.GCPPath} {
					if path != "" && fileExists(path) {
						leftAtCompletion = append(leftAtCompletion, path)
					}
				}
			}
		},
	})
	call := findCall(t, h.calls(), "ansible-playbook", "")
	for _, path := range []string{call.SSHKeyPath, call.GCPPath} {
		if !filepath.IsAbs(path) {
			t.Errorf("credential path %q is not absolute\n%s", path, res.logs)
		}
		if strings.HasPrefix(path, h.root) {
			t.Errorf("credential %q is inside the workspace", path)
		}
	}
	if len(leftAtCompletion) > 0 {
		t.Errorf("credentials still on disk when the run reported completion: %v", leftAtCompletion)
	}
}

func TestEarlierRunFilesAreNotReused(t *testing.T) {
	h := newIsolationHarness(t)
	mustSucceed(t, isolationRun{project: "proj_a", canvas: liveAnsCanvas, action: "deploy", files: ansibleFiles("A"), env: liveCreds("A")})
	writeTestFile(t, h.path("proj_a", "live", "app", "stale.txt"), "stale")
	h.take()

	// Neither another project nor the same project's next run may pick it up.
	for _, project := range []string{"proj_b", "proj_a"} {
		mustSucceed(t, isolationRun{project: project, canvas: liveAnsCanvas, action: "deploy", env: liveCreds(project)})
		if calls := h.take(); len(calls) != 0 {
			t.Errorf("%s sent no files, yet tools ran: %+v", project, calls)
		}
	}
	if fileExists(h.path("proj_a", "live", "app", "stale.txt")) {
		t.Error("app/ was not cleared")
	}
}

func TestAppliedConfigSurvivesRunsThatDoNotApplyTerraform(t *testing.T) {
	cases := map[string]isolationRun{
		// The user removed every Terraform node; a bundle may still carry an
		// empty configuration.
		"no terraform nodes": {canvas: liveEmptyCanvas, files: tfFiles("# emptied\n")},
		"no main.tf sent":    {canvas: liveTfCanvas, files: []FileItem{{Path: "terraform/variables.tf", Content: "# stray\n"}}},
	}
	for name, second := range cases {
		t.Run(name, func(t *testing.T) {
			h := newIsolationHarness(t)
			mustSucceed(t, isolationRun{project: "proj_a", canvas: liveTfCanvas, action: "deploy", files: tfFiles("# applied\n")})
			h.take()

			second.project, second.action, second.autoDestroy = "proj_a", "deploy", true
			mustSucceed(t, second)
			if calls := h.take(); len(calls) != 0 {
				t.Fatalf("terraform ran: %+v", calls)
			}

			// Destroy no longer depends on the canvas still having Terraform nodes.
			mustSucceed(t, isolationRun{project: "proj_a", canvas: liveEmptyCanvas, action: "destroy"})
			if got := findCall(t, h.take(), "terraform", "destroy").MainTf; got != "# applied\n" {
				t.Errorf("destroy used %q", got)
			}
			if fileExists(h.path("proj_a", "live", "terraform", "variables.tf")) {
				t.Error("a stray terraform file was written next to the applied configuration")
			}
		})
	}
}

func TestNewTerraformConfigReplacesOldFilesButKeepsState(t *testing.T) {
	h := newIsolationHarness(t)
	mustSucceed(t, isolationRun{project: "proj_a", canvas: liveTfCanvas, action: "deploy", files: []FileItem{
		{Path: "terraform/main.tf", Content: "# one\n"}, {Path: "terraform/outputs.tf", Content: "# old outputs\n"},
	}})
	tfDir := h.path("proj_a", "live", "terraform")
	writeTestFile(t, filepath.Join(tfDir, "terraform.tfstate"), "state")
	writeTestFile(t, filepath.Join(tfDir, ".terraform.lock.hcl"), "lock")

	mustSucceed(t, isolationRun{project: "proj_a", canvas: liveTfCanvas, action: "deploy", files: tfFiles("# two\n")})

	if fileExists(filepath.Join(tfDir, "outputs.tf")) {
		t.Error("outputs.tf from the earlier configuration is still there")
	}
	if readIfPresent(filepath.Join(tfDir, "terraform.tfstate")) != "state" || readIfPresent(filepath.Join(tfDir, ".terraform.lock.hcl")) != "lock" {
		t.Error("state or lock file was removed")
	}
}

func TestPlanDoesNotTouchAppliedWorkspace(t *testing.T) {
	h := newIsolationHarness(t)
	mustSucceed(t, isolationRun{project: "proj_a", canvas: sandboxTfCanvas, action: "deploy", files: tfFiles("# applied, local state\n")})
	tfDir := h.path("proj_a", "sandbox", "terraform")
	writeTestFile(t, filepath.Join(tfDir, "terraform.tfstate"), "local-state")
	h.take()

	// The planned configuration switches to the S3 backend; the applied state
	// is local, so the plan must neither move it nor use the backend.
	mustSucceed(t, isolationRun{project: "proj_a", canvas: sandboxTfCanvas, action: "plan", files: tfFiles(managedBackendTf)})
	calls := h.take()
	planDir := h.path("proj_a", "sandbox", "plan")
	init, plan := findCall(t, calls, "terraform", "init"), findCall(t, calls, "terraform", "plan")
	if !sameDir(t, init.Dir, planDir) || !sameDir(t, plan.Dir, planDir) {
		t.Errorf("plan ran in %s and %s, want %s", init.Dir, plan.Dir, planDir)
	}
	if args := strings.Join(init.Args, " "); strings.Contains(args, "-force-copy") || strings.Contains(args, "-backend-config") {
		t.Errorf("plan init args = %q", args)
	}
	if strings.Contains(plan.MainTf, "backend") || !strings.Contains(plan.MainTf, `provider "aws"`) {
		t.Errorf("planned configuration should lose only the backend block:\n%s", plan.MainTf)
	}
	if plan.State != "local-state" {
		t.Errorf("plan compared against %q, want the applied state", plan.State)
	}
	if fileExists(filepath.Join(planDir, "terraform.tfstate")) {
		t.Error("the state copy was left in the plan directory")
	}
	if got := readIfPresent(filepath.Join(tfDir, "main.tf")); got != "# applied, local state\n" {
		t.Errorf("plan changed the applied configuration:\n%s", got)
	}
	if got := readIfPresent(filepath.Join(tfDir, "terraform.tfstate")); got != "local-state" {
		t.Errorf("plan changed the applied state: %q", got)
	}
}

func TestPlanReadsProjectStateKeyWhenAppliedStateIsInS3(t *testing.T) {
	h := newIsolationHarness(t)
	mustSucceed(t, isolationRun{project: "proj_a", canvas: sandboxTfCanvas, action: "deploy", files: tfFiles(managedBackendTf)})
	h.take()
	mustSucceed(t, isolationRun{project: "proj_a", canvas: sandboxTfCanvas, action: "plan", files: tfFiles(managedBackendTf)})
	calls := h.take()
	args := strings.Join(findCall(t, calls, "terraform", "init").Args, " ")
	if !strings.Contains(args, "-backend-config=key=projects/proj_a/terraform.tfstate") || strings.Contains(args, "-force-copy") {
		t.Errorf("plan init args = %q", args)
	}
	if !strings.Contains(findCall(t, calls, "terraform", "plan").MainTf, `backend "s3"`) {
		t.Error("plan dropped the backend that holds the applied state")
	}
}

func TestDestroyTargetMustMatchWhatWasApplied(t *testing.T) {
	h := newIsolationHarness(t)
	mustSucceed(t, isolationRun{project: "proj_a", canvas: liveTfCanvas, action: "deploy", files: tfFiles("# live\n")})
	h.take()

	res := execRun(isolationRun{project: "proj_a", canvas: sandboxTfCanvas, action: "destroy"})
	if res.status != "FAILED" || !strings.Contains(res.logs, "live target still has applied infrastructure") {
		t.Fatalf("status %q, want a refusal naming the live target:\n%s", res.status, res.logs)
	}
	if calls := h.take(); len(calls) != 0 {
		t.Errorf("tools ran: %+v", calls)
	}

	mustSucceed(t, isolationRun{project: "proj_a", canvas: liveTfCanvas, action: "destroy"})
	h.take()
	// With nothing applied anywhere, destroy has nothing to report.
	mustSucceed(t, isolationRun{project: "proj_b", canvas: sandboxTfCanvas, action: "destroy"})
	if calls := h.take(); len(calls) != 0 {
		t.Errorf("destroy of a project that never deployed ran tools: %+v", calls)
	}
}

func TestFailedDestroyKeepsTheAppliedMarker(t *testing.T) {
	h := newIsolationHarness(t)
	mustSucceed(t, isolationRun{project: "proj_a", canvas: liveTfCanvas, action: "deploy", files: tfFiles("# live\n")})
	writeTestFile(t, filepath.Join(h.bin, "fail-destroy"), "")
	if res := execRun(isolationRun{project: "proj_a", canvas: liveTfCanvas, action: "destroy"}); res.status != "FAILED" {
		t.Fatalf("status %q", res.status)
	}
	if ws, _ := newWorkspace("proj_a", targetLive); ws.appliedState() == "" {
		t.Error("a failed destroy cleared the applied marker")
	}
}

func TestFailedApplyAndAutoDestroyMarkers(t *testing.T) {
	h := newIsolationHarness(t)
	ws, err := newWorkspace("proj_a", targetLive)
	if err != nil {
		t.Fatal(err)
	}

	writeTestFile(t, filepath.Join(h.bin, "fail-apply"), "")
	execRun(isolationRun{project: "proj_a", canvas: liveTfCanvas, action: "deploy", files: tfFiles("# live\n")})
	if ws.appliedState() != stateInLocal {
		t.Error("a failed apply may have created resources, so the marker must stay")
	}
	if err := os.Remove(filepath.Join(h.bin, "fail-apply")); err != nil {
		t.Fatal(err)
	}

	mustSucceed(t, isolationRun{project: "proj_a", canvas: liveTfCanvas, action: "deploy", files: tfFiles("# live\n"), autoDestroy: true})
	if ws.appliedState() != "" {
		t.Error("a successful auto-destroy should clear the marker")
	}

	writeTestFile(t, filepath.Join(h.bin, "fail-destroy"), "")
	res := mustSucceed(t, isolationRun{project: "proj_a", canvas: liveTfCanvas, action: "deploy", files: tfFiles("# live\n"), autoDestroy: true})
	if ws.appliedState() == "" || !strings.Contains(res.logs, "Auto-cleanup failed") {
		t.Errorf("a failed auto-destroy should keep the marker and say so:\n%s", res.logs)
	}
}

func TestRunPipelineRejectsUnsafeProjectIDs(t *testing.T) {
	h := newIsolationHarness(t)
	for _, id := range []string{"", "..", "../escape", `a\b`, "a/b", strings.Repeat("a", 129)} {
		res := execRun(isolationRun{project: id, canvas: liveTfCanvas, action: "deploy", files: tfFiles("# x\n")})
		if res.status != "FAILED" {
			t.Errorf("project ID %q: status %q, want FAILED", id, res.status)
		}
	}
	if calls := h.take(); len(calls) != 0 || fileExists(h.root) {
		t.Errorf("rejected runs must not write or execute anything: %+v", calls)
	}
}

func TestTerraformFileName(t *testing.T) {
	for filePath, want := range map[string]string{
		"terraform/main.tf":           "main.tf",
		"terraform/variables.tf":      "variables.tf",
		"terraform/../main.tf":        "",
		"terraform/sub/main.tf":       "",
		`terraform/..\main.tf`:        "",
		"terraform/terraform.tfstate": "",
		"ansible/playbook.yml":        "",
	} {
		if got, ok := terraformFileName(filePath); got != want || ok != (want != "") {
			t.Errorf("terraformFileName(%q) = %q, %t; want %q", filePath, got, ok, want)
		}
	}
}

func TestTryLockProject(t *testing.T) {
	release, ok := TryLockProject("lock_a")
	if !ok {
		t.Fatal("first lock failed")
	}
	if _, ok := TryLockProject("lock_a"); ok {
		t.Error("a second run of the same project got the lock")
	}
	releaseB, ok := TryLockProject("lock_b")
	if !ok {
		t.Fatal("another project was blocked")
	}
	releaseB()

	release()
	second, ok := TryLockProject("lock_a")
	if !ok {
		t.Fatal("lock not released")
	}
	release() // a late second call must not free the new holder's lock
	if _, ok := TryLockProject("lock_a"); ok {
		t.Error("releasing twice freed another run's lock")
	}
	second()
}

func TestStripS3Backend(t *testing.T) {
	got := stripS3Backend(managedBackendTf)
	if strings.Contains(got, "backend") || strings.Contains(got, "whiparc-state-bucket") {
		t.Errorf("backend block left behind:\n%s", got)
	}
	if !strings.HasPrefix(got, "terraform {") || !strings.Contains(got, `provider "aws" {`) || strings.Count(got, "{") != strings.Count(got, "}") {
		t.Errorf("surrounding blocks damaged:\n%s", got)
	}
	withBraces := `backend "s3" { key = "a}\"}b" }` + "\nrest"
	if got := stripS3Backend(withBraces); got != "\nrest" {
		t.Errorf("braces inside strings were counted: %q", got)
	}
	for _, unchanged := range []string{"resource {}", `backend "s3" {`} {
		if got := stripS3Backend(unchanged); got != unchanged {
			t.Errorf("stripS3Backend(%q) = %q", unchanged, got)
		}
	}
}

func TestLocalStackAccountIsStablePerProject(t *testing.T) {
	newIsolationHarness(t)
	a, _ := newWorkspace("proj_1", targetSandbox)
	again, _ := newWorkspace("proj_1", targetSandbox)
	b, _ := newWorkspace("proj_2", targetSandbox)
	if len(a.localStackAccount()) != 12 || a.localStackAccount() != again.localStackAccount() || a.localStackAccount() == b.localStackAccount() {
		t.Errorf("accounts: %q %q %q", a.localStackAccount(), again.localStackAccount(), b.localStackAccount())
	}
	// Live configurations are never rewritten.
	live, _ := newWorkspace("proj_1", targetLive)
	if got := live.prepareMainTf(`access_key = "test"`, "localhost"); got != `access_key = "test"` {
		t.Errorf("live main.tf rewritten: %q", got)
	}
}

// If init has already moved the state to another backend, putting the old
// configuration back would leave it pointing at the wrong place.
func TestConfigIsKeptWhenTheBackendChangedBeforeValidationFailed(t *testing.T) {
	h := newIsolationHarness(t)
	mustSucceed(t, isolationRun{project: "proj_a", canvas: sandboxTfCanvas, action: "deploy", files: tfFiles("# local\n")})
	writeTestFile(t, filepath.Join(h.bin, "fail-validate"), "")
	if res := execRun(isolationRun{project: "proj_a", canvas: sandboxTfCanvas, action: "deploy", files: tfFiles(managedBackendTf)}); res.status != "FAILED" {
		t.Fatalf("status %q", res.status)
	}
	ws, err := newWorkspace("proj_a", targetSandbox)
	if err != nil {
		t.Fatal(err)
	}
	if got := readIfPresent(filepath.Join(ws.terraformDir(), "main.tf")); !strings.Contains(got, `backend "s3"`) || ws.appliedState() != stateInS3 {
		t.Errorf("applied = %q, main.tf = %q", ws.appliedState(), got)
	}
}

// A deploy that fails before apply must leave the applied configuration in
// place, so that destroy still works. The real-Terraform version of this test
// needs Terraform installed; this one runs anywhere.
func TestFailedInitOrValidateKeepsTheAppliedConfiguration(t *testing.T) {
	for _, failing := range []string{"init", "validate"} {
		t.Run(failing, func(t *testing.T) {
			h := newIsolationHarness(t)
			mustSucceed(t, isolationRun{project: "proj_a", canvas: liveTfCanvas, action: "deploy", files: tfFiles("# applied\n")})
			writeTestFile(t, filepath.Join(h.bin, "fail-"+failing), "")

			// The new configuration also adds a file the old one lacked.
			res := execRun(isolationRun{project: "proj_a", canvas: liveTfCanvas, action: "deploy", files: []FileItem{
				{Path: "terraform/main.tf", Content: "# new\n"}, {Path: "terraform/outputs.tf", Content: "# new outputs\n"},
			}})
			if res.status != "FAILED" {
				t.Fatalf("status %q\n%s", res.status, res.logs)
			}
			tfDir := h.path("proj_a", "live", "terraform")
			if got := readIfPresent(filepath.Join(tfDir, "main.tf")); got != "# applied\n" {
				t.Errorf("main.tf = %q, want the applied configuration", got)
			}
			if fileExists(filepath.Join(tfDir, "outputs.tf")) {
				t.Error("a file of the failed configuration was left behind")
			}

			if err := os.Remove(filepath.Join(h.bin, "fail-"+failing)); err != nil {
				t.Fatal(err)
			}
			h.take()
			mustSucceed(t, isolationRun{project: "proj_a", canvas: liveTfCanvas, action: "destroy"})
			if got := findCall(t, h.take(), "terraform", "destroy").MainTf; got != "# applied\n" {
				t.Errorf("destroy used %q", got)
			}
		})
	}

	// A project that never applied anything has nothing to destroy.
	h := newIsolationHarness(t)
	writeTestFile(t, filepath.Join(h.bin, "fail-validate"), "")
	execRun(isolationRun{project: "proj_new", canvas: liveTfCanvas, action: "deploy", files: tfFiles("# never applied\n")})
	if fileExists(filepath.Join(h.path("proj_new", "live", "terraform"), "main.tf")) {
		t.Error("the configuration of a deploy that never applied was kept")
	}
	h.take()
	res := mustSucceed(t, isolationRun{project: "proj_new", canvas: liveTfCanvas, action: "destroy"})
	if !strings.Contains(res.logs, "Skip teardown") || len(h.take()) != 0 {
		t.Errorf("destroy of a project that never applied:\n%s", res.logs)
	}
}
