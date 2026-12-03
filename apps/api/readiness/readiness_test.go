package readiness

import (
	"encoding/json"
	"os"
	"strings"
	"testing"

	"api/catalog"
)

// testdata/cases.json is shared with the browser implementation
// (apps/web/app/lib/__tests__/readiness.test.ts), so the two cannot disagree on
// which fields block a deploy.
func TestSharedCases(t *testing.T) {
	raw, err := os.ReadFile("testdata/cases.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases []struct {
		Name   string          `json:"name"`
		Nodes  json.RawMessage `json:"nodes"`
		Edges  json.RawMessage `json:"edges"`
		Issues []struct {
			NodeID string `json:"nodeId"`
			Field  string `json:"field"`
		} `json:"issues"`
	}
	if err := json.Unmarshal(raw, &cases); err != nil {
		t.Fatal(err)
	}
	if len(cases) < 20 {
		t.Fatalf("only %d shared cases; the file looks truncated", len(cases))
	}
	for _, c := range cases {
		t.Run(c.Name, func(t *testing.T) {
			canvas, _ := json.Marshal(map[string]json.RawMessage{"nodes": c.Nodes, "edges": c.Edges})
			var got, want []string
			for _, i := range Check(string(canvas)) {
				got = append(got, i.NodeID+" "+i.Field)
				if i.Label == "" || i.Message == "" {
					t.Errorf("an issue needs a label and a message: %+v", i)
				}
			}
			for _, i := range c.Issues {
				want = append(want, i.NodeID+" "+i.Field)
			}
			if strings.Join(got, "\n") != strings.Join(want, "\n") {
				t.Errorf("got  %v\nwant %v", got, want)
			}
		})
	}
}

// Every Blank catalog param is one an AI node starts without, so each must block
// a deploy until it is filled in. This fails if a new Blank param has no rule.
func TestEveryBlankCatalogParamBlocksADeploy(t *testing.T) {
	count := 0
	for _, n := range catalog.All() {
		for _, p := range n.Params {
			if !p.Blank {
				continue
			}
			count++
			canvas, _ := json.Marshal(map[string]any{"nodes": []any{map[string]any{
				"id": n.ID + "_1", "data": map[string]any{"parameters": catalog.AIDefaults(n.ID)},
			}}})
			found := false
			for _, i := range Check(string(canvas)) {
				found = found || i.Field == p.Key
			}
			if !found {
				t.Errorf("%s.%s starts blank on an AI node but does not block a deploy", n.ID, p.Key)
			}
		}
	}
	if count == 0 {
		t.Fatal("no Blank params; this test proves nothing")
	}
}

func TestUnreadableCanvasHasNoIssues(t *testing.T) {
	for _, s := range []string{"", "null", "not json", `{"nodes":"x"}`} {
		if got := Check(s); len(got) != 0 {
			t.Errorf("Check(%q) = %v", s, got)
		}
	}
}

func TestMessageNamesEachNode(t *testing.T) {
	msg := Message(Check(`{"nodes":[{"id":"git_clone_1","data":{"label":"Git Clone"}},{"id":"shell_command_2","data":{}}]}`))
	for _, want := range []string{"not ready to deploy", "\n- Git Clone: set the Git repository URL", "\n- shell_command_2: enter the command"} {
		if !strings.Contains(msg, want) {
			t.Errorf("message lacks %q:\n%s", want, msg)
		}
	}
}
