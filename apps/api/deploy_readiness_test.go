package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func deployCall(body string) *httptest.ResponseRecorder {
	mux := http.NewServeMux()
	mux.Handle("POST /api/projects/{id}/deploy", RequireProjectRole("EDITOR")(http.HandlerFunc(handleDeploy)))
	r := asUser(httptest.NewRequest(http.MethodPost, "/api/projects/proj_ai/deploy", strings.NewReader(body)), "u_owner")
	w := httptest.NewRecorder()
	mux.ServeHTTP(w, r)
	return w
}

func pipelineRunCount(t *testing.T) (n int) {
	t.Helper()
	if err := db.QueryRow("SELECT COUNT(*) FROM pipeline_runs").Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// A canvas with a blank required field is refused before a run exists, whether
// the canvas comes with the request or from the saved project.
func TestDeployRefusesACanvasThatIsNotReady(t *testing.T) {
	const blankRepo = `[{"id":"git_clone_1","data":{"label":"Git Clone","tech":"Ansible","parameters":{"repoUrl":""}}}]`
	const liveWithoutCredential = `[{"id":"aws_target_1","data":{"label":"AWS Target","tech":"Target","environment":"aws"}},{"id":"nginx_1","data":{"tech":"Ansible"}}]`

	cases := []struct{ name, body, saved, want string }{
		{"canvas in the request", `{"canvas":{"nodes":` + blankRepo + `,"edges":[]},"files":[{"path":"ansible/playbook.yml","content":"x"}]}`, "[]", "Git Clone: set the Git repository URL"},
		{"saved canvas", `{}`, blankRepo, "Git Clone: set the Git repository URL"},
		{"live target without a credential", `{"canvas":{"nodes":` + liveWithoutCredential + `,"edges":[]}}`, "[]", "AWS Target: choose the AWS credential"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			aiTestEnv(t, nil)
			if _, err := db.Exec("UPDATE canvas_states SET nodes_json = ?, edges_json = '[]' WHERE project_id = 'proj_ai'", c.saved); err != nil {
				t.Fatal(err)
			}
			w := deployCall(c.body)
			if w.Code != http.StatusBadRequest || !strings.Contains(w.Body.String(), c.want) {
				t.Errorf("got %d: %s", w.Code, w.Body.String())
			}
			if n := pipelineRunCount(t); n != 0 {
				t.Errorf("a refused deploy created %d runs", n)
			}
		})
	}
}
