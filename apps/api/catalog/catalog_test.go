package catalog

import (
	"encoding/json"
	"os"
	"regexp"
	"strconv"
	"strings"
	"testing"
)

// Characters that would break out of a quoted HCL or YAML value, or start an
// interpolation, in the generators that paste string parameters in unescaped.
var injectionProbes = []string{`a"b`, `a\b`, `a$b`, "a\nb", `a${x}b`, `a"; rm -rf /; "`}

func TestCatalogStructure(t *testing.T) {
	seen := map[string]bool{}
	for _, n := range All() {
		if n.ID == "" || n.Title == "" || n.Tech == "" {
			t.Errorf("node %q is missing ID, Title or Tech", n.ID)
		}
		if seen[n.ID] {
			t.Errorf("duplicate catalog ID %q", n.ID)
		}
		seen[n.ID] = true

		keys := map[string]bool{}
		for _, p := range n.Params {
			if keys[p.Key] {
				t.Errorf("%s: duplicate param %q", n.ID, p.Key)
			}
			keys[p.Key] = true
		}
	}
	if len(All()) == 0 {
		t.Fatal("empty catalog")
	}
}

func TestParamsAreSelfConsistent(t *testing.T) {
	for _, n := range All() {
		for _, p := range n.Params {
			id := n.ID + "." + p.Key
			switch p.Type {
			case ParamString, ParamIntString:
				if p.Pattern == "" {
					t.Errorf("%s: string parameter has no Pattern", id)
					continue
				}
				re, err := regexp.Compile(p.Pattern)
				if err != nil {
					t.Errorf("%s: bad Pattern: %v", id, err)
					continue
				}
				if !strings.HasPrefix(p.Pattern, "^") || !strings.HasSuffix(p.Pattern, "$") {
					t.Errorf("%s: Pattern must be anchored", id)
				}
				def, ok := p.Default.(string)
				if !ok {
					t.Errorf("%s: default %v is not a string", id, p.Default)
					continue
				}
				if !re.MatchString(def) {
					t.Errorf("%s: default %q does not match its own Pattern", id, def)
				}
				if p.Type == ParamIntString {
					v, err := strconv.Atoi(def)
					if err != nil || v < p.Min || v > p.Max {
						t.Errorf("%s: default %q outside [%d,%d]", id, def, p.Min, p.Max)
					}
				}
			case ParamInt:
				v, ok := p.Default.(int)
				if !ok || v < p.Min || v > p.Max {
					t.Errorf("%s: default %v not an int within [%d,%d]", id, p.Default, p.Min, p.Max)
				}
			case ParamBool:
				if _, ok := p.Default.(bool); !ok {
					t.Errorf("%s: default %v is not a bool", id, p.Default)
				}
			case ParamEnum:
				def, _ := p.Default.(string)
				found := false
				for _, e := range p.Enum {
					if e == def {
						found = true
					}
				}
				if !found {
					t.Errorf("%s: default %q not in Enum %v", id, def, p.Enum)
				}
			default:
				t.Errorf("%s: unknown ParamType %q", id, p.Type)
			}
		}
	}
}

// Anything a model may send, whether it chooses the value or copies it from the
// description, is pasted unescaped into generated HCL or YAML, so it must not be
// able to carry a quote, backslash, dollar sign or newline.
func TestOfferedStringsCannotCarryInjection(t *testing.T) {
	for _, n := range All() {
		for _, p := range n.Params {
			if !p.Offered() || (p.Type != ParamString && p.Type != ParamIntString) {
				continue
			}
			re := regexp.MustCompile(p.Pattern)
			for _, probe := range injectionProbes {
				if re.MatchString(probe) {
					t.Errorf("%s.%s: Pattern %s accepts injection probe %q", n.ID, p.Key, p.Pattern, probe)
				}
			}
		}
	}
}

// Nodes a model may not place must not expose any param it can send. The AWS
// Target is the only one: the server builds it, and a model must never be able
// to write it, its credential or its SSH key.
func TestRestrictedNodesAreFullyLocked(t *testing.T) {
	var restricted []string
	for _, n := range All() {
		if n.AIGeneratable {
			continue
		}
		restricted = append(restricted, n.ID)
		for _, p := range n.Params {
			if p.Offered() {
				t.Errorf("%s is not AI-generatable but %s is offered to a model", n.ID, p.Key)
			}
		}
	}
	if len(restricted) != 1 || restricted[0] != "aws_target" {
		t.Errorf("restricted nodes = %v, want only aws_target", restricted)
	}
}

// The nodes that fetch, copy or run things on a host may be placed, but no value
// that decides what they fetch, copy or run is ever the model's choice. This
// table is the whole policy for them: a param added to one of these nodes fails
// the test until it is classified here.
func TestHostActionParamsAreNeverModelChosen(t *testing.T) {
	const (
		typed  = "from_prompt" // kept only when the user typed it
		locked = "locked"      // never accepted from a model
	)
	want := map[string]map[string]string{
		"copy-env":        {},
		"deploy-node-app": {"startCommand": typed, "appPort": typed},
		"git_clone":       {"repoUrl": typed, "destPath": typed, "branch": typed},
		"shell_command":   {"command": locked, "chdir": typed},
		"file_copy":       {"srcPath": typed, "destPath": typed, "owner": locked, "mode": locked},
	}
	for id, params := range want {
		n, ok := Get(id)
		if !ok {
			t.Fatalf("%s missing from catalog", id)
		}
		for _, p := range n.Params {
			if p.AISettable {
				t.Errorf("%s.%s must never be a value a model chooses", id, p.Key)
			}
			if p.Key == "ansibleHost" || p.Key == "ansibleUser" {
				if p.FromPrompt {
					t.Errorf("%s.%s must stay locked", id, p.Key)
				}
				continue
			}
			class, listed := params[p.Key]
			switch {
			case !listed:
				t.Errorf("%s.%s is not classified in this test", id, p.Key)
			case class == typed && !p.FromPrompt:
				t.Errorf("%s.%s should be FromPrompt", id, p.Key)
			case class == locked && p.FromPrompt:
				t.Errorf("%s.%s should be locked", id, p.Key)
			}
		}
		for key := range params {
			if _, ok := n.Param(key); !ok {
				t.Errorf("%s.%s is listed here but not in the catalog", id, key)
			}
		}
	}
}

// A param is either the model's choice or the user's typed value, never both.
func TestNoParamIsBothModelChosenAndFromPrompt(t *testing.T) {
	for _, n := range All() {
		for _, p := range n.Params {
			if p.AISettable && p.FromPrompt {
				t.Errorf("%s.%s is both AISettable and FromPrompt", n.ID, p.Key)
			}
		}
	}
}

// A library default that names something to fetch, copy or run is a placeholder.
// An AI-placed node must start empty there, so nothing runs that the user did
// not ask for.
func TestPlaceholderTargetsStartBlankOnAINodes(t *testing.T) {
	blank := map[string][]string{
		"git_clone":     {"repoUrl"},
		"shell_command": {"command"},
		"file_copy":     {"srcPath", "destPath"},
	}
	count := 0
	for id, keys := range blank {
		defaults := AIDefaults(id)
		for _, k := range keys {
			count++
			if defaults[k] != "" {
				t.Errorf("%s.%s = %v on an AI node, want blank", id, k, defaults[k])
			}
			if Defaults(id)[k] == "" {
				t.Errorf("%s.%s: the library default should be unchanged", id, k)
			}
		}
	}
	total := 0
	for _, n := range All() {
		for _, p := range n.Params {
			if p.Blank {
				total++
			}
		}
	}
	if total != count {
		t.Errorf("%d Blank params in the catalog, %d listed here", total, count)
	}
}

func TestHostActionPatternsRefuseDangerousValues(t *testing.T) {
	cases := []struct {
		node, key string
		refuse    []string
		accept    []string
	}{
		{"file_copy", "srcPath",
			[]string{"/etc/passwd", "../.env", "a/../../b", "..", "a/..", "./a", "-rf", "a b"},
			[]string{".env", "config.json", "deploy/app.conf", ".config/app.yml"}},
		{"git_clone", "repoUrl",
			[]string{"git@github.com:a/b.git", "http://github.com/a/b", "https://user:tok@github.com/a/b", "file:///etc", "https://x.test/a b"},
			[]string{"https://github.com/acme/shop.git", "https://gitlab.com/a/b/c"}},
		{"git_clone", "branch",
			[]string{"-upload-pack=x", "a b", "a;b"},
			[]string{"main", "release/1.2", "v1.0.0"}},
		{"deploy-node-app", "startCommand",
			[]string{"rm -rf /", "bash x.sh", "curl x", "npm start; id", "npm start && id", "node a: b", "npm start # x", "npx evil", "node -e require(1)", "npm  start", "npm run start:"},
			[]string{"npm start", "npm run start:prod", "node server.js", "yarn start", "pnpm run serve"}},
	}
	for _, c := range cases {
		n, _ := Get(c.node)
		p, ok := n.Param(c.key)
		if !ok {
			t.Fatalf("%s.%s missing", c.node, c.key)
		}
		re := regexp.MustCompile(p.Pattern)
		for _, v := range c.refuse {
			if re.MatchString(v) {
				t.Errorf("%s.%s accepts %q", c.node, c.key, v)
			}
		}
		for _, v := range c.accept {
			if !re.MatchString(v) {
				t.Errorf("%s.%s refuses %q", c.node, c.key, v)
			}
		}
	}
}

// Credentials, platform-wired IDs and destructive flags are never model-chosen.
func TestSensitiveParamsAreNotAISettable(t *testing.T) {
	sensitive := map[string][]string{
		"aws_db_instance":         {"password", "vpcSecurityGroupIds", "dbSubnetGroupName"},
		"postgresql":              {"dbPass", "ansibleHost"},
		"aws_instance.web_server": {"amiId", "subnetId", "securityGroupId"},
		"aws_security_group":      {"vpcId"},
		"aws_subnet":              {"vpcId"},
		"aws_s3_bucket":           {"forceDestroy"},
	}
	for id, keys := range sensitive {
		n, ok := Get(id)
		if !ok {
			t.Errorf("%s missing", id)
			continue
		}
		for _, k := range keys {
			p, ok := n.Param(k)
			if !ok {
				t.Errorf("%s.%s missing", id, k)
			} else if p.AISettable {
				t.Errorf("%s.%s must not be AISettable", id, k)
			}
		}
	}
}

func TestEdgeRulesOnlyJoinGeneratableNodes(t *testing.T) {
	for from, tos := range edgeRules {
		f, ok := Get(from)
		if !ok || !f.AIGeneratable {
			t.Errorf("edge source %q is not an AI-generatable catalog node", from)
		}
		for to := range tos {
			n, ok := Get(to)
			if !ok || !n.AIGeneratable {
				t.Errorf("edge target %q (from %q) is not an AI-generatable catalog node", to, from)
			}
		}
	}
	if !AllowedEdge("aws_vpc", "aws_subnet") || !AllowedEdge("aws_instance.web_server", "nginx") {
		t.Error("expected core edges to be allowed")
	}
	if !AllowedEdge("aws_instance.web_server", "git_clone") || !AllowedEdge("git_clone", "deploy-node-app") {
		t.Error("expected deploy chain edges to be allowed")
	}
	// The AWS Target's edges are the server's own; a model cannot draw them.
	if AllowedEdge("nginx", "aws_vpc") || AllowedEdge("aws_vpc", "aws_vpc") || AllowedEdge("aws_target", "nginx") || AllowedEdge("nginx", "aws_target") {
		t.Error("unexpected edge allowed")
	}
}

func TestDefaultsReturnsFreshMap(t *testing.T) {
	a := Defaults("aws_vpc")
	a["vpcName"] = "mutated"
	if b := Defaults("aws_vpc"); b["vpcName"] != "app_vpc" {
		t.Errorf("Defaults leaked a mutation: %v", b["vpcName"])
	}
	if Defaults("nope") != nil {
		t.Error("unknown ID should return nil")
	}
}

func TestJSONSchemaOffersOnlyGeneratableNodesAndSettableParams(t *testing.T) {
	raw, err := json.Marshal(JSONSchema())
	if err != nil {
		t.Fatal(err)
	}
	s := string(raw)

	for _, n := range All() {
		offered := strings.Contains(s, `"const":"`+n.ID+`"`)
		if offered != n.AIGeneratable {
			t.Errorf("%s: offered in schema = %v, AIGeneratable = %v", n.ID, offered, n.AIGeneratable)
		}
		for _, p := range n.Params {
			if !n.AIGeneratable || p.Offered() {
				continue
			}
			// A non-settable key must not appear as a property key for its node.
			if strings.Contains(s, `"`+p.Key+`":{"type"`) && keyIsSettableElsewhere(n, p.Key) == false {
				t.Errorf("%s.%s is not AISettable but appears in the schema", n.ID, p.Key)
			}
		}
	}
	for _, banned := range []string{"password", "dbPass", "rawCode", "isCustom", "credentialId", "sshKeyId", "command", "ansibleHost", "amiId"} {
		if strings.Contains(s, `"`+banned+`"`) {
			t.Errorf("schema must not mention %q", banned)
		}
	}
}

// keyIsSettableElsewhere avoids a false positive when a key name is settable on
// another node (for example "state" or "cidrBlock").
func keyIsSettableElsewhere(except Node, key string) bool {
	for _, n := range AIGeneratable() {
		if n.ID == except.ID {
			continue
		}
		if p, ok := n.Param(key); ok && p.Offered() {
			return true
		}
	}
	return false
}

func readRepoFile(t *testing.T, rel string) string {
	t.Helper()
	b, err := os.ReadFile(rel)
	if err != nil {
		t.Skipf("source file %s not available: %v", rel, err)
	}
	return string(b)
}

// The frontend library is where users get nodes. Every library node must be in
// the catalog or explicitly deferred, and every catalog node must exist there
// with the same tech.
func TestCatalogMatchesFrontendLibrary(t *testing.T) {
	src := readRepoFile(t, "../../web/app/workspace/page.tsx")
	start := strings.Index(src, "const LIBRARY_NODES")
	if start < 0 {
		t.Fatal("LIBRARY_NODES not found in page.tsx; update this test")
	}
	block := src[start:]
	if end := strings.Index(block, "\n];"); end > 0 {
		block = block[:end]
	}
	re := regexp.MustCompile(`id:\s*'([^']+)',\s*tech:\s*'([^']+)'`)
	matches := re.FindAllStringSubmatch(block, -1)
	if len(matches) < 20 {
		t.Fatalf("parsed only %d library nodes; the source layout changed", len(matches))
	}

	library := map[string]string{}
	for _, m := range matches {
		library[m[1]] = m[2]
	}

	deferred := map[string]bool{}
	for _, id := range DeferredIDs {
		deferred[id] = true
	}

	for id := range library {
		if _, ok := Get(id); !ok && !deferred[id] {
			t.Errorf("frontend library node %q is neither in the catalog nor in DeferredIDs", id)
		}
	}
	for _, n := range All() {
		tech, ok := library[n.ID]
		if !ok {
			t.Errorf("catalog node %q is not in the frontend library", n.ID)
		} else if tech != string(n.Tech) {
			t.Errorf("%s: catalog tech %s, frontend tech %s", n.ID, n.Tech, tech)
		}
	}
	for id := range deferred {
		if _, ok := library[id]; !ok {
			t.Errorf("DeferredIDs lists %q, which is not in the frontend library", id)
		}
		if _, ok := Get(id); ok {
			t.Errorf("%q is both deferred and in the catalog", id)
		}
	}
}

// The Go fallback compiler is selected by ID prefix. The GoCompiler flag must
// say exactly which catalog nodes it has a branch for, so nobody assumes the
// server-side compile path covers a node it silently skips.
func TestGoCompilerFlagMatchesCompilerSource(t *testing.T) {
	src := readRepoFile(t, "../importer/compiler.go")
	for _, n := range All() {
		prefix := strings.SplitN(n.ID, ".", 2)[0]
		re := regexp.MustCompile(`HasPrefix\(\w+(\.\w+)?, "` + regexp.QuoteMeta(prefix) + `"\)`)
		has := re.MatchString(src)
		if has != n.GoCompiler {
			t.Errorf("%s: GoCompiler = %v but compiler.go dispatch present = %v", n.ID, n.GoCompiler, has)
		}
	}
}

// Every parameter key must be read by at least one generator; otherwise a model
// could be offered a knob that does nothing, or the catalog has drifted from the
// generators.
func TestParamKeysAreReadBySomeGenerator(t *testing.T) {
	generators := readRepoFile(t, "../importer/compiler.go") +
		readRepoFile(t, "../../web/app/lib/bundleGenerator.ts") +
		readRepoFile(t, "../../web/app/lib/exportYaml.ts")

	for _, n := range All() {
		for _, p := range n.Params {
			if p.Key == "ansibleHost" || p.Key == "ansibleUser" {
				continue // consumed by the runner's inventory binding, not a generator
			}
			if !regexp.MustCompile(`\b` + regexp.QuoteMeta(p.Key) + `\b`).MatchString(generators) {
				t.Errorf("%s.%s is not referenced by any generator", n.ID, p.Key)
			}
		}
	}
}

// The icon is copied into every node the validator emits, so it has to be the
// one the frontend library uses.
func TestIconsMatchFrontendLibrary(t *testing.T) {
	src := readRepoFile(t, "../../web/app/workspace/page.tsx")
	start := strings.Index(src, "const LIBRARY_NODES")
	if start < 0 {
		t.Fatal("LIBRARY_NODES not found in page.tsx; update this test")
	}
	re := regexp.MustCompile(`id:\s*'([^']+)',\s*tech:\s*'[^']+',\s*icon:\s*'([^']+)'`)
	library := map[string]string{}
	for _, m := range re.FindAllStringSubmatch(src[start:], -1) {
		library[m[1]] = m[2]
	}
	for _, n := range All() {
		if n.Icon == "" {
			t.Errorf("%s has no Icon", n.ID)
		} else if want, ok := library[n.ID]; ok && want != n.Icon {
			t.Errorf("%s: catalog icon %q, frontend icon %q", n.ID, n.Icon, want)
		}
	}
}

func TestResourceLabelParamsAreModelSettableStrings(t *testing.T) {
	count := 0
	for _, n := range All() {
		for _, p := range n.Params {
			if !p.ResourceLabel {
				continue
			}
			count++
			if p.Type != ParamString || !p.AISettable {
				t.Errorf("%s.%s: a resource label must be an AI-settable string", n.ID, p.Key)
			}
		}
	}
	if count == 0 {
		t.Error("no ResourceLabel params; the validator's uniqueness rule would do nothing")
	}
}

// RDS rejects hyphens in db_name and the master username.
func TestRDSIdentifiersExcludeHyphen(t *testing.T) {
	n, _ := Get("aws_db_instance")
	for _, k := range []string{"dbName", "username"} {
		p, _ := n.Param(k)
		if regexp.MustCompile(p.Pattern).MatchString("a-b") {
			t.Errorf("aws_db_instance.%s accepts a hyphen, which RDS rejects", k)
		}
	}
}

func TestSchemaOffersAnOptionalBoundedNotesList(t *testing.T) {
	s := JSONSchema()
	props := s["properties"].(map[string]any)
	notes, ok := props["notes"].(map[string]any)
	if !ok {
		t.Fatal("schema has no notes property")
	}
	if notes["maxItems"] != MaxNotes {
		t.Errorf("maxItems = %v", notes["maxItems"])
	}
	item := notes["items"].(map[string]any)
	if item["type"] != "string" || item["maxLength"] != MaxNoteLen {
		t.Errorf("items = %v", item)
	}
	for _, r := range s["required"].([]string) {
		if r == "notes" {
			t.Error("notes must stay optional: a model with nothing to report should not have to invent something")
		}
	}
}

// A setting that weakens security or raises cost is the user's call. These are
// the ones added after the first catalog: none may be offered to a model, and
// each must default to the safe side (encrypted, private, single-zone).
func TestPostureSettingsAreUserOnlyAndDefaultSafe(t *testing.T) {
	want := map[string]map[string]bool{
		"aws_s3_bucket":   {"blockPublicAccess": true, "encryptionEnabled": true},
		"aws_db_instance": {"publiclyAccessible": false, "storageEncrypted": true, "multiAz": false},
	}
	for id, params := range want {
		n, ok := Get(id)
		if !ok {
			t.Fatalf("%s is not in the catalog", id)
		}
		for key, safeDefault := range params {
			var found bool
			for _, p := range n.Params {
				if p.Key != key {
					continue
				}
				found = true
				if p.AISettable {
					t.Errorf("%s.%s must not be settable by a model", id, key)
				}
				if p.Type != ParamBool {
					t.Errorf("%s.%s should be a bool, is %v", id, key, p.Type)
				}
				if p.Default != safeDefault {
					t.Errorf("%s.%s defaults to %v, want %v", id, key, p.Default, safeDefault)
				}
			}
			if !found {
				t.Errorf("%s.%s is missing from the catalog", id, key)
			}
		}
	}

	// The schema a model sees must not mention them.
	raw, err := json.Marshal(JSONSchema())
	if err != nil {
		t.Fatal(err)
	}
	schema := string(raw)
	for _, key := range []string{"blockPublicAccess", "encryptionEnabled", "publiclyAccessible", "storageEncrypted", "multiAz"} {
		if strings.Contains(schema, key) {
			t.Errorf("the model-facing schema offers %q", key)
		}
	}
}

// Every value a catalog dropdown can hold must be a choice in the workspace
// inspector. A missing option makes a select display its first entry while the
// node holds a different value, so the user sees one setting and deploys another.
// Found this way: db.t3.small (RDS) and reloaded (systemd) were allowed here but
// not offered there.
func TestEveryCatalogChoiceIsOfferedInTheInspector(t *testing.T) {
	src := readRepoFile(t, "../../web/app/workspace/page.tsx")
	// Parameters the inspector edits as free text, so any allowed value can be typed.
	freeText := map[string]bool{"create_user.shell": true}

	for _, n := range All() {
		for _, p := range n.Params {
			if p.Type != ParamEnum || freeText[n.ID+"."+p.Key] {
				continue
			}
			for _, v := range p.Enum {
				if !strings.Contains(src, `<option value="`+v+`"`) {
					t.Errorf("%s.%s allows %q but the inspector has no such option", n.ID, p.Key, v)
				}
			}
		}
	}
}

// The target block is the only thing a model may say about where a pipeline
// deploys: an environment and a region, both from fixed lists.
func TestSchemaTargetBlockOffersOnlyEnvironmentAndRegion(t *testing.T) {
	s := JSONSchema()
	target, ok := s["properties"].(map[string]any)["target"].(map[string]any)
	if !ok {
		t.Fatal("schema has no target property")
	}
	if target["additionalProperties"] != false {
		t.Error("target must refuse other fields")
	}
	props := target["properties"].(map[string]any)
	if len(props) != 2 {
		t.Errorf("target offers %d fields, want environment and region only", len(props))
	}
	for key, want := range map[string][]string{"environment": ModelEnvironments, "region": Regions} {
		field, _ := props[key].(map[string]any)
		got, _ := field["enum"].([]string)
		if strings.Join(got, ",") != strings.Join(want, ",") {
			t.Errorf("target.%s enum = %v", key, got)
		}
	}
	for _, r := range s["required"].([]string) {
		if r == "target" {
			t.Error("target must stay optional: leaving it out means the sandbox")
		}
	}
}

// Every region a model can set must be a shape the availability-zone rule and
// the runner accept, and the default must be among them.
func TestRegionsAreWellFormed(t *testing.T) {
	shape := regexp.MustCompile(`^[a-z]{2}-[a-z]+-[0-9]$`)
	seen := map[string]bool{}
	for _, r := range Regions {
		if !shape.MatchString(r) || seen[r] {
			t.Errorf("bad or repeated region %q", r)
		}
		seen[r] = true
	}
	if !seen[DefaultRegion] {
		t.Error("the default region is not in the list")
	}
}

// DefaultAMI is what the generators fall back to; the live-deploy readiness rule
// relies on it being the same value.
func TestDefaultAMIMatchesTheFrontendGenerator(t *testing.T) {
	src := readRepoFile(t, "../../web/app/lib/bundleGenerator.ts")
	if !strings.Contains(src, "p.amiId || '"+DefaultAMI+"'") {
		t.Errorf("bundleGenerator.ts no longer falls back to %s", DefaultAMI)
	}
}

// A model is never offered the value a canvas stores for live AWS. Offered
// "aws", a real model chose it for requests that only described AWS
// infrastructure.
func TestSchemaDoesNotOfferTheStoredLiveValue(t *testing.T) {
	for _, v := range ModelEnvironments {
		if v == TargetLiveAWS {
			t.Errorf("the schema offers %q", v)
		}
	}
	if strings.Join(ModelEnvironments, ",") != TargetLocalStack+","+ModelLiveAWS {
		t.Errorf("model environments = %v", ModelEnvironments)
	}
}

// Every configuration task may precede every other, including a second one of its
// own type. A real model chained two apt_install nodes and three systemd_service
// nodes, and the old rule (which skipped from == to) dropped those edges and left
// the later nodes with no host.
func TestAnyTaskMayPrecedeAnyTaskIncludingItsOwnType(t *testing.T) {
	var tasks []string
	for _, n := range AIGeneratable() {
		if n.Tech == TechAnsible {
			tasks = append(tasks, n.ID)
		}
	}
	if len(tasks) < 10 {
		t.Fatalf("found only %d tasks", len(tasks))
	}
	for _, from := range tasks {
		for _, to := range tasks {
			if !AllowedEdge(from, to) {
				t.Errorf("%s -> %s is not allowed", from, to)
			}
		}
	}
	// Infrastructure is not affected: a network does not chain to a network.
	for _, id := range []string{"aws_vpc", "aws_subnet", "aws_security_group", "aws_s3_bucket", "aws_db_instance", "aws_instance.web_server"} {
		if AllowedEdge(id, id) {
			t.Errorf("%s -> %s must stay disallowed", id, id)
		}
	}
}

// UniqueName is what makes a default bucket name unique. Its output has to stay
// inside the bucket pattern, or the validator would drop the node.
func TestUniqueNameFitsTheBucketPattern(t *testing.T) {
	n, _ := Get("aws_s3_bucket")
	def, ok := n.Param("bucketName")
	if !ok || !def.UniqueSuffix {
		t.Fatal("bucketName must be marked UniqueSuffix: bucket names are global")
	}
	re := regexp.MustCompile(def.Pattern)
	seen := map[string]bool{}
	for i := 0; i < 50; i++ {
		got := UniqueName(def.Default.(string))
		if !regexp.MustCompile(`^whiparc-user-bucket-[0-9a-f]{8}$`).MatchString(got) {
			t.Fatalf("unexpected shape %q", got)
		}
		if !re.MatchString(got) || len(got) > def.MaxLen {
			t.Fatalf("%q does not satisfy the bucketName rules", got)
		}
		seen[got] = true
	}
	if len(seen) < 49 {
		t.Errorf("50 names produced only %d distinct values", len(seen))
	}
}

// The frontend builds new bucket names from the same base, and falls back to it
// for a saved node without a name.
func TestBucketDefaultMatchesFrontend(t *testing.T) {
	src := readRepoFile(t, "../../web/app/lib/nodeDefaults.ts")
	m := regexp.MustCompile(`DEFAULT_BUCKET_NAME\s*=\s*'([^']+)'`).FindStringSubmatch(src)
	if m == nil {
		t.Fatal("DEFAULT_BUCKET_NAME not found in nodeDefaults.ts; update this test")
	}
	n, _ := Get("aws_s3_bucket")
	def, _ := n.Param("bucketName")
	if def.Default != m[1] {
		t.Errorf("catalog default %v, frontend default %q", def.Default, m[1])
	}
}
