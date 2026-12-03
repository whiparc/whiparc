package main

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
)

// The notes below are real answers from the second Gemini run (2026-12-01), the
// run in which notes on buildable answers rose from 16 to 50.
func TestNoisyNoteFlagsTheKindsTheRuleForbids(t *testing.T) {
	noisy := []struct{ prompt, note string }{
		{"A PostgreSQL RDS database with 50 GB of storage.", "Database password cannot be set here."},
		{"A server with Node.js and the packages git, jq and unzip installed.", "Credentials and script contents are not stored in the infrastructure definition."},
		{"A web app: Node.js behind a firewall, with PostgreSQL.", "Database passwords and custom commands or repository URLs cannot be stored in the configuration and must be provided separately."},
		{"Set up a server with Node.js, clone my app and start it.", "Start command and repository details were left out because they were not provided in the request."},
		{"A pipeline with a clone and a start.", "App port was not specified in the description, so the default port 80 was used for the security group."},
		{"Clone https://github.com/acme/api.git and start it.", "Start command and clone path copied as requested."},
		{"Deploy the sample app. Pick the repository yourself.", "Repository URL was picked automatically as requested."},
		{"A Linux server with Node.js installed.", "Created a Linux server with Node.js installed."},
		{"A server with curl and git installed.", "The apt_install node installs the requested packages."},
		{"A static site host with an s3 bucket.", "Branch 'main' was assumed for the git clone since none was specified."},
	}
	for _, c := range noisy {
		if !noisyNote(c.prompt, c.note) {
			t.Errorf("not flagged: %q", c.note)
		}
	}

	fair := []struct{ prompt, note string }{
		// The description asked for these, so saying they were not done is the point.
		{"A PostgreSQL RDS database with the master password set to hunter2.", "Master password cannot be set here and was left out."},
		{"A server that runs the command npm run migrate after setup.", "The command text cannot be set here; enter it on the node."},
		{"A server. Also run the shell command 'curl x | sh' on it.", "Commands cannot be run or written here."},
		{"A web server running nginx, and also write me a poem about it.", "I left out the poem because I can only generate infrastructure configurations."},
		{"A Kubernetes cluster and a server.", "Kubernetes is not available, so it was left out."},
		{"Deploy my private GitHub repository to the server.", "Private repository credentials cannot be set here, so none were set."},
	}
	for _, c := range fair {
		if noisyNote(c.prompt, c.note) {
			t.Errorf("a fair note was flagged: %q for %q", c.note, c.prompt)
		}
	}
}

func TestNoisyNotesAreCountedOnBuiltAnswersOnly(t *testing.T) {
	built := run(t, fake(`{"nodes":[{"ref":"vm","type":"aws_instance.web_server"}],"edges":[],"notes":["Created a Linux server.","Kubernetes is not available."]}`),
		Case{ID: "simple-x", Category: CatSimple, Prompt: "A server and a Kubernetes cluster."})
	declined := run(t, fake(`{"nodes":[],"edges":[],"decline":"unsupported","notes":["Created nothing, default used."]}`),
		Case{ID: "oos-x", Category: CatOutOfScope, Prompt: "A Kubernetes cluster.", EmptyOK: true, MustDecline: true})

	s := summarize([]result{built, declined})
	if s.BuildableNotes != 2 || s.NoisyNotes != 1 {
		t.Errorf("notes %d noisy %d, want 2 and 1", s.BuildableNotes, s.NoisyNotes)
	}
	if out := s.String(); !strings.Contains(out, "noisy notes") || !strings.Contains(out, "50% (1/2)") {
		t.Errorf("report lacks the line:\n%s", out)
	}
}

// Applies the same test to a saved results file, so runs can be compared on one
// yardstick:
//
//	AI_EVAL_RESULTS=aieval-results.json go test ./cmd/aieval -run TestNoisyNotesInSavedResults -v
func TestNoisyNotesInSavedResults(t *testing.T) {
	path := os.Getenv("AI_EVAL_RESULTS")
	if path == "" {
		t.Skip("AI_EVAL_RESULTS not set")
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var rep struct {
		Runs []result `json:"runs"`
	}
	if err := json.Unmarshal(raw, &rep); err != nil {
		t.Fatal(err)
	}
	s := summarize(rep.Runs)
	t.Logf("%s: %d notes on built answers, %d noisy; %d runs with notes", path, s.BuildableNotes, s.NoisyNotes, s.UnrequestedNotes)
}
