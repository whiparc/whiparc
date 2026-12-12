package runner

import (
	"regexp"
	"strings"
	"testing"
)

func TestExtractRepositoryConfig(t *testing.T) {
	tests := []struct {
		name       string
		canvasJSON string
		wantCfg    RepositoryConfig
	}{
		{
			name: "source node with repo url and branch",
			canvasJSON: `{
				"nodes": [
					{"id": "code_repository_1234", "data": {"tech": "Source", "repoUrl": "https://github.com/acme/demo.git", "branch": "develop"}}
				]
			}`,
			wantCfg: RepositoryConfig{Present: true, URL: "https://github.com/acme/demo.git", Branch: "develop"},
		},
		{
			name: "source node without a url configured yet",
			canvasJSON: `{
				"nodes": [
					{"id": "code_repository_1234", "data": {"tech": "Source"}}
				]
			}`,
			wantCfg: RepositoryConfig{Present: true, URL: "", Branch: ""},
		},
		{
			name: "no source node on canvas",
			canvasJSON: `{
				"nodes": [
					{"id": "aws_instance.web_server", "data": {"tech": "Terraform"}}
				]
			}`,
			wantCfg: RepositoryConfig{Present: false},
		},
		{
			name:       "invalid json does not panic",
			canvasJSON: `not json`,
			wantCfg:    RepositoryConfig{Present: false},
		},
		{
			name:       "empty canvas",
			canvasJSON: `{"nodes": []}`,
			wantCfg:    RepositoryConfig{Present: false},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := extractRepositoryConfig(tt.canvasJSON)
			if got != tt.wantCfg {
				t.Errorf("extractRepositoryConfig() = %+v, want %+v", got, tt.wantCfg)
			}
		})
	}
}

func TestIsSandboxTreatsMissingEnvironmentAsLocalStack(t *testing.T) {
	tests := []struct {
		name       string
		canvasJSON string
		want       bool
	}{
		{
			name: "aws_target with no environment field at all (freshly dropped node) is sandbox",
			canvasJSON: `{"nodes": [
				{"id": "aws_target_1", "data": {"tech": "Target"}}
			]}`,
			want: true,
		},
		{
			name: "aws_target with explicit environment=localstack is sandbox",
			canvasJSON: `{"nodes": [
				{"id": "aws_target_1", "data": {"tech": "Target", "environment": "localstack"}}
			]}`,
			want: true,
		},
		{
			name: "aws_target with explicit environment=aws is live, not sandbox",
			canvasJSON: `{"nodes": [
				{"id": "aws_target_1", "data": {"tech": "Target", "environment": "aws"}}
			]}`,
			want: false,
		},
		{
			name:       "no cloud target node at all (ansible-only canvas) is sandbox",
			canvasJSON: `{"nodes": [{"id": "open-port_1", "data": {"tech": "Ansible"}}]}`,
			want:       true,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := isSandbox(tt.canvasJSON); got != tt.want {
				t.Errorf("isSandbox() = %v, want %v", got, tt.want)
			}
		})
	}
}

func TestSandboxHostsIPReplacement(t *testing.T) {
	re := regexp.MustCompile(`(?:aws_instance\.[a-zA-Z0-9_-]+\.public_ip|google_compute_instance\.[a-zA-Z0-9_-]+\.public_ip|azurerm_public_ip\.pip\.ip_address|{{\s*(?:nodes\.)?[a-zA-Z0-9_-]+\.public_ip\s*}})`)

	cases := []struct {
		input    string
		expected string
	}{
		{
			input:    "web_server_1 ansible_host=aws_instance.web_server.public_ip ansible_user=ubuntu",
			expected: "web_server_1 ansible_host=ubuntu_ssh_1 ansible_user=ubuntu",
		},
		{
			input:    "web_server_1 ansible_host=google_compute_instance.my_server.public_ip ansible_user=ubuntu",
			expected: "web_server_1 ansible_host=ubuntu_ssh_1 ansible_user=ubuntu",
		},
		{
			input:    "web_server_1 ansible_host=azurerm_public_ip.pip.ip_address ansible_user=azureuser",
			expected: "web_server_1 ansible_host=ubuntu_ssh_1 ansible_user=azureuser",
		},
		{
			input:    "web_server_1 ansible_host={{ nodes.aws_instance_web_server.public_ip }} ansible_user=ubuntu",
			expected: "web_server_1 ansible_host=ubuntu_ssh_1 ansible_user=ubuntu",
		},
		{
			input:    "web_server_1 ansible_host={{ aws_instance_web_server.public_ip }} ansible_user=ubuntu",
			expected: "web_server_1 ansible_host=ubuntu_ssh_1 ansible_user=ubuntu",
		},
	}

	for _, c := range cases {
		output := re.ReplaceAllString(c.input, "ubuntu_ssh_1")
		if output != c.expected {
			t.Errorf("For %q, expected %q, got %q", c.input, c.expected, output)
		}
	}
}

func TestLocalAgentHostsINISingleHostForTerraformCase(t *testing.T) {
	agentCtx := &AgentContext{AgentID: "agent-abc123", ProjectID: "proj_xyz789", GatewayURL: "https://gateway.example.com"}
	got := localAgentHostsINI(agentCtx, true)

	if !strings.Contains(got, "agent-tunnel ansible_host=agent-tunnel ansible_port=2222") {
		t.Errorf("localAgentHostsINI(hasTfNodes=true) = %q, want a single agent-tunnel host entry", got)
	}
	if strings.Contains(got, "agent-tunnel-1") || strings.Contains(got, "agent-tunnel-2") {
		t.Errorf("localAgentHostsINI(hasTfNodes=true) = %q, want no second host for the single-instance Terraform case", got)
	}
	if !strings.Contains(got, "--service=ssh:2222") {
		t.Errorf("localAgentHostsINI(hasTfNodes=true) = %q, want its ProxyCommand to target ssh:2222", got)
	}
	if strings.Contains(got, "__COLON__") {
		t.Errorf("localAgentHostsINI(hasTfNodes=true) = %q, want __COLON__ placeholder fully substituted", got)
	}
}

// TestLocalAgentHostsINITwoHostsReachBothSandboxContainers is a regression
// test for the gap recorded in obsidian_memory/08.4 (found alongside the
// zero-clone sandbox up item): a pure-Ansible local_agent run previously
// hardcoded a single host wired to --service=ssh:2222, so a node needing the
// sandbox's second SSH container (ubuntu_ssh_2, ssh:2223) could never be
// reached, even though the Agent's own allowlist (Phase 2) already permits
// it. Mirrors the docker-sandbox path's own !hasTfNodes shape, which already
// exposes both ubuntu_ssh_1 and ubuntu_ssh_2.
func TestLocalAgentHostsINITwoHostsReachBothSandboxContainers(t *testing.T) {
	agentCtx := &AgentContext{AgentID: "agent-abc123", ProjectID: "proj_xyz789", GatewayURL: "https://gateway.example.com"}
	got := localAgentHostsINI(agentCtx, false)

	if !strings.Contains(got, "agent-tunnel-1 ansible_host=agent-tunnel-1 ansible_port=2222") {
		t.Errorf("localAgentHostsINI(hasTfNodes=false) = %q, want an agent-tunnel-1 host entry", got)
	}
	if !strings.Contains(got, "agent-tunnel-2 ansible_host=agent-tunnel-2 ansible_port=2222") {
		t.Errorf("localAgentHostsINI(hasTfNodes=false) = %q, want an agent-tunnel-2 host entry", got)
	}
	if !strings.Contains(got, "--service=ssh:2222") {
		t.Errorf("localAgentHostsINI(hasTfNodes=false) = %q, want agent-tunnel-1's ProxyCommand to target ssh:2222", got)
	}
	if !strings.Contains(got, "--service=ssh:2223") {
		t.Errorf("localAgentHostsINI(hasTfNodes=false) = %q, want agent-tunnel-2's ProxyCommand to target ssh:2223 (the previously unreachable container)", got)
	}
	if strings.Contains(got, "__COLON__") {
		t.Errorf("localAgentHostsINI(hasTfNodes=false) = %q, want __COLON__ placeholder fully substituted", got)
	}
}

func TestLocalAgentHostSSHCommonArgs(t *testing.T) {
	agentCtx := &AgentContext{AgentID: "agent-abc123", ProjectID: "proj_xyz789", GatewayURL: "https://gateway.example.com"}
	got := localAgentHostSSHCommonArgs(agentCtx, "ssh:2223")

	want := `'-o StrictHostKeyChecking=no -o ProxyCommand="whiparc sandbox proxy --agent-id=agent-abc123 --service=ssh:2223 --gateway=https://gateway.example.com --project=proj_xyz789"'`
	if got != want {
		t.Errorf("localAgentHostSSHCommonArgs() = %q, want %q", got, want)
	}
}

func TestCLIHelperPathRespectsOverrideEnvVar(t *testing.T) {
	t.Setenv("WHIPARC_CLI_PATH", "")
	if got := cliHelperPath(); got != "whiparc" {
		t.Errorf("cliHelperPath() with no override = %q, want %q", got, "whiparc")
	}

	t.Setenv("WHIPARC_CLI_PATH", "/opt/whiparc/bin/whiparc")
	if got := cliHelperPath(); got != "/opt/whiparc/bin/whiparc" {
		t.Errorf("cliHelperPath() with override = %q, want %q", got, "/opt/whiparc/bin/whiparc")
	}
}

// The sandbox image has to be registered in the region the provider uses, or a
// LocalStack run for any region but us-east-1 cannot find it.
func TestTargetAWSRegion(t *testing.T) {
	cases := []struct{ name, canvas, want string }{
		{"no target", `{"nodes":[{"id":"nginx_1","data":{}}]}`, "us-east-1"},
		{"untouched target", `{"nodes":[{"id":"aws_target_1","data":{"tech":"Target"}}]}`, "us-east-1"},
		{"chosen region", `{"nodes":[{"id":"aws_target_1","data":{"region":"ap-south-1"}}]}`, "ap-south-1"},
		{"first target decides", `{"nodes":[{"id":"aws_target_1","data":{"region":"eu-west-1"}},{"id":"aws_target_2","data":{"region":"ap-south-1"}}]}`, "eu-west-1"},
		{"not a region", `{"nodes":[{"id":"aws_target_1","data":{"region":"us-east-1/s3\r\nX: y"}}]}`, "us-east-1"},
		{"unreadable", `nope`, "us-east-1"},
	}
	for _, c := range cases {
		if got := targetAWSRegion(c.canvas); got != c.want {
			t.Errorf("%s: got %q, want %q", c.name, got, c.want)
		}
	}
	args := strings.Join(registerAMIArgs("localhost", "ap-south-1", ""), " ")
	if !strings.Contains(args, "Credential=test/20260101/ap-south-1/ec2/aws4_request") {
		t.Errorf("the registration does not name the region: %s", args)
	}
}
