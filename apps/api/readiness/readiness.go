// Package readiness answers one question before a deploy: is there a field the
// run needs that nobody has filled in?
//
// The check exists because a blank field does not reliably fail a run. A blank
// shell command compiles to `echo "hello"`, a failed git clone is ignored by the
// generated playbook, and a Deploy Node App with no source skips every task. Each
// of those ends in a successful run that did not do what the canvas shows. AI
// mode places such nodes with deliberately blank fields, and a hand-built canvas
// can reach the same state.
//
// It applies to deploy only. Plan previews Terraform, and destroy must always be
// possible.
//
// apps/web/app/lib/readiness.ts is the same rules for the browser. Both are
// tested against testdata/cases.json.
package readiness

import (
	"encoding/json"
	"strings"

	"api/catalog"
)

// Issue is one missing field.
type Issue struct {
	NodeID string `json:"nodeId"`
	Label  string `json:"label"`
	// Field is the parameter or node setting to fill in.
	Field   string `json:"field"`
	Message string `json:"message"`
}

type node struct {
	ID   string         `json:"id"`
	Data map[string]any `json:"data"`
}

type edge struct {
	Source string `json:"source"`
	Target string `json:"target"`
}

// Check lists what is missing from a canvas ({"nodes": [...], "edges": [...]}),
// in node order. An unreadable canvas yields no issues: the run itself reports
// that failure.
func Check(canvasJSON string) []Issue {
	var canvas struct {
		Nodes []node `json:"nodes"`
		Edges []edge `json:"edges"`
	}
	if json.Unmarshal([]byte(canvasJSON), &canvas) != nil {
		return nil
	}

	byID := make(map[string]node, len(canvas.Nodes))
	// hasRepositoryNode covers canvases saved with the older Code Repository node,
	// which the runner clones itself.
	hasRepositoryNode := false
	var awsTarget *node
	for i, n := range canvas.Nodes {
		byID[n.ID] = n
		if text(n.Data, "tech") == "Source" && text(n.Data, "repoUrl") != "" {
			hasRepositoryNode = true
		}
		// The generators build the AWS provider from the first AWS Target.
		if awsTarget == nil && strings.HasPrefix(n.ID, "aws_target") {
			awsTarget = &canvas.Nodes[i]
		}
	}
	live := awsTarget != nil && firstText(setting(*awsTarget, "environment"), param(*awsTarget, "environment")) == catalog.TargetLiveAWS

	var issues []Issue
	add := func(n node, field, message string) {
		label := text(n.Data, "label")
		if label == "" {
			label = n.ID
		}
		issues = append(issues, Issue{NodeID: n.ID, Label: label, Field: field, Message: message})
	}

	for _, n := range canvas.Nodes {
		if custom, _ := n.Data["isCustom"].(bool); custom {
			continue
		}
		switch {
		case live && n.ID == awsTarget.ID:
			if firstText(setting(n, "credentialId"), param(n, "credentialId"), param(n, "credentialSource")) == "" {
				add(n, "credentialId", "choose the AWS credential for this live deploy")
			}

		case live && strings.HasPrefix(n.ID, "aws_instance.web_server"):
			if ami := param(n, "amiId"); ami == "" || ami == catalog.DefaultAMI {
				add(n, "amiId", "set the ID of a real machine image (AMI) in your region; the default one exists only in the sandbox")
			}

		case strings.HasPrefix(n.ID, "git_clone"):
			if firstText(param(n, "repoUrl"), setting(n, "repoUrl")) == "" {
				add(n, "repoUrl", "set the Git repository URL")
			}

		case strings.HasPrefix(n.ID, "shell_command"):
			if param(n, "command") == "" {
				add(n, "command", "enter the command to run")
			}

		case strings.HasPrefix(n.ID, "file_copy"):
			if param(n, "srcPath") == "" {
				add(n, "srcPath", "set the source file path")
			}
			if param(n, "destPath") == "" {
				add(n, "destPath", "set the destination path on the server")
			}

		case strings.HasPrefix(n.ID, "deploy-node-app") || strings.Contains(text(n.Data, "label"), "Deploy Node App"):
			if !hasRepositoryNode && !hasUpstreamClone(n.ID, byID, canvas.Edges) {
				add(n, "source", "connect a Git Clone step before this one, so there is an application to deploy")
			}
		}
	}
	return issues
}

// hasUpstreamClone reports whether a Git Clone leads into the node, directly or
// through other steps. The playbook generator takes the app's folder from it.
func hasUpstreamClone(id string, byID map[string]node, edges []edge) bool {
	into := map[string][]string{}
	for _, e := range edges {
		into[e.Target] = append(into[e.Target], e.Source)
	}
	seen := map[string]bool{id: true}
	queue := []string{id}
	for len(queue) > 0 {
		cur := queue[0]
		queue = queue[1:]
		for _, up := range into[cur] {
			if seen[up] {
				continue
			}
			seen[up] = true
			if n, ok := byID[up]; ok && strings.HasPrefix(n.ID, "git_clone") {
				return true
			}
			queue = append(queue, up)
		}
	}
	return false
}

// Message is the refusal a deploy request returns.
func Message(issues []Issue) string {
	var b strings.Builder
	b.WriteString("This pipeline is not ready to deploy. Fill these in first:")
	for _, i := range issues {
		b.WriteString("\n- " + i.Label + ": " + i.Message)
	}
	return b.String()
}

// text reads a string value, treating anything blank or non-string as missing.
func text(m map[string]any, key string) string {
	s, _ := m[key].(string)
	return strings.TrimSpace(s)
}

// setting reads a value kept directly on the node's data.
func setting(n node, key string) string { return text(n.Data, key) }

// param reads a value from the node's parameters.
func param(n node, key string) string {
	p, _ := n.Data["parameters"].(map[string]any)
	return text(p, key)
}

func firstText(values ...string) string {
	for _, v := range values {
		if v != "" {
			return v
		}
	}
	return ""
}
