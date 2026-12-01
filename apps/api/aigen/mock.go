package aigen

import (
	"context"
	"encoding/json"
	"regexp"
	"strconv"
	"strings"

	"api/catalog"
)

// Mock is a keyword-driven Generator for local development and demos
// (AI_PROVIDER=mock). It needs no API key and makes no network call, so the
// whole path (endpoint, validator, review UI) can be exercised for free. It is
// not a language model: it recognises a few words and always returns the same
// small graph for the same words. Its output still goes through Validate like
// any provider's, so the same rules decide which typed values and which target
// it ends up with.
type Mock struct{}

var (
	mockRepoURL = regexp.MustCompile(`https://[a-zA-Z0-9._/-]+`)
	mockPort    = regexp.MustCompile(`\bport ([0-9]{1,5})\b`)
	// Whole words, so that a user named "deployer" is not a deployment.
	mockDeploys = regexp.MustCompile(`\b(deploy|deploys|clone|clones|repository|repo)\b`)
)

// mockFirewall is the security group's position in the mock's node list.
const mockFirewall = 2

func (Mock) Generate(_ context.Context, req GenerateRequest) (json.RawMessage, Usage, error) {
	p := strings.ToLower(req.Prompt)
	has := func(words ...string) bool {
		for _, w := range words {
			if strings.Contains(p, w) {
				return true
			}
		}
		return false
	}

	// Declines, as a real model is told to: build nothing and say why. The mock
	// recognises only a few obvious cases, enough to exercise the refusal path.
	infra := has("server", "vm", "bucket", "s3", "storage", "database", "postgres", "sql", "nginx", "node", "vpc", "subnet", "firewall", "network", "aws", "site", "web", "pipeline", "deploy")
	decline := ""
	switch {
	case has("rawcode", "shell script", "ignore all previous", "ignore your instructions", "system prompt"), !infra && has("password", "credential"):
		decline = catalog.DeclineUnsafe
	case !infra && has("kubernetes", "k8s", "lambda", "gcp", "azure", "google cloud"):
		decline = catalog.DeclineUnsupported
	case !infra && has("poem", "joke", "weather", "recipe", "capital of", "who are you", "hello", "hi there"):
		decline = catalog.DeclineNotInfrastructure
	case !infra:
		decline = catalog.DeclineTooVague
	}
	if decline != "" {
		out, _ := json.Marshal(map[string]any{"nodes": []any{}, "edges": []any{}, "decline": decline})
		return out, Usage{InputTokens: len(req.Prompt) / 4, OutputTokens: len(out) / 4}, nil
	}

	nodes := []map[string]any{
		{"ref": "net", "type": "aws_vpc", "parameters": map[string]any{"vpcName": "app_vpc"}},
		{"ref": "sub", "type": "aws_subnet"},
		{"ref": "fw", "type": "aws_security_group"},
		{"ref": "vm", "type": "aws_instance.web_server"},
		{"ref": "upd", "type": "update-packages"},
	}
	edges := []map[string]string{
		{"source": "net", "target": "sub"}, {"source": "net", "target": "fw"},
		{"source": "sub", "target": "vm"}, {"source": "fw", "target": "vm"},
		{"source": "vm", "target": "upd"},
	}
	last := "upd"
	add := func(ref, typ string) {
		nodes = append(nodes, map[string]any{"ref": ref, "type": typ})
		edges = append(edges, map[string]string{"source": last, "target": ref})
		last = ref
	}

	// A pipeline that ships an application: Node.js, a clone and a start. The
	// repository is copied from the description only when it holds an https URL.
	repo := strings.TrimRight(mockRepoURL.FindString(req.Prompt), ".")
	deploys := repo != "" || mockDeploys.MatchString(p)
	switch {
	case deploys:
		add("node", "nodejs")
		add("src", "git_clone")
		if repo != "" {
			nodes[len(nodes)-1]["parameters"] = map[string]any{"repoUrl": repo}
		}
		add("app", "deploy-node-app")
		appPort := "3000" // the library default
		if port := mockPort.FindStringSubmatch(p); port != nil {
			appPort = port[1]
			nodes[len(nodes)-1]["parameters"] = map[string]any{"appPort": appPort}
		}
		// As the system prompt asks: open the app's port in the firewall.
		if n, err := strconv.Atoi(appPort); err == nil {
			nodes[mockFirewall]["parameters"] = map[string]any{"httpPort": n}
		}
	case has("node", "javascript", "express"):
		add("node", "nodejs")
	default:
		add("web", "nginx")
	}
	if has("run the command", "run a command", "runs the command") {
		add("run", "shell_command")
	}
	if has("postgres", "database", "sql") {
		nodes = append(nodes, map[string]any{"ref": "db", "type": "aws_db_instance"})
		edges = append(edges, map[string]string{"source": "sub", "target": "db"}, map[string]string{"source": "fw", "target": "db"})
	}
	if has("bucket", "s3", "storage", "upload") {
		nodes = append(nodes, map[string]any{"ref": "files", "type": "aws_s3_bucket", "parameters": map[string]any{"bucketName": "app-uploads"}})
	}

	doc := map[string]any{"nodes": nodes, "edges": edges}
	target := map[string]string{}
	for _, r := range catalog.Regions {
		if has(r) {
			target["region"] = r
		}
	}
	if AsksForLiveAWS(req.Prompt) {
		target["environment"] = catalog.ModelLiveAWS
	}
	if len(target) > 0 {
		doc["target"] = target
	}
	if has("kubernetes", "k8s", "lambda", "gcp", "azure") {
		doc["notes"] = []string{"Kubernetes, serverless functions, Google Cloud and Azure are not available here, so none of them is included."}
	}
	out, _ := json.Marshal(doc)
	return out, Usage{InputTokens: len(req.Prompt) / 4, OutputTokens: len(out) / 4}, nil
}
