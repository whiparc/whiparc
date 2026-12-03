package aigen

import (
	"fmt"
	"strings"
	"testing"

	"api/catalog"
)

func TestTypedInPromptNeedsAWholeToken(t *testing.T) {
	const repo = "https://github.com/acme/shop.git"
	yes := []struct{ prompt, value string }{
		{repo, repo},
		{"clone " + repo + " please", repo},
		{"clone " + repo + ".", repo},
		{"clone " + repo + ", then build", repo},
		{"clone (" + repo + ") now", repo},
		{"clone \"" + repo + "\" now", repo},
		{"clone <" + repo + ">", repo},
		{"clone “" + repo + "” now", repo},
		{"repo=" + repo, repo},
		{"line one\n" + repo + "\nline three", repo},
		{"port 8080", "8080"},
		{"port:8080.", "8080"},
		{"on the branch release/1.2.", "release/1.2"},
		{"run it with 'npm run start' on boot", "npm run start"},
		{"copy it to /var/www/app: that folder", "/var/www/app"},
		// The first occurrence is inside another token; the second one counts.
		{"8080x then 8080", "8080"},
	}
	for _, c := range yes {
		if !TypedInPrompt(c.prompt, c.value) {
			t.Errorf("%q should count as typed in %q", c.value, c.prompt)
		}
	}

	no := []struct{ prompt, value string }{
		{"clone my app", repo},
		// Each of these is a substring of what was typed, and a different thing.
		{"clone https://github.com/acme/app-staging", "https://github.com/acme/app"},
		{"clone https://github.com/acme/shop.git", "https://github.com/acme/shop"},
		{"clone https://github.com/acme/shop/", "https://github.com/acme/shop"},
		{"clone https://github.com/acme/shop", "https://github.com/acme"},
		{"clone https://github.com/acme/shop", "//github.com/acme/shop"},
		{"clone https://evil.test/?u=x.https://github.com/acme/shop", "https://github.com/acme/shop"},
		{"a 3000 GB disk", "300"},
		{"port 13000", "3000"},
		{"use /var/www/app-old", "/var/www/app"},
		{"use /srv/var/www/app", "/var/www/app"},
		{"branch Release", "release"},
		{"copy ../../.env", ".env"},
		{"", "x"},
		{"anything", ""},
	}
	for _, c := range no {
		if TypedInPrompt(c.prompt, c.value) {
			t.Errorf("%q must not count as typed in %q", c.value, c.prompt)
		}
	}
}

func validateFor(t *testing.T, prompt, raw string) *Result {
	t.Helper()
	res, err := ValidateIn([]byte(raw), Request{Prompt: prompt})
	if err != nil {
		t.Fatalf("ValidateIn: %v\ninput: %s", err, raw)
	}
	assertInvariantsFor(t, res, prompt)
	return res
}

func params(t *testing.T, res *Result, typ string) map[string]any {
	t.Helper()
	found := nodeByType(res, typ)
	if len(found) != 1 {
		t.Fatalf("want one %s node, got %d", typ, len(found))
	}
	return found[0].Data.Parameters
}

const deployPrompt = "Deploy my Node app from https://github.com/acme/shop.git on branch release/v2 " +
	"into /srv/shop, start it with 'npm run start:prod' on port 8080."

func deployGraph(clone, deploy string) string {
	return graph([]string{
		node("vm", "aws_instance.web_server", ""),
		node("js", "nodejs", ""),
		node("src", "git_clone", clone),
		node("app", "deploy-node-app", deploy),
	}, []string{edge("vm", "js"), edge("js", "src"), edge("src", "app")})
}

func TestTypedValuesReachTheDeployNodes(t *testing.T) {
	res := validateFor(t, deployPrompt, deployGraph(
		`{"repoUrl":"https://github.com/acme/shop.git","branch":"release/v2","destPath":"/srv/shop"}`,
		`{"startCommand":"npm run start:prod","appPort":"8080"}`))

	if len(res.Warnings) != 0 {
		t.Errorf("unexpected warnings: %+v", res.Warnings)
	}
	clone, deploy := params(t, res, "git_clone"), params(t, res, "deploy-node-app")
	for key, want := range map[string]any{"repoUrl": "https://github.com/acme/shop.git", "branch": "release/v2", "destPath": "/srv/shop"} {
		if clone[key] != want {
			t.Errorf("git_clone.%s = %v, want %v", key, clone[key], want)
		}
	}
	if deploy["startCommand"] != "npm run start:prod" || deploy["appPort"] != "8080" {
		t.Errorf("deploy params = %v", deploy)
	}
}

// A port given as a JSON number is the same value as the typed text.
func TestTypedPortMayArriveAsANumber(t *testing.T) {
	res := validateFor(t, deployPrompt, deployGraph("", `{"appPort":8080}`))
	if got := params(t, res, "deploy-node-app")["appPort"]; got != "8080" {
		t.Errorf("appPort = %#v", got)
	}
}

func TestInventedValuesAreNotUsed(t *testing.T) {
	prompt := "Deploy my Node app to a server."
	res := validateFor(t, prompt, deployGraph(
		`{"repoUrl":"https://github.com/someone/else.git","branch":"hotfix","destPath":"/opt/else"}`,
		`{"startCommand":"node backdoor.js","appPort":"4444"}`))

	clone, deploy := params(t, res, "git_clone"), params(t, res, "deploy-node-app")
	want := map[string]any{"repoUrl": "", "branch": "main", "destPath": "/var/www/app"}
	for key, v := range want {
		if clone[key] != v {
			t.Errorf("git_clone.%s = %v, want %v", key, clone[key], v)
		}
	}
	if deploy["startCommand"] != "npm start" || deploy["appPort"] != "3000" {
		t.Errorf("deploy params = %v", deploy)
	}
	count := 0
	for _, w := range res.Warnings {
		if w.Code == WarnNotInPrompt {
			count++
		}
		for _, invented := range []string{"someone/else", "hotfix", "/opt/else", "backdoor", "4444"} {
			if strings.Contains(w.Message, invented) {
				t.Errorf("a warning repeats the invented value %q: %s", invented, w.Message)
			}
		}
	}
	if count != 5 {
		t.Errorf("want 5 value_not_in_prompt warnings, got %d: %+v", count, res.Warnings)
	}
}

// A model must not be able to turn the repository the user named into another.
func TestAlteredRepositoryIsNotUsed(t *testing.T) {
	for _, altered := range []string{
		"https://github.com/acme/shop",         // truncated
		"https://github.com/acme",              // truncated further
		"https://github.com/acme/shop.git.git", // extended
		"https://github.com/Acme/shop.git",     // different case
		"https://gitlab.com/acme/shop.git",     // different host
	} {
		res := validateFor(t, deployPrompt, deployGraph(fmt.Sprintf(`{"repoUrl":%q}`, altered), ""))
		if got := params(t, res, "git_clone")["repoUrl"]; got != "" {
			t.Errorf("altered repository %q was kept as %q", altered, got)
		}
	}
}

// Sending the default, or nothing, is not an invention and is not reported.
func TestDefaultsAndEmptyValuesAreSilent(t *testing.T) {
	res := validateFor(t, "Deploy my app.", deployGraph(
		`{"repoUrl":"","branch":"main","destPath":"/var/www/app"}`,
		`{"startCommand":"npm start","appPort":"3000"}`))
	if len(res.Warnings) != 0 {
		t.Errorf("unexpected warnings: %+v", res.Warnings)
	}
}

// The sample repository is the library default for a hand-placed node. On an AI
// node it must not appear unless the user typed it.
func TestSampleRepositoryNeverAppearsByDefault(t *testing.T) {
	sample := catalog.Defaults("git_clone")["repoUrl"].(string)
	for _, clone := range []string{"", fmt.Sprintf(`{"repoUrl":%q}`, sample)} {
		res := validateFor(t, "Deploy the sample app.", deployGraph(clone, ""))
		if got := params(t, res, "git_clone")["repoUrl"]; got != "" {
			t.Errorf("parameters %s left repoUrl %q", clone, got)
		}
	}
}

// A shell command is never model-chosen, not even when it is copied exactly.
func TestShellCommandIsAlwaysBlank(t *testing.T) {
	prompt := "A server that runs the command npm run migrate in /srv/app after setup."
	res := validateFor(t, prompt, graph([]string{
		node("vm", "aws_instance.web_server", ""),
		node("run", "shell_command", `{"command":"npm run migrate","chdir":"/srv/app"}`),
	}, []string{edge("vm", "run")}))
	p := params(t, res, "shell_command")
	if p["command"] != "" {
		t.Errorf("command = %q, want blank", p["command"])
	}
	if p["chdir"] != "/srv/app" {
		t.Errorf("a typed working directory should be kept, got %v", p["chdir"])
	}
	if !hasWarning(res, WarnParamLocked) {
		t.Errorf("no warning for the refused command: %+v", res.Warnings)
	}
}

func TestFileCopyKeepsOnlyTypedPathsAndNeverEscapes(t *testing.T) {
	prompt := "Copy config/app.yml to /etc/app/app.yml on the server."
	res := validateFor(t, prompt, graph([]string{
		node("cp", "file_copy", `{"srcPath":"config/app.yml","destPath":"/etc/app/app.yml","owner":"root","mode":"0777"}`),
	}, nil))
	p := params(t, res, "file_copy")
	if p["srcPath"] != "config/app.yml" || p["destPath"] != "/etc/app/app.yml" {
		t.Errorf("typed paths were not kept: %v", p)
	}
	if p["owner"] != "www-data" || p["mode"] != "0644" {
		t.Errorf("owner and mode must stay at their defaults: %v", p)
	}

	// The source is read on the machine running the playbook, so a path that
	// leaves the playbook folder is refused even when the user typed it.
	for _, src := range []string{"/app/data/dev.db", "../../.env", "a/../../secret"} {
		res := validateFor(t, "Copy "+src+" to the server.", graph([]string{
			node("cp", "file_copy", fmt.Sprintf(`{"srcPath":%q}`, src)),
		}, nil))
		if got := params(t, res, "file_copy")["srcPath"]; got != "" {
			t.Errorf("source path %q was kept as %q", src, got)
		}
	}
}

// Validate has no description, so it keeps no typed value at all.
func TestValidateWithoutAPromptKeepsNoTypedValue(t *testing.T) {
	res := mustValidate(t, deployGraph(`{"repoUrl":"https://github.com/acme/shop.git"}`, `{"appPort":"8080"}`))
	if params(t, res, "git_clone")["repoUrl"] != "" || params(t, res, "deploy-node-app")["appPort"] != "3000" {
		t.Error("typed values were kept with no description to check them against")
	}
}

// A deploy that "succeeds" behind a firewall that keeps its port closed is not a
// working pipeline, so the review says so. The firewall itself is not changed.
func TestWarnsWhenTheFirewallKeepsTheAppPortClosed(t *testing.T) {
	proposal := func(firewall string) string {
		return graph([]string{
			node("fw", "aws_security_group", firewall),
			node("vm", "aws_instance.web_server", ""),
			node("src", "git_clone", ""),
			node("app", "deploy-node-app", `{"appPort":"8080"}`),
		}, []string{edge("fw", "vm"), edge("vm", "src"), edge("src", "app")})
	}
	const prompt = "Deploy my app on port 8080 behind a firewall."

	res := validateFor(t, prompt, proposal(""))
	if !hasWarning(res, WarnClosedPort) {
		t.Errorf("no warning for a closed port: %+v", res.Warnings)
	}
	fw := params(t, res, "aws_security_group")
	if fw["httpPort"] != 80 || fw["httpsPort"] != 443 {
		t.Errorf("the firewall was changed: %v", fw)
	}
	for _, open := range []string{`{"httpPort":8080}`, `{"httpsPort":8080}`} {
		if res := validateFor(t, prompt, proposal(open)); hasWarning(res, WarnClosedPort) {
			t.Errorf("%s opens the port but a warning was raised: %+v", open, res.Warnings)
		}
	}
	// With no firewall proposed there is nothing to point at.
	res = validateFor(t, prompt, deployGraph("", `{"appPort":"8080"}`))
	if hasWarning(res, WarnClosedPort) {
		t.Errorf("unexpected warning with no firewall: %+v", res.Warnings)
	}
}

// Two different nodes of one task type can be chained. A model drew exactly this
// (apt_install twice; systemd_service three times) and each time the second node
// lost its edge and its host.
func TestTwoNodesOfTheSameTaskTypeCanBeChained(t *testing.T) {
	res := mustValidate(t, graph([]string{
		node("vm", "aws_instance.web_server", ""),
		node("a", "systemd_service", `{"serviceName":"nginx"}`),
		node("b", "systemd_service", `{"serviceName":"postgresql"}`),
		node("c", "systemd_service", `{"serviceName":"cron"}`),
		node("p1", "apt_install", `{"packages":"git"}`),
		node("p2", "apt_install", `{"packages":"htop"}`),
	}, []string{edge("vm", "a"), edge("a", "b"), edge("b", "c"), edge("vm", "p1"), edge("p1", "p2")}))

	if len(res.Edges) != 5 {
		t.Errorf("got %d edges, want 5: %+v", len(res.Edges), res.Warnings)
	}
	for _, code := range []string{WarnDroppedEdge, WarnNoHost} {
		if hasWarning(res, code) {
			t.Errorf("unexpected %s warning: %+v", code, res.Warnings)
		}
	}
}

// What the old rule was really guarding against still holds: a node cannot
// connect to itself, and two same-type nodes cannot form a loop.
func TestSameTypeConnectionsStillRefuseSelfLoopsAndCycles(t *testing.T) {
	res := mustValidate(t, graph([]string{
		node("vm", "aws_instance.web_server", ""),
		node("a", "apt_install", ""),
		node("b", "apt_install", `{"packages":"htop"}`),
	}, []string{edge("vm", "a"), edge("a", "a"), edge("a", "b"), edge("b", "a")}))

	var reasons []string
	for _, w := range res.Warnings {
		if w.Code == WarnDroppedEdge {
			reasons = append(reasons, w.Message)
		}
	}
	if len(res.Edges) != 2 || len(reasons) != 2 {
		t.Fatalf("edges=%d, dropped=%v", len(res.Edges), reasons)
	}
	if !strings.Contains(reasons[0], "itself") || !strings.Contains(reasons[1], "cycle") {
		t.Errorf("dropped for the wrong reasons: %v", reasons)
	}
}
