package runner

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"api/dialcred"
)

type FileItem struct {
	Path    string `json:"path"`
	Content string `json:"content"`
}

type Node struct {
	ID   string      `json:"id"`
	Data interface{} `json:"data"`
}

type Canvas struct {
	Nodes []Node      `json:"nodes"`
	Edges interface{} `json:"edges"`
}

// RepositoryConfig holds the source repository details pulled from a Code Repository
// ("Source") node on the canvas, if one is present.
type RepositoryConfig struct {
	Present bool
	URL     string
	Branch  string
}

// extractRepositoryConfig scans the canvas JSON for a Code Repository node and returns
// its repo URL / branch parameters. Present is false if no such node exists on the canvas.
func extractRepositoryConfig(canvasJSON string) RepositoryConfig {
	var canvas struct {
		Nodes []struct {
			ID   string      `json:"id"`
			Data interface{} `json:"data"`
		} `json:"nodes"`
	}

	cfg := RepositoryConfig{}
	if err := json.Unmarshal([]byte(canvasJSON), &canvas); err != nil {
		return cfg
	}

	for _, node := range canvas.Nodes {
		dataMap, ok := node.Data.(map[string]interface{})
		if !ok {
			continue
		}
		tech, _ := dataMap["tech"].(string)
		if tech != "Source" {
			continue
		}
		cfg.Present = true
		if v, ok := dataMap["repoUrl"].(string); ok {
			cfg.URL = strings.TrimSpace(v)
		}
		if v, ok := dataMap["branch"].(string); ok {
			cfg.Branch = strings.TrimSpace(v)
		}
	}

	return cfg
}

// isSandbox parses the canvas JSON and determines if the current deployment targets the sandbox environment.
// IsSandbox is the exported entry point isSandbox's logic, used by main.go
// (outside this package) to decide whether it's safe to fall back to the
// shared sandbox SSH keypair for a deploy — see extractSecretsAndEnvironment
// and readSandboxPublicKey in main.go. A real AWS/GCP/Azure deploy must never
// silently reuse that shared key; only a LocalStack sandbox run may.
func IsSandbox(canvasJSON string) bool {
	return isSandbox(canvasJSON)
}

func isSandbox(canvasJSON string) bool {
	var canvas struct {
		Nodes []struct {
			ID   string                 `json:"id"`
			Data map[string]interface{} `json:"data"`
		} `json:"nodes"`
	}
	if err := json.Unmarshal([]byte(canvasJSON), &canvas); err != nil {
		return false
	}

	hasCloudTarget := false
	for _, node := range canvas.Nodes {
		if strings.HasPrefix(node.ID, "aws_target") {
			hasCloudTarget = true
			// The frontend's AWS Target inspector only writes an explicit
			// "environment" value into the saved node data once the user
			// actually touches the dropdown — a freshly dropped node just
			// *displays* "LocalStack (Sandbox)" as its default without
			// persisting it (see apps/web/app/workspace/page.tsx's
			// `environmentVal = data?.environment || 'localstack'`). So an
			// absent/empty environment field means the same thing the UI
			// shows: LocalStack. Only an explicit non-"localstack" value
			// (e.g. "aws") means a real live deploy.
			env := ""
			if params, ok := node.Data["parameters"].(map[string]interface{}); ok {
				if e, ok := params["environment"].(string); ok {
					env = e
				}
			}
			if env == "" {
				if e, ok := node.Data["environment"].(string); ok {
					env = e
				}
			}
			if env == "" || env == "localstack" {
				return true
			}
		} else if strings.HasPrefix(node.ID, "gcp_target") {
			hasCloudTarget = true
		}
	}
	// If there's no cloud target node (only Ansible nodes), it's a sandbox run.
	return !hasCloudTarget
}

var awsRegionShape = regexp.MustCompile(`^[a-z]{2}(-[a-z]+)+-[0-9]$`)

// targetAWSRegion is the region the generated AWS provider uses: the first AWS
// Target's, or us-east-1. A value that is not shaped like a region falls back
// too, since it goes into a request header below.
func targetAWSRegion(canvasJSON string) string {
	var canvas struct {
		Nodes []struct {
			ID   string                 `json:"id"`
			Data map[string]interface{} `json:"data"`
		} `json:"nodes"`
	}
	if err := json.Unmarshal([]byte(canvasJSON), &canvas); err == nil {
		for _, node := range canvas.Nodes {
			if !strings.HasPrefix(node.ID, "aws_target") {
				continue
			}
			if region, _ := node.Data["region"].(string); awsRegionShape.MatchString(region) {
				return region
			}
			break
		}
	}
	return "us-east-1"
}

// registerAMIArgs builds the curl call that registers the sandbox image. AMIs
// belong to a region, and LocalStack takes the region from the credential scope
// of the Authorization header; without one it registers in us-east-1, where a
// provider set to another region cannot find it. LocalStack does not check the
// signature.
// LocalStack likewise takes the account from the access key ID there: account
// is a project's 12-digit ID, or "" for the default account.
func registerAMIArgs(localstackHost, region, account string) []string {
	accessKey := account
	if accessKey == "" {
		accessKey = "test"
	}
	return []string{
		"-s", "-X", "POST", fmt.Sprintf("http://%s:4566/", localstackHost),
		"-H", "Content-Type: application/x-www-form-urlencoded",
		"-H", fmt.Sprintf("Authorization: AWS4-HMAC-SHA256 Credential=%s/20260101/%s/ec2/aws4_request, SignedHeaders=host, Signature=0", accessKey, region),
		"-d", "Action=RegisterImage&Name=whiparc-ami&RootDeviceName=%2Fdev%2Fsda1&Version=2016-11-15",
	}
}

// registerLocalStackAMI registers a dummy AMI in LocalStack and returns the assigned AMI ID.
// LocalStack 3.x does not pre-seed any AMIs, so Terraform fails with "couldn't find resource"
// unless we register one before running terraform apply.
func registerLocalStackAMI(localstackHost, region, account string) (string, error) {
	cmd := childCommand(nil, "curl", registerAMIArgs(localstackHost, region, account)...)
	out, err := cmd.Output()
	if err != nil {
		return "", fmt.Errorf("curl failed: %w", err)
	}
	re := regexp.MustCompile(`<imageId>(ami-[a-f0-9]+)</imageId>`)
	m := re.FindSubmatch(out)
	if len(m) < 2 {
		return "", fmt.Errorf("could not parse AMI ID from LocalStack response: %s", string(out))
	}
	return string(m[1]), nil
}

// AgentContext carries the resolved local sandbox agent for a project's
// `local_agent` deployment target (Phase 1 opt-in beta — see
// obsidian_memory/08.4 and 03.6). It is resolved by the caller (main.go's
// handleDeploy/handleDestroy, via a DB lookup) and passed in, keeping this
// package free of database/sql — it never talks to the DB itself.
type AgentContext struct {
	AgentID       string
	ProjectID     string
	GatewayURL    string
	PrivateKeyPEM string

	// CheckRunCredentials reports, before any phase starts, whether the Gateway
	// can accept run credentials, so a run fails early instead of after
	// Terraform has applied. MintRunCredential returns the credential for one
	// run's Ansible phase. Both are supplied by the caller, which holds the
	// Gateway secret; this package never sees it.
	CheckRunCredentials func() error
	MintRunCredential   func(runID string) (string, error)
}

// localAgentHostsINI is the Ansible inventory for a local_agent run. The
// host/port values here are never dialed directly over TCP/IP — each host's
// own ansible_ssh_common_args carries a ProxyCommand naming that host's
// --service, which is what actually routes the connection through the
// Gateway tunnel to a specific local SSH container.
//
// Per-host (not global) common-args is required, not a style choice: a
// single global --ssh-common-args CLI flag can't express two different
// ProxyCommands for two different hosts, and Ansible's inventory-level vars
// take precedence over that CLI flag anyway (obsidian_memory/08.4's Phase 1
// hardening item #4 hit exactly this — a global override for one thing
// silently discarding another). This previously hardcoded a single
// "agent-tunnel" host wired to --service=ssh:2222 unconditionally, so a node
// needing the sandbox's second SSH container (ubuntu_ssh_2, ssh:2223) could
// never be reached via local_agent even though the Agent's own allowlist
// (Phase 2) already permits it.
//
// Mirrors the docker-sandbox path's own !hasTfNodes shape immediately below
// this function (both ubuntu_ssh_1 and ubuntu_ssh_2 exposed under one
// [webservers] group) so a pure-Ansible local_agent run reaches both sandbox
// SSH containers, not just the first. The hasTfNodes case still targets a
// single host, matching a real Terraform-provisioned instance's single
// public IP — there is only ever one such instance today.
func localAgentHostsINI(agentCtx *AgentContext, hasTfNodes bool) string {
	hostLine := func(name, service string) string {
		return fmt.Sprintf("%s ansible_host=%s ansible_port=2222 ansible_user=ubuntu ansible_ssh_common_args=%s\n",
			name, name, localAgentHostSSHCommonArgs(agentCtx, service))
	}

	var hosts string
	if hasTfNodes {
		hosts = hostLine("agent-tunnel", "ssh:2222")
	} else {
		hosts = hostLine("agent-tunnel-1", "ssh:2222") + hostLine("agent-tunnel-2", "ssh:2223")
	}

	return strings.ReplaceAll(fmt.Sprintf(`[webservers]
%s
[all__COLON__vars]
ansible_python_interpreter=/usr/bin/python3`, hosts), "__COLON__", ":")
}

// localAgentHostSSHCommonArgs builds one host's ansible_ssh_common_args
// inventory value: a ProxyCommand that bridges Ansible's SSH connection for
// that specific host through the Gateway tunnel to the named service,
// instead of a direct dial (see obsidian_memory/08.4's Phase 1 design).
// OpenSSH itself spawns this as a subprocess, feeding it stdin/stdout as the
// transport; the ansible-playbook subprocess model otherwise stays exactly as
// it is for the live/docker targets. Single-quote-wrapped to match this
// file's existing ansible_ssh_common_args='...' convention (see the
// [all:vars] block below) — required here since the value contains spaces
// and, via %q, embedded double quotes around the ProxyCommand itself.
func localAgentHostSSHCommonArgs(agentCtx *AgentContext, service string) string {
	proxyCommand := fmt.Sprintf("%s sandbox proxy --agent-id=%s --service=%s --gateway=%s --project=%s",
		cliHelperPath(), agentCtx.AgentID, service, agentCtx.GatewayURL, agentCtx.ProjectID)
	return fmt.Sprintf("'-o StrictHostKeyChecking=no -o ProxyCommand=%q'", proxyCommand)
}

// cliHelperPath resolves the `whiparc` CLI binary used as the SSH
// ProxyCommand target for local_agent runs (see the ansibleArgs branch in
// RunPipeline). The hosted Runner's host/container must have this binary
// available — it already does, via the existing CLI release pipeline.
func cliHelperPath() string {
	if p := os.Getenv("WHIPARC_CLI_PATH"); p != "" {
		return p
	}
	return "whiparc"
}

// SecretRedactor masks sensitive credentials values inside log lines
type SecretRedactor struct {
	secrets []string
}

func (sr *SecretRedactor) Scrub(line string) string {
	if sr == nil {
		return line
	}
	for _, s := range sr.secrets {
		s = strings.TrimSpace(s)
		if len(s) > 5 {
			line = strings.ReplaceAll(line, s, "***REDACTED***")
		}
	}
	return line
}

func mergeEnvironments(base []string, overrides []string) []string {
	envMap := make(map[string]string)
	for _, kv := range base {
		parts := strings.SplitN(kv, "=", 2)
		if len(parts) == 2 {
			envMap[parts[0]] = parts[1]
		}
	}
	for _, kv := range overrides {
		parts := strings.SplitN(kv, "=", 2)
		if len(parts) == 2 {
			envMap[parts[0]] = parts[1]
		}
	}
	var merged []string
	for k, v := range envMap {
		merged = append(merged, fmt.Sprintf("%s=%s", k, v))
	}
	return merged
}

// outputGrace is how long the output of a command that has exited may stay open,
// because something it started in the background still holds it, before the
// runner stops reading.
const outputGrace = 2 * time.Second

// Spawns a command, scans output line-by-line, and streams it with timestamps to logChan
func spawnCommand(name string, args []string, dir string, env []string, redactor *SecretRedactor, logChan chan<- string) error {
	ts := time.Now().Format("2006-01-02 15:04:05.000")
	logChan <- fmt.Sprintf("[%s] [RUNNER] Executing: %s %s\n", ts, name, redactor.Scrub(strings.Join(args, " ")))

	cmd := childCommand(env, name, args...)
	cmd.Dir = dir

	// The runner owns these pipes instead of using StdoutPipe and StderrPipe:
	// cmd.Wait closes those as soon as the command exits, which loses output
	// that has not been read yet.
	stdout, stdoutW, err := os.Pipe()
	if err != nil {
		return err
	}
	defer stdout.Close()
	stderr, stderrW, err := os.Pipe()
	if err != nil {
		stdoutW.Close()
		return err
	}
	defer stderr.Close()
	cmd.Stdout, cmd.Stderr = stdoutW, stderrW

	err = cmd.Start()
	// The child has its own copies; ours would keep the pipes open forever.
	stdoutW.Close()
	stderrW.Close()
	if err != nil {
		return err
	}
	if limit := commandTimeLimit(name, args); limit > 0 {
		timer := time.AfterFunc(limit, func() { _ = cmd.Process.Kill() })
		defer timer.Stop()
	}

	outputChan := make(chan string)
	var scanners sync.WaitGroup
	scan := func(r io.Reader) {
		defer scanners.Done()
		scanner := bufio.NewScanner(r)
		for scanner.Scan() {
			outputChan <- scanner.Text()
		}
		// ErrClosed means the runner stopped reading after outputGrace.
		if err := scanner.Err(); err != nil && !errors.Is(err, os.ErrClosed) {
			outputChan <- fmt.Sprintf("[ERROR] failed to scan command output: %v", err)
			// Keep draining so the child cannot block on a full pipe.
			_, _ = io.Copy(io.Discard, r)
		}
	}
	scanners.Add(2)
	go scan(stdout)
	go scan(stderr)

	waited := make(chan error, 1)
	go func() {
		waitErr := cmd.Wait()
		// Whatever the command left running would keep its pipes open and,
		// when it runs as the runner account, still run after this run.
		killProcessGroup(cmd)
		scanned := make(chan struct{})
		go func() {
			scanners.Wait()
			close(scanned)
		}()
		select {
		case <-scanned:
		case <-time.After(outputGrace):
			stdout.Close()
			stderr.Close()
			<-scanned
		}
		waited <- waitErr
		// Close the channel only after both scanners are done with it: a
		// send on a closed channel panics the whole API.
		close(outputChan)
	}()

	for line := range outputChan {
		tsLine := time.Now().Format("2006-01-02 15:04:05.000")
		logChan <- fmt.Sprintf("[%s] %s\n", tsLine, redactor.Scrub(line))
	}

	waitErr := <-waited
	state := cmd.ProcessState
	if state != nil && !state.Success() {
		return fmt.Errorf("command failed with exit code %d", state.ExitCode())
	}
	return waitErr
}

func RunPipeline(
	runID string,
	projectID string,
	canvasJSON string,
	files []FileItem,
	action string,
	autoDestroy bool,
	extraEnv []string,
	secretsToMask []string,
	agentCtx *AgentContext,
	logChan chan<- string,
	onNodeStatus func(nodeId, status string),
	onStatusChange func(status string),
	onComplete func(status string, logs string),
) {
	isDocker := os.Getenv("IS_DOCKER") == "true"
	isSandboxRun := isSandbox(canvasJSON)
	isLocalAgentRun := agentCtx != nil && agentCtx.AgentID != ""
	accumulatedLogs := ""

	redactor := &SecretRedactor{secrets: secretsToMask}

	// Helper to emit logs with prepended timestamps
	emit := func(msg string) {
		lines := strings.Split(msg, "\n")
		formattedMsg := ""
		for i, line := range lines {
			if i == len(lines)-1 && line == "" {
				break
			}
			tsLine := fmt.Sprintf("[%s] %s\n", time.Now().Format("2006-01-02 15:04:05.000"), redactor.Scrub(line))
			formattedMsg += tsLine
		}
		accumulatedLogs += formattedMsg
		logChan <- formattedMsg
	}

	defer func() {
		close(logChan)
	}()

	// Cleanups run before onComplete reports the run as finished, so that the
	// project's next run can never overlap them.
	var cleanups []func()
	runCleanups := func() {
		for _, cleanup := range cleanups {
			cleanup()
		}
		cleanups = nil
	}
	defer runCleanups()
	report := onComplete
	onComplete = func(status string, logs string) {
		runCleanups()
		report(status, logs)
	}

	failSetup := func(err error) {
		emit(fmt.Sprintf("[ERROR] Failed to prepare the run workspace: %v", err))
		onComplete("FAILED", accumulatedLogs)
	}

	ws, err := newWorkspace(projectID, targetName(isSandboxRun))
	if err != nil {
		failSetup(err)
		return
	}
	runDir := ws.dir

	emit(fmt.Sprintf("[RUNNER] Starting pipeline run %s (Action: %s, Auto-Cleanup: %t)", runID, action, autoDestroy))
	if line := describeRunner(isDocker); line != "" {
		emit(line)
	}

	// Everything the API does inside the workspace goes through confined
	// directories (see confined.go), and credential files live in secrets,
	// outside every workspace. The runner account has to be able to traverse
	// the workspace, hence 0755.
	if err := os.MkdirAll(runDir, 0o755); err != nil {
		failSetup(err)
		return
	}
	runFiles, err := openConfinedDir(runDir)
	if err != nil {
		failSetup(err)
		return
	}
	defer runFiles.Close()
	if err := runFiles.handOver(); err != nil {
		failSetup(fmt.Errorf("handing the workspace to the runner account: %w", err))
		return
	}
	secrets, err := newSecretsDir()
	if err != nil {
		failSetup(err)
		return
	}
	cleanups = append(cleanups, secrets.remove)

	// Write GCP credentials JSON if present
	for i, kv := range extraEnv {
		if strings.HasPrefix(kv, "GOOGLE_CREDENTIALS_CONTENT=") {
			content := strings.TrimPrefix(kv, "GOOGLE_CREDENTIALS_CONTENT=")
			gcpCredsFilePath, err := secrets.write("gcp-creds.json", []byte(content))
			if err != nil {
				failSetup(err)
				return
			}
			extraEnv[i] = "GOOGLE_CREDENTIALS=" + content
			extraEnv = append(extraEnv, "GOOGLE_APPLICATION_CREDENTIALS="+gcpCredsFilePath)
			break
		}
	}

	// Write SSH PEM private key if present (only when NOT targeting the local sandbox)
	var sshKeyFilePath string
	if !isSandboxRun {
		for i, kv := range extraEnv {
			if strings.HasPrefix(kv, "ANSIBLE_SSH_KEY_CONTENT=") {
				content := strings.TrimPrefix(kv, "ANSIBLE_SSH_KEY_CONTENT=")
				sshKeyFilePath, err = secrets.write("ansible-ssh-key.pem", []byte(content))
				if err != nil {
					failSetup(err)
					return
				}
				extraEnv[i] = "ANSIBLE_SSH_KEY_PATH=" + sshKeyFilePath
				break
			}
		}
	}

	// Both file-writing loops below join these paths onto runDir, so the whole
	// list has to pass before either one writes anything.
	if err := ValidateFiles(files); err != nil {
		emit(fmt.Sprintf("[ERROR] %v", err))
		onComplete("FAILED", accumulatedLogs)
		return
	}

	localstackHost := "localhost"
	if isDocker {
		localstackHost = "localstack"
	}

	var canvas struct {
		Nodes []struct {
			ID   string `json:"id"`
			Data struct {
				Tech string `json:"tech"`
			} `json:"data"`
		} `json:"nodes"`
	}
	hasTfNodes := false
	hasAnsibleNodes := false
	hasK8sNodes := false

	var tfNodeIDs, ansibleNodeIDs, k8sNodeIDs, sourceNodeIDs, targetNodeIDs, allNodeIDs []string

	if err := json.Unmarshal([]byte(canvasJSON), &canvas); err == nil {
		for _, node := range canvas.Nodes {
			allNodeIDs = append(allNodeIDs, node.ID)
			switch node.Data.Tech {
			case "Terraform":
				hasTfNodes = true
				tfNodeIDs = append(tfNodeIDs, node.ID)
			case "Ansible":
				hasAnsibleNodes = true
				ansibleNodeIDs = append(ansibleNodeIDs, node.ID)
			case "Kubernetes":
				hasK8sNodes = true
				k8sNodeIDs = append(k8sNodeIDs, node.ID)
			case "Source":
				sourceNodeIDs = append(sourceNodeIDs, node.ID)
			case "Target":
				targetNodeIDs = append(targetNodeIDs, node.ID)
			}
		}
	} else {
		emit(fmt.Sprintf("[WARNING] Canvas JSON parsing failed: %v. Running all phases.", err))
		hasTfNodes = true
		hasAnsibleNodes = true
		hasK8sNodes = true
	}

	emitNodeStatus := func(nodeId, status string) {
		if onNodeStatus != nil {
			onNodeStatus(nodeId, status)
		}
	}

	emitSliceStatus := func(ids []string, status string) {
		for _, id := range ids {
			emitNodeStatus(id, status)
		}
	}

	emit(fmt.Sprintf("[RUNNER_DEBUG] parsed hasTfNodes=%t, hasAnsibleNodes=%t, hasK8sNodes=%t", hasTfNodes, hasAnsibleNodes, hasK8sNodes))

	verboseMode := os.Getenv("VERBOSE") == "true"
	tfEnv := []string{
		"AWS_ACCESS_KEY_ID=test",
		"AWS_SECRET_ACCESS_KEY=test",
		"AWS_DEFAULT_REGION=us-east-1",
	}
	if verboseMode {
		tfEnv = append(tfEnv, "TF_LOG=INFO")
	}
	if len(extraEnv) > 0 {
		tfEnv = mergeEnvironments(tfEnv, extraEnv)
	}
	cacheEnv, err := pluginCacheEnv(ws)
	if err != nil {
		failSetup(err)
		return
	}
	tfEnv = mergeEnvironments(tfEnv, cacheEnv)
	tfDir := ws.terraformDir()

	// Terraform's pointer to the backend the directory was last initialised
	// with, relative to runDir.
	backendPointerRel := filepath.Join("terraform", ".terraform", "terraform.tfstate")

	// A local_agent deploy that will run Ansible needs the Gateway to accept run
	// credentials. Find out now, before Terraform changes anything.
	if isLocalAgentRun && hasAnsibleNodes && action != "destroy" && action != "plan" {
		var err error
		if agentCtx.CheckRunCredentials == nil {
			err = errors.New("no run credential source configured")
		} else {
			err = agentCtx.CheckRunCredentials()
		}
		if err != nil {
			emit(fmt.Sprintf("[ERROR] Sandbox Agent Gateway cannot accept this run: %v", err))
			emitSliceStatus(allNodeIDs, "failed")
			onComplete("FAILED", accumulatedLogs)
			return
		}
	}

	ensureStateBucket := func() {
		_ = spawnCommand("curl", []string{"-X", "PUT", fmt.Sprintf("http://%s:4566/%s", localstackHost, managedStateBucket)}, runDir, nil, redactor, logChan)
	}

	// ==========================================
	// ACTION: DESTROY
	// ==========================================
	if action == "destroy" {
		emitSliceStatus(allNodeIDs, "pending")
		emitSliceStatus(targetNodeIDs, "completed")
		emitSliceStatus(sourceNodeIDs, "completed")
		emitSliceStatus(ansibleNodeIDs, "completed")
		emitSliceStatus(k8sNodeIDs, "completed")

		// What gets destroyed is decided by what this project applied, not by
		// the nodes currently on the canvas.
		other := ws.sibling(otherTarget(ws.target))
		applied := ws.appliedState()
		otherApplied := other.appliedState() != ""
		hasConfig := fileExists(filepath.Join(tfDir, "main.tf"))

		refuse := func(msg string) {
			emit("[ERROR] " + msg)
			emitSliceStatus(tfNodeIDs, "failed")
			onComplete("FAILED", accumulatedLogs)
		}

		switch {
		case applied == "" && otherApplied:
			refuse(fmt.Sprintf("Nothing is applied on this project's %s target, but its %s target still has applied infrastructure. Set the canvas target to match it and destroy again.", ws.target, other.target))
			return
		case applied != "" && !hasConfig:
			refuse("This project has Terraform state but no matching configuration (it was adopted from the old shared workspace). Run Plan to review the changes, then Deploy once, then Destroy.")
			return
		case hasConfig:
			if otherApplied {
				emit(fmt.Sprintf("[WARNING] This project's %s target also has applied infrastructure. This run does not destroy it.", other.target))
			}
			emit("\n=========================================")
			emit("[PHASE DESTROY] AWS Teardown (Terraform)")
			emit("=========================================\n")

			if isDocker && isSandboxRun && ws.usesManagedBucket(ws.terraformDir()) {
				ensureStateBucket()
			}
			if err := runTerraformInit(ws, tfDir, false, tfEnv, redactor, logChan); err != nil {
				refuse(fmt.Sprintf("Terraform init failed: %v", err))
				return
			}

			var tfDestroyWg sync.WaitGroup
			tfDestroyWg.Add(1)
			tfDestroyWrapped := make(chan string, 200)
			go func() {
				defer tfDestroyWg.Done()
				for msg := range tfDestroyWrapped {
					logChan <- msg
					for _, id := range tfNodeIDs {
						if strings.Contains(msg, id+": Destroying") || strings.Contains(msg, id+": Still destroying") {
							emitNodeStatus(id, "running")
						} else if strings.Contains(msg, id+": Destruction complete") {
							emitNodeStatus(id, "completed")
						}
					}
				}
			}()
			destroyErr := spawnCommand("terraform", []string{"destroy", "-auto-approve"}, tfDir, tfEnv, redactor, tfDestroyWrapped)
			close(tfDestroyWrapped)
			tfDestroyWg.Wait()

			if destroyErr != nil {
				refuse(fmt.Sprintf("Terraform destroy failed: %v", destroyErr))
				return
			}
			if err := ws.markDestroyed(); err != nil {
				emit(fmt.Sprintf("[WARNING] Failed to record the teardown: %v", err))
			}
			emitSliceStatus(tfNodeIDs, "completed")
		default:
			emit("[RUNNER] No active Terraform configurations found. Skip teardown.")
			emitSliceStatus(tfNodeIDs, "completed")
		}

		emit("\n[RUNNER] Infrastructure tear-down completed successfully!")
		onComplete("SUCCESS", accumulatedLogs)
		return
	}

	// ==========================================
	// ACTION: PLAN (DRY RUN)
	// ==========================================
	// Deliberately Terraform-only and read-only, per product-memory 08.5 item
	// A9's "keep v1 simple" scoping: writes the compiled Terraform files to a
	// scratch directory (see preparePlanDir), runs `terraform init` + `plan`
	// (no -auto-approve — plan never mutates state), and stops.
	// No Ansible/Kubernetes phases (a "dry run" of a config-management/K8s
	// apply isn't the same operation and isn't what this feature asks for),
	// no local_agent/SSH routing (never reached, since Ansible is skipped),
	// no auto-destroy (nothing was created to destroy), and no per-node
	// status animation (a node isn't "completed" just because a plan
	// mentioned it — that would misleadingly imply it's actually provisioned).
	if action == "plan" {
		emitSliceStatus(allNodeIDs, "pending")

		var mainTf string
		hasMainTf := false
		others := map[string]string{}
		for _, file := range files {
			name, ok := terraformFileName(file.Path)
			if !ok {
				continue
			}
			if name == "main.tf" {
				mainTf, hasMainTf = file.Content, true
			} else {
				others[name] = file.Content
			}
		}

		if !hasTfNodes || !hasMainTf {
			emit("\n[RUNNER] No Terraform configuration on this canvas — nothing to plan.")
			onComplete("SUCCESS", accumulatedLogs)
			return
		}

		cleanupPlan, err := ws.preparePlanDir(mainTf, others, localstackHost)
		cleanups = append(cleanups, cleanupPlan)
		if err != nil {
			failSetup(err)
			return
		}
		planDir := ws.planDir()
		emit("[COMPILER] Created terraform/main.tf")
		if ws.appliedState() == stateInS3 && !ws.usesManagedBucket(planDir) {
			emit("[WARNING] The applied state is in the sandbox S3 backend but the planned configuration has none, so this plan compares against an empty state.")
		}

		emit("\n=========================================")
		emit("[PHASE 01] Terraform Plan (Dry Run — No Changes Applied)")
		emit("=========================================\n")

		if isDocker && isSandboxRun {
			emit("[RUNNER] Ensuring LocalStack S3 state bucket exists...")
			ensureStateBucket()
			// Deliberately no AMI pre-registration here (unlike the deploy
			// path): a plan never calls the provider to validate a new
			// resource's own attribute values like an AMI ID, only init's
			// backend/provider setup — so the placeholder AMI in main.tf is
			// harmless for a plan and patching it would be dead work.
		}

		// Never -force-copy here: a plan must not move state.
		if err := runTerraformInit(ws, planDir, false, tfEnv, redactor, logChan); err != nil {
			emit(fmt.Sprintf("[ERROR] Terraform init failed: %v", err))
			onComplete("FAILED", accumulatedLogs)
			return
		}

		planErr := spawnCommand("terraform", []string{"plan", "-input=false"}, planDir, tfEnv, redactor, logChan)
		if planErr != nil {
			emit(fmt.Sprintf("[ERROR] Terraform plan failed: %v", planErr))
			onComplete("FAILED", accumulatedLogs)
			return
		}

		emit("\n[RUNNER] Plan completed — no changes were made.")
		onComplete("SUCCESS", accumulatedLogs)
		return
	}

	// ==========================================
	// ACTION: DEPLOY (DEFAULT)
	// ==========================================
	emitSliceStatus(allNodeIDs, "pending")
	emitSliceStatus(targetNodeIDs, "completed")

	if err := ws.clearRunFiles(); err != nil {
		failSetup(err)
		return
	}

	// The applied Terraform configuration is replaced only by a run that is
	// going to apply a new one. Otherwise it stays, so that destroy can still
	// find resources after the Terraform nodes have left the canvas.
	runTerraform := false
	if hasTfNodes {
		for _, file := range files {
			if name, ok := terraformFileName(file.Path); ok && name == "main.tf" {
				runTerraform = true
			}
		}
	}
	// keepNewConfig is set once the new configuration is good enough to apply.
	// A run that ends before that puts the previous files back, so a broken
	// deploy cannot leave destroy without a usable configuration.
	keepNewConfig := false
	previousState := ws.appliedState()
	if runTerraform {
		previous, err := ws.readTerraformConfig("terraform")
		if err != nil {
			failSetup(err)
			return
		}
		cleanups = append(cleanups, func() {
			if keepNewConfig {
				return
			}
			if err := ws.restoreTerraformConfig("terraform", previous); err != nil {
				emit(fmt.Sprintf("[WARNING] Failed to restore the previous Terraform configuration: %v", err))
			}
		})
		if err := ws.removeTerraformConfig("terraform"); err != nil {
			failSetup(err)
			return
		}
	}

	for _, file := range files {
		if !runTerraform && strings.HasPrefix(path.Clean(file.Path), "terraform/") {
			emit(fmt.Sprintf("[COMPILER] Ignored %s (this run does not apply Terraform; the applied configuration is kept)", file.Path))
			continue
		}
		content := file.Content

		// --- LOCAL SANDBOX OVERRIDES ---
		if file.Path == "terraform/main.tf" {
			content = ws.prepareMainTf(content, localstackHost)
		}

		if file.Path == "ansible/hosts.ini" && isLocalAgentRun {
			content = localAgentHostsINI(agentCtx, hasTfNodes)
		} else if file.Path == "ansible/hosts.ini" && isSandboxRun && isDocker {
			if !hasTfNodes {
				content = strings.ReplaceAll(`[webservers]
ubuntu_ssh_1 ansible_host=ubuntu_ssh_1 ansible_port=22 ansible_user=ubuntu
ubuntu_ssh_2 ansible_host=ubuntu_ssh_2 ansible_port=22 ansible_user=ubuntu

[all__COLON__vars]
ansible_python_interpreter=/usr/bin/python3`, "__COLON__", ":")
			} else {
				re := regexp.MustCompile(`(?:aws_instance\.[a-zA-Z0-9_-]+\.public_ip|google_compute_instance\.[a-zA-Z0-9_-]+\.public_ip|azurerm_public_ip\.pip\.ip_address|{{\s*(?:nodes\.)?[a-zA-Z0-9_-]+\.public_ip\s*}})`)
				content = re.ReplaceAllString(content, "ubuntu_ssh_1")
			}
		}

		// Inject custom SSH key path and username into hosts.ini if ANSIBLE_SSH_KEY_PATH is present.
		// Skipped entirely for a local_agent run: this block writes
		// ansible_ssh_private_key_file / ansible_ssh_common_args into
		// hosts.ini's [all:vars], and Ansible's inventory-level vars take
		// precedence over the --private-key/--ssh-common-args CLI flags
		// localAgentSSHCommonArgs already set — so leaving this block
		// unconditional silently discarded the ProxyCommand tunnel bridge
		// whenever a project had BOTH a paired agent and a separately
		// configured project SSH credential, falling back to a direct
		// (unreachable) connection to the "agent-tunnel" placeholder host.
		if file.Path == "ansible/hosts.ini" && !isLocalAgentRun {
			if !isSandboxRun {
				var customSshUser string
				for _, kv := range extraEnv {
					if strings.HasPrefix(kv, "ANSIBLE_SSH_USER=") {
						customSshUser = strings.TrimPrefix(kv, "ANSIBLE_SSH_USER=")
						break
					}
				}
				if customSshUser != "" {
					reUser := regexp.MustCompile(`ansible_user=[a-zA-Z0-9_-]+`)
					content = reUser.ReplaceAllString(content, "ansible_user="+customSshUser)
				}
			}

			if sshKeyFilePath != "" {
				// Ensure content ends with a newline before appending new variables
				if !strings.HasSuffix(content, "\n") {
					content += "\n"
				}
				// Find [all:vars] or append it
				if !strings.Contains(content, "[all:vars]") {
					content += "\n[all:vars]\n"
				}
				content += fmt.Sprintf("ansible_ssh_private_key_file=%s\n", sshKeyFilePath)
				content += "ansible_ssh_common_args='-o StrictHostKeyChecking=no'\n"
			}
		}

		if file.Path == "ansible/playbook.yml" {
			appDir := filepath.Join(runDir, "app")
			content = strings.ReplaceAll(content, "__APP_SRC_DIR__", appDir)
		}

		if err := runFiles.writeFile(file.Path, []byte(content), 0644); err != nil {
			emit(fmt.Sprintf("[ERROR] Failed to write file %s: %v", file.Path, err))
			onComplete("FAILED", accumulatedLogs)
			return
		}
		emit(fmt.Sprintf("[COMPILER] Created %s", file.Path))
	}

	repoConfig := extractRepositoryConfig(canvasJSON)
	if repoConfig.Present && repoConfig.URL != "" {
		emit("\n=========================================")
		emit("[PHASE 00] Fetching Application Source Code")
		emit("=========================================\n")

		emitSliceStatus(sourceNodeIDs, "running")

		branch := repoConfig.Branch
		if branch == "" {
			branch = "main"
		}
		appDir := filepath.Join(runDir, "app")
		_ = runFiles.removeAll("app")

		cloneArgs := []string{"clone", "--branch", branch, "--depth", "1", repoConfig.URL, appDir}
		if err := spawnCommand("git", cloneArgs, runDir, nil, redactor, logChan); err != nil {
			emit(fmt.Sprintf("[ERROR] Failed to clone repository %s (branch %s): %v", repoConfig.URL, branch, err))
			emitSliceStatus(sourceNodeIDs, "failed")
			onComplete("FAILED", accumulatedLogs)
			return
		}
		emitSliceStatus(sourceNodeIDs, "completed")
	} else if repoConfig.Present {
		emit("\n[PHASE 00] Skipped (Code Repository node present but no repository URL configured)")
		emitSliceStatus(sourceNodeIDs, "completed")
	} else {
		emit("\n[PHASE 00] Skipped (No Code Repository node present on canvas)")
	}

	appDir := filepath.Join(runDir, "app")
	if !fileExists(appDir) {
		_ = runFiles.writeFile(filepath.Join("app", "placeholder.txt"), []byte("placeholder"), 0644)
	}

	// Phase 1: Terraform (Provisioning)
	if runTerraform {
		emit("\n=========================================")
		emit("[PHASE 01] Cloud Infrastructure Provisioning")
		emit("=========================================\n")
		if isDocker {
			mainTfRel := filepath.Join("terraform", "main.tf")
			isLocalStack := false
			if content, err := runFiles.readFile(mainTfRel); err == nil {
				if strings.Contains(string(content), "whiparc-state-bucket") {
					isLocalStack = true
				}
			}
			if !isLocalStack && !strings.Contains(strings.Join(tfEnv, " "), "AWS_SECRET_ACCESS_KEY=") {
				isLocalStack = true
			}

			if isLocalStack {
				emit("[RUNNER] Ensuring LocalStack S3 state bucket exists...")
				ensureStateBucket()

				emit("[RUNNER] Pre-registering dummy AMI in LocalStack...")
				account := ""
				if ws.target == targetSandbox {
					account = ws.localStackAccount()
				}
				if amiID, err := registerLocalStackAMI(localstackHost, targetAWSRegion(canvasJSON), account); err != nil {
					emit(fmt.Sprintf("[RUNNER] Warning: AMI pre-registration failed: %v", err))
				} else {
					emit(fmt.Sprintf("[RUNNER] Registered LocalStack AMI: %s — patching main.tf", amiID))
					if content, err := runFiles.readFile(mainTfRel); err == nil {
						re := regexp.MustCompile(`ami\s*=\s*"[^"]*"`)
						patched := re.ReplaceAllString(string(content), fmt.Sprintf(`ami = "%s"`, amiID))
						_ = runFiles.writeFile(mainTfRel, []byte(patched), 0644)
					}
				}
			}
		}

		// Clean up previous backend state pointer to avoid "Unsetting previously set backend s3" init errors when switching targets
		_ = runFiles.remove(backendPointerRel)

		// -force-copy answers "yes" to Terraform's backend state-migration
		// prompt, which -input=false would otherwise turn into a failure. Only
		// sandbox runs get it: a sandbox project can go from local state to the
		// S3 backend, and both describe the same LocalStack resources. A live
		// target never changes backend, so a prompt there should stop the run.
		if err := runTerraformInit(ws, tfDir, ws.target == targetSandbox, tfEnv, redactor, logChan); err != nil {
			emit(fmt.Sprintf("[ERROR] Terraform init failed: %v", err))
			emitSliceStatus(tfNodeIDs, "failed")
			onComplete("FAILED", accumulatedLogs)
			return
		}

		location := stateInLocal
		if ws.usesManagedBucket(ws.terraformDir()) {
			location = stateInS3
		}
		// If init moved the state to another backend, the new configuration is
		// the only one that matches it, whatever happens next.
		if previousState != "" && previousState != location {
			keepNewConfig = true
			if err := ws.markApplied(location); err != nil {
				failSetup(err)
				return
			}
		}
		if err := spawnCommand("terraform", []string{"validate"}, tfDir, tfEnv, redactor, logChan); err != nil {
			emit(fmt.Sprintf("[ERROR] Terraform configuration is invalid: %v", err))
			emitSliceStatus(tfNodeIDs, "failed")
			onComplete("FAILED", accumulatedLogs)
			return
		}
		keepNewConfig = true
		if err := ws.markApplied(location); err != nil {
			failSetup(err)
			return
		}

		var tfWg sync.WaitGroup
		tfWg.Add(1)
		tfWrapped := make(chan string, 200)
		go func() {
			defer tfWg.Done()
			for msg := range tfWrapped {
				logChan <- msg
				for _, id := range tfNodeIDs {
					if strings.Contains(msg, id+": Creating") || strings.Contains(msg, id+": Modifying") || strings.Contains(msg, id+": Still creating") {
						emitNodeStatus(id, "running")
					} else if strings.Contains(msg, id+": Creation complete") || strings.Contains(msg, id+": Modifications complete") {
						emitNodeStatus(id, "completed")
					}
				}
			}
		}()
		applyErr := spawnCommand("terraform", []string{"apply", "-auto-approve"}, tfDir, tfEnv, redactor, tfWrapped)
		close(tfWrapped)
		tfWg.Wait()
		if applyErr != nil {
			emit(fmt.Sprintf("[ERROR] Terraform apply failed: %v", applyErr))
			emitSliceStatus(tfNodeIDs, "failed")
			onComplete("FAILED", accumulatedLogs)
			return
		}

		// Resolve public IP in hosts.ini from Terraform outputs
		hostsRel := filepath.Join("ansible", "hosts.ini")
		if fileExists(filepath.Join(runDir, hostsRel)) {
			hostsBytes, err := runFiles.readFile(hostsRel)
			if err == nil {
				hostsContent := string(hostsBytes)
				
				// Resolve AWS Public IP
				cmdAws := childCommand(tfEnv, "terraform", "output", "-raw", "web_server_public_ip")
				cmdAws.Dir = tfDir
				if out, err := cmdAws.Output(); err == nil {
					publicIP := strings.TrimSpace(string(out))
					if publicIP != "" && !strings.Contains(publicIP, "No outputs") {
						re := regexp.MustCompile(`aws_instance\.[a-zA-Z0-9_-]+\.public_ip`)
						hostsContent = re.ReplaceAllString(hostsContent, publicIP)
						_ = runFiles.writeFile(hostsRel, []byte(hostsContent), 0644)
						emit(fmt.Sprintf("[RUNNER] Resolved AWS public IP: %s", publicIP))
					}
				}

				// Resolve GCP Public IP
				cmdGcp := childCommand(tfEnv, "terraform", "output", "-raw", "gcp_instance_public_ip")
				cmdGcp.Dir = tfDir
				if out, err := cmdGcp.Output(); err == nil {
					publicIP := strings.TrimSpace(string(out))
					if publicIP != "" && !strings.Contains(publicIP, "No outputs") {
						re := regexp.MustCompile(`google_compute_instance\.[a-zA-Z0-9_-]+\.public_ip`)
						hostsContent = re.ReplaceAllString(hostsContent, publicIP)
						_ = runFiles.writeFile(hostsRel, []byte(hostsContent), 0644)
						emit(fmt.Sprintf("[RUNNER] Resolved GCP public IP: %s", publicIP))
					}
				}
			}
		}

		// Invoke dynamic parameter passing hydrator bridge
		if err := HydrateDynamicParameters(runDir, "terraform", tfEnv); err != nil {
			emit(fmt.Sprintf("[WARNING] Hydration of dynamic parameters failed: %v", err))
		} else {
			emit("[RUNNER] Hydrated all dynamic variable parameter expressions successfully")
		}

		emitSliceStatus(tfNodeIDs, "completed")
	} else if hasTfNodes {
		emit("\n[PHASE 01] Skipped (this run did not include terraform/main.tf)")
		emitSliceStatus(tfNodeIDs, "completed")
	} else {
		emit("\n[PHASE 01] Skipped (No Terraform provisioning nodes present on canvas)")
		emitSliceStatus(tfNodeIDs, "completed")
	}

	// Phase 2: Ansible (Configuration)
	ansibleDir := filepath.Join(runDir, "ansible")
	emit(fmt.Sprintf("[RUNNER_DEBUG] ansibleDir=%s, playbook exists=%t", ansibleDir, fileExists(filepath.Join(ansibleDir, "playbook.yml"))))
	if hasAnsibleNodes && fileExists(filepath.Join(ansibleDir, "playbook.yml")) {
		emit("\n=========================================")
		emit("[PHASE 02] Server Configuration (Ansible)")
		emit("=========================================\n")

		var activeKeyPath string
		if isLocalAgentRun {
			// Per-installation key uploaded once during pairing (see
			// obsidian_memory/08.4) — decrypted by the caller and handed in via
			// agentCtx, never persisted server-side outside the vault.
			if p, err := secrets.write("agent-key", []byte(agentCtx.PrivateKeyPEM)); err == nil {
				activeKeyPath = p
			}
		} else if sshKeyFilePath != "" {
			activeKeyPath = sshKeyFilePath
		} else if isSandboxRun {
			// Sandbox fallback — only for a LocalStack sandbox run. A real
			// AWS/GCP/Azure deploy must never silently reuse this shared,
			// every-install key; see the matching gate on the Terraform-side
			// public key injection in apps/api/main.go's
			// extractSecretsAndEnvironment. Falling through with
			// activeKeyPath == "" here surfaces the "Private SSH key not
			// found" error below instead, which is the correct outcome for a
			// live deploy with no credential configured.
			keySourcePath := "/app/sandbox/id_rsa"
			if !fileExists(keySourcePath) {
				keySourcePath = "../../sandbox/id_rsa"
			}
			if fileExists(keySourcePath) {
				keyData, _ := os.ReadFile(keySourcePath)
				if p, err := secrets.write("sandbox-key", keyData); err == nil {
					activeKeyPath = p
				}
			}
		}

		if activeKeyPath == "" {
			if isSandboxRun {
				emit("[ERROR] Private SSH key not found. Ensure keys are configured.")
			} else {
				emit("[ERROR] This live deploy has no SSH credential configured. Add one under Project Credentials before deploying to a real cloud target — the shared sandbox key cannot be used for real infrastructure.")
			}
			emitSliceStatus(ansibleNodeIDs, "failed")
			onComplete("FAILED", accumulatedLogs)
			return
		}

		// For a local_agent run, this global default is deliberately left
		// without a ProxyCommand: every host in a local_agent hosts.ini is
		// generated by localAgentHostsINI above with its own per-host
		// ansible_ssh_common_args (a distinct ProxyCommand per host, needed
		// once a run can address more than one sandbox SSH container), and
		// Ansible's inventory-level vars take precedence over this CLI flag
		// regardless.
		sshCommonArgs := "-o StrictHostKeyChecking=no"
		ansibleArgs := []string{
			"-i", "hosts.ini",
			"playbook.yml",
			"--private-key=" + activeKeyPath,
			"--ssh-common-args=" + sshCommonArgs,
		}
		if verboseMode {
			ansibleArgs = append(ansibleArgs, "-vvv")
		}

		var runCredential string
		if isLocalAgentRun {
			var err error
			if agentCtx.MintRunCredential == nil {
				err = errors.New("no run credential source configured")
			} else {
				runCredential, err = agentCtx.MintRunCredential(runID)
			}
			if err != nil {
				emit(fmt.Sprintf("[ERROR] Could not create a Gateway credential for this run: %v", err))
				emitSliceStatus(ansibleNodeIDs, "failed")
				onComplete("FAILED", accumulatedLogs)
				return
			}
			redactor.secrets = append(redactor.secrets, runCredential)
		}

		ansibleIdx := 0
		var ansibleWg sync.WaitGroup
		ansibleWg.Add(1)
		ansibleWrapped := make(chan string, 200)
		go func() {
			defer ansibleWg.Done()
			for msg := range ansibleWrapped {
				logChan <- msg
				if strings.Contains(msg, "TASK [") {
					if ansibleIdx > 0 && ansibleIdx-1 < len(ansibleNodeIDs) {
						emitNodeStatus(ansibleNodeIDs[ansibleIdx-1], "completed")
					}
					if ansibleIdx < len(ansibleNodeIDs) {
						emitNodeStatus(ansibleNodeIDs[ansibleIdx], "running")
					}
					ansibleIdx++
				}
			}
		}()
		ansibleEnv := mergeEnvironments(nil, extraEnv)
		if isLocalAgentRun {
			// The ProxyCommand from localAgentHostsINI (`whiparc sandbox
			// proxy`) runs underneath ansible-playbook and authenticates to
			// the Gateway's /runner/dial with this credential. It names one
			// project, one agent and one run and expires; the client's
			// playbook can read it, but it opens nothing else. The
			// deployment-wide Gateway secret is never passed to a child.
			ansibleEnv = append(ansibleEnv, dialcred.EnvVar+"="+runCredential)
		}
		ansibleErr := spawnCommand("ansible-playbook", ansibleArgs, ansibleDir, ansibleEnv, redactor, ansibleWrapped)
		close(ansibleWrapped)
		ansibleWg.Wait()
		if ansibleErr != nil {
			emit(fmt.Sprintf("[ERROR] Ansible playbook execution failed: %v", ansibleErr))
			emitSliceStatus(ansibleNodeIDs, "failed")
			onComplete("FAILED", accumulatedLogs)
			return
		}
		emitSliceStatus(ansibleNodeIDs, "completed")
	} else {
		emit("\n[PHASE 02] Skipped (No Ansible configuration nodes present on canvas)")
		emitSliceStatus(ansibleNodeIDs, "completed")
	}

	// Phase 3: Kubernetes (Container Deployment)
	k8sDir := filepath.Join(runDir, "k8s")
	if hasK8sNodes && fileExists(filepath.Join(k8sDir, "deployment.yaml")) {
		emit("\n=========================================")
		emit("[PHASE 03] Kubernetes Deployment (kubectl)")
		emit("=========================================\n")

		emitSliceStatus(k8sNodeIDs, "running")

		kubectlArgs := []string{"apply", "-f", "deployment.yaml"}
		if verboseMode {
			kubectlArgs = append(kubectlArgs, "--v=6")
		}

		// kubectl has no per-run cluster credential; it targets whatever
		// cluster the operator configured for the API.
		kubectlEnv := mergeEnvironments(hostEnv("KUBECONFIG", "KUBERNETES_SERVICE_HOST", "KUBERNETES_SERVICE_PORT"), extraEnv)

		if err := spawnCommand("kubectl", kubectlArgs, k8sDir, kubectlEnv, redactor, logChan); err != nil {
			emit(fmt.Sprintf("[ERROR] kubectl apply failed: %v", err))
			emitSliceStatus(k8sNodeIDs, "failed")
			onComplete("FAILED", accumulatedLogs)
			return
		}
		emitSliceStatus(k8sNodeIDs, "completed")
	} else {
		emit("\n[PHASE 03] Skipped (No Kubernetes deployment nodes present on canvas)")
		emitSliceStatus(k8sNodeIDs, "completed")
	}

	if autoDestroy && runTerraform {
		if onStatusChange != nil {
			onStatusChange("CLEANUP")
		}
		emit("\n=========================================")
		emit("[PHASE CLEANUP] Ephemeral Auto-Destruction")
		emit("=========================================\n")
		if err := spawnCommand("terraform", []string{"destroy", "-auto-approve"}, tfDir, tfEnv, redactor, logChan); err != nil {
			emit(fmt.Sprintf("[WARNING] Auto-cleanup failed, so resources may remain. Run Destroy to retry: %v", err))
		} else if err := ws.markDestroyed(); err != nil {
			emit(fmt.Sprintf("[WARNING] Failed to record the teardown: %v", err))
		}
	}

	emit("\n[RUNNER] Pipeline execution completed successfully!")
	onComplete("SUCCESS", accumulatedLogs)
}

func fileExists(path string) bool {
	_, err := os.Stat(path)
	return err == nil
}
