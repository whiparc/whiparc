package runner

// These tests drive the real runner code paths with stand-in terraform,
// ansible-playbook, kubectl, git and curl executables on PATH. Each stand-in is
// a copy of this test binary that records what it was started with.

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"
)

var fakeTools = []string{"terraform", "ansible-playbook", "kubectl", "git", "curl"}

const (
	fakeRecordDir = "records"
	victimPIDFile = "victim.pid"
)

type toolCall struct {
	Tool string   `json:"tool"`
	Args []string `json:"args"`
	Env  []string `json:"env"`

	Pid    int   `json:"pid"`
	Pgid   int   `json:"pgid"`
	Uid    int   `json:"uid"`
	Gid    int   `json:"gid"`
	Groups []int `json:"groups"`

	// What the process could do, as the account it ran as.
	CwdWritable       bool            `json:"cwd_writable"`
	VictimEnvReadable bool            `json:"victim_env_readable"`
	Readable          map[string]bool `json:"readable"`
}

func (c toolCall) String() string { return c.Tool + " " + strings.Join(c.Args, " ") }

func (c toolCall) lookup(key string) (string, bool) {
	for _, kv := range c.Env {
		k, v, _ := strings.Cut(kv, "=")
		if k == key || (runtime.GOOS == "windows" && strings.EqualFold(k, key)) {
			return v, true
		}
	}
	return "", false
}

// TestMain lets the test binary stand in for other programs: the helper process
// of spawn_command_test.go, selected by an environment variable, and the fake
// tools below, selected by executable name.
func TestMain(m *testing.M) {
	if code, ok := runSpawnHelper(); ok {
		os.Exit(code)
	}
	if exe, err := os.Executable(); err == nil {
		name := strings.TrimSuffix(filepath.Base(exe), ".exe")
		if slices.Contains(fakeTools, name) {
			os.Exit(runFakeTool(name, filepath.Dir(exe)))
		}
	}
	os.Exit(m.Run())
}

// runFakeTool finds its record directory next to its own executable, so that it
// depends on no environment variable.
func runFakeTool(name, binDir string) int {
	call := toolCall{
		Tool: name, Args: os.Args[1:], Env: os.Environ(),
		Pid: os.Getpid(), Pgid: processGroup(),
		Uid: os.Getuid(), Gid: os.Getgid(),
		Readable: map[string]bool{},
	}
	call.Groups, _ = os.Getgroups()

	if probe, err := os.CreateTemp(".", ".probe-*"); err == nil {
		call.CwdWritable = true
		probe.Close()
		os.Remove(probe.Name())
	}
	// A process the test started beside the API, standing in for the API itself.
	// The test process cannot stand in: once it has started a child under another
	// uid the kernel marks it non-dumpable, whoever then tries to read it.
	if pid, err := os.ReadFile(filepath.Join(binDir, victimPIDFile)); err == nil {
		if f, err := os.Open("/proc/" + strings.TrimSpace(string(pid)) + "/environ"); err == nil {
			call.VictimEnvReadable = true
			f.Close()
		}
	}
	var paths []string
	for _, arg := range os.Args[1:] {
		if p, ok := strings.CutPrefix(arg, "--private-key="); ok {
			paths = append(paths, p)
		}
	}
	for _, kv := range os.Environ() {
		if k, v, _ := strings.Cut(kv, "="); k == "GOOGLE_APPLICATION_CREDENTIALS" || k == "ANSIBLE_SSH_KEY_PATH" {
			paths = append(paths, v)
		}
	}
	for _, p := range paths {
		_, err := os.ReadFile(p)
		call.Readable[p] = err == nil
	}

	record, err := json.Marshal(call)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	f, err := os.CreateTemp(filepath.Join(binDir, fakeRecordDir), "call-*.json")
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	defer f.Close()
	if _, err := f.Write(record); err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}

	args := strings.Join(os.Args[1:], " ")
	switch {
	case name == "terraform" && strings.HasPrefix(args, "output -raw"):
		fmt.Print("203.0.113.10")
	case name == "terraform" && args == "output -json":
		fmt.Print(`{"public_ip":{"value":"203.0.113.10"}}`)
	case name == "curl":
		fmt.Print("<imageId>ami-0abc123</imageId>")
	}
	return 0
}

// accessibleDir returns a fresh directory. When the tests run as root, which the
// runner-account tests need, it is also traversable by every user: t.TempDir is
// private to its creator.
func accessibleDir(t *testing.T) string {
	t.Helper()
	if os.Geteuid() != 0 {
		return t.TempDir()
	}
	dir, err := os.MkdirTemp("", "runner-test-*")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.RemoveAll(dir) })
	return dir
}

// installFakeTools puts the stand-ins first on PATH and returns a function that
// reads back every call they received. It turns the runner account off: tests
// that want it call useRunnerAccount afterwards.
func installFakeTools(t *testing.T) func() []toolCall {
	t.Helper()
	t.Setenv(runnerUserEnv, "")
	// The Docker image sets IS_DOCKER=true, which moves the run directory to
	// /app/data; the tests keep it under their own working directory.
	t.Setenv("IS_DOCKER", "false")

	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	binDir := accessibleDir(t)
	recordDir := filepath.Join(binDir, fakeRecordDir)
	if err := os.Mkdir(recordDir, 0o777); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(recordDir, 0o777); err != nil { // not subject to the umask
		t.Fatal(err)
	}
	for _, name := range fakeTools {
		if runtime.GOOS == "windows" {
			name += ".exe"
		}
		copyExecutable(t, self, filepath.Join(binDir, name))
	}
	t.Setenv("PATH", binDir+string(os.PathListSeparator)+os.Getenv("PATH"))

	return func() []toolCall {
		t.Helper()
		paths, err := filepath.Glob(filepath.Join(recordDir, "call-*.json"))
		if err != nil {
			t.Fatal(err)
		}
		var calls []toolCall
		for _, p := range paths {
			data, err := os.ReadFile(p)
			if err != nil {
				t.Fatal(err)
			}
			var call toolCall
			if err := json.Unmarshal(data, &call); err != nil {
				t.Fatal(err)
			}
			calls = append(calls, call)
		}
		return calls
	}
}

func copyExecutable(t *testing.T, src, dst string) {
	t.Helper()
	in, err := os.Open(src)
	if err != nil {
		t.Fatal(err)
	}
	defer in.Close()
	out, err := os.OpenFile(dst, os.O_CREATE|os.O_WRONLY|os.O_EXCL, 0o755)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := io.Copy(out, in); err != nil {
		t.Fatal(err)
	}
	if err := out.Close(); err != nil {
		t.Fatal(err)
	}
}

// apiSecretNames are set in the test process, standing in for the API process.
var apiSecretNames = []string{
	"JWT_SECRET", "WHIPARC_MASTER_KEY", "DATABASE_URL",
	"GATEWAY_RUNNER_SECRET", "WHIPARC_GATEWAY_SECRET",
	"GOOGLE_CLIENT_SECRET", "GITHUB_CLIENT_SECRET", "GITHUB_TOKEN",
	"PADDLE_API_KEY", "PADDLE_WEBHOOK_SECRET",
	"RESEND_API_KEY", "SMTP_PASS", "INBOUND_EMAIL_SECRET",
	"ANTHROPIC_API_KEY", "GEMINI_API_KEY",
	// Cloud credentials belonging to the host rather than to the run.
	"AWS_SESSION_TOKEN", "AWS_PROFILE",
	// Anything nobody has thought of yet.
	"SOME_FUTURE_API_SECRET",
}

const secretMarker = "api-secret-value-for-"

func setAPISecrets(t *testing.T) {
	t.Helper()
	for _, name := range apiSecretNames {
		t.Setenv(name, secretMarker+name)
	}
}

// assertNoAPISecrets checks both names and values, so a secret copied under a
// different name also fails. Names in allowed are expected to be present.
func assertNoAPISecrets(t *testing.T, call toolCall, allowed ...string) {
	t.Helper()
	for _, name := range apiSecretNames {
		if slices.Contains(allowed, name) {
			continue
		}
		if _, ok := call.lookup(name); ok {
			t.Errorf("%q received API secret variable %s", call, name)
		}
		for _, kv := range call.Env {
			// Report the name only: a real environment may sit next to it.
			if key, value, _ := strings.Cut(kv, "="); value == secretMarker+name {
				t.Errorf("%q received the value of %s as %s", call, name, key)
			}
		}
	}
}

func assertEnv(t *testing.T, call toolCall, key, want string) {
	t.Helper()
	if got, ok := call.lookup(key); !ok || got != want {
		t.Errorf("%q: %s = %q (set: %t), want %q", call, key, got, ok, want)
	}
}

func assertNoEnv(t *testing.T, call toolCall, key string) {
	t.Helper()
	if _, ok := call.lookup(key); ok {
		t.Errorf("%q received %s, want it unset", call, key)
	}
}

// runPipelineStatus runs RunPipeline and returns the status and log it reported.
func runPipelineStatus(canvasJSON string, files []FileItem, action string, extraEnv []string, agentCtx *AgentContext) (status, logs string) {
	logChan := make(chan string, 100)
	drained := make(chan struct{})
	go func() {
		defer close(drained)
		for range logChan {
		}
	}()
	RunPipeline("child-env-test", testProjectID, canvasJSON, files, action, true, extraEnv, nil, agentCtx, logChan, nil, nil,
		func(s, l string) { status, logs = s, l })
	<-drained
	return status, logs
}

// runTestPipelineResult runs RunPipeline in a scratch directory and returns how
// the run ended.
func runTestPipelineResult(t *testing.T, canvasJSON string, files []FileItem, action string, extraEnv []string, agentCtx *AgentContext) (status, logs string) {
	t.Helper()
	return runPipelineStatus(canvasJSON, files, action, extraEnv, agentCtx)
}

// runTestPipeline runs RunPipeline and fails the test if the run does not
// succeed.
func runTestPipeline(t *testing.T, canvasJSON string, files []FileItem, action string, extraEnv []string, agentCtx *AgentContext) {
	t.Helper()
	if status, logs := runTestPipelineResult(t, canvasJSON, files, action, extraEnv, agentCtx); status != "SUCCESS" {
		t.Fatalf("%s run status = %q, want SUCCESS; logs:\n%s", action, status, logs)
	}
}

const testProjectID = "proj_child_env"

// A live (non-sandbox) canvas with every phase that starts a process.
const allPhasesCanvas = `{"nodes": [
	{"id": "aws_target_1", "data": {"tech": "Target", "environment": "aws"}},
	{"id": "code_repository_1", "data": {"tech": "Source", "repoUrl": "https://example.invalid/demo.git"}},
	{"id": "aws_instance.web_server", "data": {"tech": "Terraform"}},
	{"id": "open-port_1", "data": {"tech": "Ansible"}},
	{"id": "k8s_1", "data": {"tech": "Kubernetes"}}
]}`

func allPhasesFiles() []FileItem {
	return []FileItem{
		{Path: "terraform/main.tf", Content: "# test"},
		{Path: "ansible/hosts.ini", Content: "web ansible_host=aws_instance.web_server.public_ip ansible_user=ubuntu\n"},
		{Path: "ansible/playbook.yml", Content: "- hosts: all\n"},
		{Path: "k8s/deployment.yaml", Content: "# test"},
	}
}

func perRunEnv() []string {
	return []string{
		"AWS_ACCESS_KEY_ID=run-access-key",
		"AWS_SECRET_ACCESS_KEY=run-secret-key",
		"AWS_DEFAULT_REGION=eu-west-1",
		"GOOGLE_CREDENTIALS_CONTENT={}",
		"ANSIBLE_SSH_KEY_CONTENT=run-private-key",
		"ANSIBLE_SSH_USER=deployer",
		"TF_VAR_aws_ssh_pub_key=ssh-ed25519 AAAArun",
	}
}

func TestPipelineChildrenDoNotInheritAPISecrets(t *testing.T) {
	tests := []struct {
		action string
		// wantCalls lists every process the action must start.
		wantCalls []string
	}{
		{"deploy", []string{
			"git clone", "terraform init", "terraform apply",
			"terraform output -raw web_server_public_ip",
			"terraform output -raw gcp_instance_public_ip",
			"terraform output -json", "ansible-playbook", "kubectl apply",
			"terraform destroy",
		}},
		{"plan", []string{"terraform init", "terraform plan"}},
		{"destroy", []string{"terraform destroy"}},
	}

	for _, tt := range tests {
		t.Run(tt.action, func(t *testing.T) {
			setAPISecrets(t)
			t.Setenv("IS_DOCKER", "false")
			t.Setenv("VERBOSE", "true")
			t.Setenv("HOME", "/home/runner-test")
			t.Setenv("LANG", "C.UTF-8")
			t.Setenv("HTTPS_PROXY", "http://proxy.example.invalid:3128")
			t.Setenv("KUBECONFIG", "/home/runner-test/kubeconfig")
			calls := installFakeTools(t)
			t.Chdir(accessibleDir(t))

			// destroy sends no files and works on what is already there.
			files := allPhasesFiles()
			if tt.action == "destroy" {
				files = nil
				tfDir := filepath.Join("data", "workspace", "projects", testProjectID, targetLive, "terraform")
				if err := os.MkdirAll(tfDir, 0755); err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(filepath.Join(tfDir, "main.tf"), []byte("# test"), 0644); err != nil {
					t.Fatal(err)
				}
			}

			runTestPipeline(t, allPhasesCanvas, files, tt.action, perRunEnv(), nil)

			got := calls()
			for _, want := range tt.wantCalls {
				if !slices.ContainsFunc(got, func(c toolCall) bool { return strings.HasPrefix(c.String(), want) }) {
					t.Errorf("no process started matching %q; got %v", want, got)
				}
			}

			for _, call := range got {
				assertNoAPISecrets(t, call)
				if _, ok := call.lookup("PATH"); !ok {
					t.Errorf("%q has no PATH", call)
				}
				assertEnv(t, call, "HOME", "/home/runner-test")
				assertEnv(t, call, "LANG", "C.UTF-8")
				assertEnv(t, call, "HTTPS_PROXY", "http://proxy.example.invalid:3128")

				if call.Tool == "kubectl" {
					assertEnv(t, call, "KUBECONFIG", "/home/runner-test/kubeconfig")
				} else {
					assertNoEnv(t, call, "KUBECONFIG")
				}

				if call.Tool == "git" {
					// git clone gets no per-run credentials.
					assertNoEnv(t, call, "AWS_SECRET_ACCESS_KEY")
					continue
				}
				assertEnv(t, call, "AWS_ACCESS_KEY_ID", "run-access-key")
				assertEnv(t, call, "AWS_SECRET_ACCESS_KEY", "run-secret-key")
				assertEnv(t, call, "AWS_DEFAULT_REGION", "eu-west-1")
				assertEnv(t, call, "GOOGLE_CREDENTIALS", "{}")
				assertEnv(t, call, "ANSIBLE_SSH_USER", "deployer")
				assertEnv(t, call, "TF_VAR_aws_ssh_pub_key", "ssh-ed25519 AAAArun")
				if _, ok := call.lookup("ANSIBLE_SSH_KEY_PATH"); !ok {
					t.Errorf("%q has no ANSIBLE_SSH_KEY_PATH", call)
				}
				if call.Tool == "terraform" {
					assertEnv(t, call, "TF_LOG", "INFO")
				}
			}
		})
	}
}

// credentialHooks stands in for the API's Gateway hooks and records their use.
type credentialHooks struct {
	checks    int
	mintedFor []string
	checkErr  error
	mintErr   error
}

func (h *credentialHooks) agentContext() *AgentContext {
	return &AgentContext{
		AgentID: "agent-abc123", ProjectID: "proj_xyz789", GatewayURL: "https://gateway.example.invalid", PrivateKeyPEM: "agent-key",
		CheckRunCredentials: func() error { h.checks++; return h.checkErr },
		MintRunCredential: func(runID string) (string, error) {
			h.mintedFor = append(h.mintedFor, runID)
			if h.mintErr != nil {
				return "", h.mintErr
			}
			return "wrc1.run-credential-for-" + runID, nil
		},
	}
}

// `whiparc sandbox proxy`, started underneath ansible-playbook on a local_agent
// run, authenticates to the Gateway with a per-run credential. The
// deployment-wide Gateway secret reaches no child process, ansible-playbook
// included, and the credential reaches ansible-playbook only.
func TestLocalAgentRunGivesAnsibleARunCredentialAndNoGatewaySecret(t *testing.T) {
	setAPISecrets(t)
	t.Setenv("IS_DOCKER", "false")
	calls := installFakeTools(t)
	t.Chdir(accessibleDir(t))

	hooks := &credentialHooks{}
	runTestPipeline(t, allPhasesCanvas, allPhasesFiles(), "deploy", perRunEnv(), hooks.agentContext())

	if hooks.checks != 1 {
		t.Errorf("gateway preflight ran %d times, want once", hooks.checks)
	}
	if len(hooks.mintedFor) != 1 || hooks.mintedFor[0] != "child-env-test" {
		t.Errorf("credential minted for runs %v, want only the run being executed", hooks.mintedFor)
	}

	sawAnsible := false
	for _, call := range calls() {
		// No process, ansible-playbook included, gets either name of the secret
		// or any copy of its value.
		assertNoAPISecrets(t, call)
		assertNoEnv(t, call, "GATEWAY_RUNNER_SECRET")
		assertNoEnv(t, call, "WHIPARC_GATEWAY_SECRET")
		if call.Tool == "ansible-playbook" {
			sawAnsible = true
			assertEnv(t, call, "WHIPARC_RUN_CREDENTIAL", "wrc1.run-credential-for-child-env-test")
		} else {
			assertNoEnv(t, call, "WHIPARC_RUN_CREDENTIAL")
		}
	}
	if !sawAnsible {
		t.Error("ansible-playbook was never started")
	}
}

// A host WHIPARC_GATEWAY_SECRET (the hosted compose file used to set one on the
// API container) must not come back by way of the host environment.
func TestHostGatewaySecretIsNeverPassedOnAnyRunKind(t *testing.T) {
	setAPISecrets(t)
	t.Setenv("IS_DOCKER", "false")
	calls := installFakeTools(t)
	t.Chdir(t.TempDir())

	runTestPipeline(t, allPhasesCanvas, allPhasesFiles(), "deploy", perRunEnv(), nil)
	hooks := &credentialHooks{}
	runTestPipeline(t, allPhasesCanvas, allPhasesFiles(), "deploy", perRunEnv(), hooks.agentContext())

	got := calls()
	if len(got) == 0 {
		t.Fatal("no processes started")
	}
	for _, call := range got {
		assertNoEnv(t, call, "WHIPARC_GATEWAY_SECRET")
		assertNoEnv(t, call, "GATEWAY_RUNNER_SECRET")
		if call.Tool != "ansible-playbook" {
			assertNoEnv(t, call, "WHIPARC_RUN_CREDENTIAL")
		}
	}
}

// A run that is not a local_agent run never gets a Gateway credential.
func TestRunWithoutAgentGetsNoRunCredential(t *testing.T) {
	setAPISecrets(t)
	t.Setenv("IS_DOCKER", "false")
	calls := installFakeTools(t)
	t.Chdir(t.TempDir())

	runTestPipeline(t, allPhasesCanvas, allPhasesFiles(), "deploy", perRunEnv(), nil)
	for _, call := range calls() {
		assertNoEnv(t, call, "WHIPARC_RUN_CREDENTIAL")
	}
}

// If the Gateway cannot accept run credentials the run stops before Terraform
// changes anything, and nothing is started.
func TestLocalAgentRunFailsBeforeAnyPhaseWhenGatewayCannotAcceptCredentials(t *testing.T) {
	setAPISecrets(t)
	t.Setenv("IS_DOCKER", "false")
	calls := installFakeTools(t)
	t.Chdir(t.TempDir())

	hooks := &credentialHooks{checkErr: errors.New("the Agent Gateway is too old")}
	status, logs := runTestPipelineResult(t, allPhasesCanvas, allPhasesFiles(), "deploy", perRunEnv(), hooks.agentContext())

	if status != "FAILED" {
		t.Errorf("status = %q, want FAILED", status)
	}
	if !strings.Contains(logs, "the Agent Gateway is too old") {
		t.Errorf("logs do not say why:\n%s", logs)
	}
	if got := calls(); len(got) != 0 {
		t.Errorf("processes started despite the failed preflight: %v", got)
	}
	if len(hooks.mintedFor) != 0 {
		t.Errorf("a credential was minted despite the failed preflight")
	}
}

func TestLocalAgentRunFailsWhenCredentialCannotBeCreated(t *testing.T) {
	setAPISecrets(t)
	t.Setenv("IS_DOCKER", "false")
	calls := installFakeTools(t)
	t.Chdir(t.TempDir())

	hooks := &credentialHooks{mintErr: errors.New("signing failed")}
	status, logs := runTestPipelineResult(t, allPhasesCanvas, allPhasesFiles(), "deploy", perRunEnv(), hooks.agentContext())

	if status != "FAILED" || !strings.Contains(logs, "signing failed") {
		t.Errorf("status = %q, logs:\n%s", status, logs)
	}
	for _, call := range calls() {
		if call.Tool == "ansible-playbook" {
			t.Errorf("ansible-playbook started without a credential: %q", call)
		}
	}
}

// With no hooks at all the runner must fail closed, not fall back to passing
// anything from the host environment.
func TestLocalAgentRunWithoutCredentialHooksFailsClosed(t *testing.T) {
	setAPISecrets(t)
	t.Setenv("IS_DOCKER", "false")
	calls := installFakeTools(t)
	t.Chdir(t.TempDir())

	agentCtx := &AgentContext{AgentID: "agent-abc123", ProjectID: "proj_xyz789", GatewayURL: "https://gateway.example.invalid", PrivateKeyPEM: "agent-key"}
	status, _ := runTestPipelineResult(t, allPhasesCanvas, allPhasesFiles(), "deploy", perRunEnv(), agentCtx)

	if status != "FAILED" {
		t.Errorf("status = %q, want FAILED", status)
	}
	for _, call := range calls() {
		assertNoEnv(t, call, "WHIPARC_GATEWAY_SECRET")
		if call.Tool == "ansible-playbook" {
			t.Errorf("ansible-playbook started: %q", call)
		}
	}
}

// Plan and destroy never run Ansible, so they do not depend on the Gateway.
func TestLocalAgentPlanDoesNotNeedTheGateway(t *testing.T) {
	setAPISecrets(t)
	t.Setenv("IS_DOCKER", "false")
	installFakeTools(t)
	t.Chdir(t.TempDir())

	hooks := &credentialHooks{checkErr: errors.New("gateway down")}
	runTestPipeline(t, allPhasesCanvas, allPhasesFiles(), "plan", perRunEnv(), hooks.agentContext())
	if hooks.checks != 0 || len(hooks.mintedFor) != 0 {
		t.Errorf("plan used the Gateway hooks: checks=%d minted=%v", hooks.checks, hooks.mintedFor)
	}
}

// With no per-run environment the runner used to leave exec.Cmd.Env nil, which
// passes the whole parent environment to the child.
func TestCommandsWithoutRunEnvDoNotInheritAPISecrets(t *testing.T) {
	setAPISecrets(t)
	calls := installFakeTools(t)
	workDir := accessibleDir(t)

	logChan := make(chan string, 100)
	if err := spawnCommand("curl", []string{"-X", "PUT", "http://example.invalid/bucket"}, workDir, nil, nil, logChan); err != nil {
		t.Fatal(err)
	}
	if _, err := registerLocalStackAMI("example.invalid", "us-east-1", ""); err != nil {
		t.Fatal(err)
	}

	got := calls()
	if len(got) != 2 {
		t.Fatalf("got %d calls, want 2: %v", len(got), got)
	}
	for _, call := range got {
		assertNoAPISecrets(t, call)
	}
}
