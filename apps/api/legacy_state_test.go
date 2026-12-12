package main

// Tests for the migration from the old shared runner workspace and for the
// per-project run lock in the deploy, plan and destroy handlers.

import (
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"api/runner"
)

const (
	tfLiveCanvas    = `{"nodes":[{"id":"gcp_target_1","data":{"tech":"Target"}},{"id":"tf1","data":{"tech":"Terraform"}}]}`
	tfSandboxCanvas = `{"nodes":[{"id":"aws_target_1","data":{"tech":"Target","environment":"localstack"}},{"id":"tf1","data":{"tech":"Terraform"}}]}`

	legacyMainTfLocal = "# shared local configuration\n"
	legacyMainTfS3    = "terraform {\n  backend \"s3\" {\n    bucket = \"whiparc-state-bucket\"\n  }\n}\n"
)

func stateJSON(ids ...string) string {
	var resources []string
	for _, id := range ids {
		resources = append(resources, `{"mode":"managed","type":"aws_instance","name":"web_`+id+`","instances":[{"attributes":{"id":"`+id+`","password":"hunter2-secret"}}]}`)
	}
	// A data source is not infrastructure and must not count.
	resources = append(resources, `{"mode":"data","type":"aws_vpc","name":"default","instances":[{"attributes":{"id":"vpc-data"}}]}`)
	return `{"version":4,"serial":7,"lineage":"abc","resources":[` + strings.Join(resources, ",") + `]}`
}

// fakeStateBucket implements the two S3 calls the migration makes.
type fakeStateBucket struct {
	mu      sync.Mutex
	objects map[string]string
}

func (b *fakeStateBucket) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	b.mu.Lock()
	defer b.mu.Unlock()
	switch r.Method {
	case http.MethodGet:
		if body, ok := b.objects[r.URL.Path]; ok {
			_, _ = io.WriteString(w, body)
			return
		}
		w.WriteHeader(http.StatusNotFound)
	case http.MethodPut:
		body, ok := b.objects[r.Header.Get("x-amz-copy-source")]
		if !ok {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		b.objects[r.URL.Path] = body
	default:
		w.WriteHeader(http.StatusMethodNotAllowed)
	}
}

func (b *fakeStateBucket) get(path string) (string, bool) {
	b.mu.Lock()
	defer b.mu.Unlock()
	body, ok := b.objects[path]
	return body, ok
}

type legacyFixture struct {
	t         *testing.T
	workspace string
	bucket    *fakeStateBucket
}

const legacyObject = "/whiparc-state-bucket/terraform.tfstate"

// newLegacyFixture gives a test its own working directory, database and fake
// sandbox S3, with two projects.
func newLegacyFixture(t *testing.T) *legacyFixture {
	t.Helper()
	t.Setenv("IS_DOCKER", "")
	wd := filepath.Join(t.TempDir(), "apps", "api")
	if err := os.MkdirAll(wd, 0755); err != nil {
		t.Fatal(err)
	}
	t.Chdir(wd)

	testDB := withTestDB(t)
	testDB.SetMaxOpenConns(1) // as in production SQLite; also keeps one :memory: database
	for _, column := range []string{"project_id", "user_id"} {
		if _, err := db.Exec("ALTER TABLE pipeline_runs ADD COLUMN " + column + " TEXT"); err != nil {
			t.Fatal(err)
		}
	}
	seedUser(t, "u_1", "a@test.com")
	seedTeamWithProject(t, "team_a", "u_1", "proj_owner", "u_1")
	seedTeamWithProject(t, "team_b", "u_1", "proj_other", "u_1")

	bucket := &fakeStateBucket{objects: map[string]string{}}
	server := httptest.NewServer(bucket)
	old := legacyStateURL
	legacyStateURL = func() string { return server.URL }
	t.Cleanup(func() { legacyStateURL = old; server.Close() })

	root, err := runner.WorkspaceRoot()
	if err != nil {
		t.Fatal(err)
	}
	return &legacyFixture{t: t, workspace: root, bucket: bucket}
}

func (f *legacyFixture) write(rel, content string) {
	f.t.Helper()
	path := filepath.Join(f.workspace, filepath.FromSlash(rel))
	if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
		f.t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0600); err != nil {
		f.t.Fatal(err)
	}
}

func (f *legacyFixture) read(rel string) string {
	data, _ := os.ReadFile(filepath.Join(f.workspace, filepath.FromSlash(rel)))
	return string(data)
}

func (f *legacyFixture) run(id, projectID, runType, canvas, logs, createdAt string) {
	f.t.Helper()
	if _, err := db.Exec("INSERT INTO pipeline_runs (id, project_id, user_id, status, logs, canvas, run_type, created_at, updated_at) VALUES (?, ?, 'u_1', 'SUCCESS', ?, ?, ?, ?, ?)",
		id, projectID, logs, canvas, nullIfEmpty(runType), createdAt, createdAt); err != nil {
		f.t.Fatal(err)
	}
}

func (f *legacyFixture) command(args ...string) (int, string) {
	var out strings.Builder
	code := runLegacyStateCommand(args, &out)
	return code, out.String()
}

func (f *legacyFixture) block(projectID, canvas string) string {
	f.t.Helper()
	message, err := legacyStateBlock(projectID, canvas)
	if err != nil {
		f.t.Fatal(err)
	}
	return message
}

func TestLegacyReportAttributesResourcesToTheirCreator(t *testing.T) {
	f := newLegacyFixture(t)
	f.write("current/terraform/terraform.tfstate", stateJSON("i-0001"))
	f.run("r1", "proj_owner", "apply", tfLiveCanvas, "[t] aws_instance.web: Creation complete after 2s [id=i-0001]\n", "2026-01-01 10:00:00")
	// Another project refreshed the shared state later. That is not ownership.
	f.run("r2", "proj_other", "plan", tfLiveCanvas, "[t] aws_instance.web: Refreshing state... [id=i-0001]\n", "2026-01-02 10:00:00")

	evidence, err := gatherLegacyEvidence([]runner.LegacyResource{{Address: "aws_instance.web", ID: "i-0001"}})
	if err != nil {
		t.Fatal(err)
	}
	if got := evidence.CreatedBy["i-0001"]; len(got) != 1 || got[0] != "proj_owner" {
		t.Errorf("CreatedBy = %v", got)
	}
	if evidence.LatestApply == nil || evidence.LatestApply.ProjectID != "proj_owner" {
		t.Errorf("LatestApply = %+v", evidence.LatestApply)
	}
	if evidence.LatestConfigWriter == nil || evidence.LatestConfigWriter.ProjectID != "proj_other" {
		t.Errorf("LatestConfigWriter = %+v", evidence.LatestConfigWriter)
	}

	code, out := f.command("report")
	if code != 0 {
		t.Fatalf("report: exit %d\n%s", code, out)
	}
	for _, want := range []string{"aws_instance.web_i-0001", `proj_owner ("P") created 1 of these resources`, "1 resource(s)"} {
		if !strings.Contains(out, want) {
			t.Errorf("report lacks %q:\n%s", want, out)
		}
	}
	for _, unwanted := range []string{"hunter2-secret", "vpc-data", "proj_other (\"P\") created"} {
		if strings.Contains(out, unwanted) {
			t.Errorf("report must not contain %q:\n%s", unwanted, out)
		}
	}
}

func TestLegacyBlockCoversOnlyPossibleOwners(t *testing.T) {
	f := newLegacyFixture(t)
	f.run("r1", "proj_owner", "apply", tfLiveCanvas, "", "2026-01-01 10:00:00")
	f.run("r2", "proj_other", "plan", tfLiveCanvas, "", "2026-01-01 11:00:00")

	if msg := f.block("proj_owner", tfLiveCanvas); msg != "" {
		t.Errorf("an installation without a shared workspace was blocked: %s", msg)
	}
	f.write("current/terraform/terraform.tfstate", stateJSON("i-0001"))

	if msg := f.block("proj_owner", tfLiveCanvas); !strings.Contains(msg, "unresolved: local") {
		t.Errorf("block = %q", msg)
	}
	if msg := f.block("proj_other", tfLiveCanvas); msg != "" {
		t.Errorf("a project that never applied Terraform was blocked: %s", msg)
	}
	// A run from before the run_type column counts as a possible apply.
	f.run("r0", "proj_other", "", tfLiveCanvas, "", "2025-01-01 10:00:00")
	if msg := f.block("proj_other", tfLiveCanvas); msg == "" {
		t.Error("a project with an untyped earlier Terraform run was not blocked")
	}
	f.write("projects/proj_other/live/terraform/main.tf", "# own state\n")
	if msg := f.block("proj_other", tfLiveCanvas); msg != "" {
		t.Errorf("a project with its own configuration was blocked: %s", msg)
	}

	if code, out := f.command("dismiss", "--source", "local"); code != 0 {
		t.Fatalf("dismiss: %s", out)
	}
	if msg := f.block("proj_owner", tfLiveCanvas); msg != "" {
		t.Errorf("still blocked after dismiss: %s", msg)
	}
	if f.read("current/terraform/terraform.tfstate") == "" {
		t.Error("dismiss removed legacy data")
	}
}

func TestLegacyBlockWhenSandboxStateCannotBeRead(t *testing.T) {
	f := newLegacyFixture(t)
	f.run("r1", "proj_owner", "apply", tfSandboxCanvas, "", "2026-01-01 10:00:00")
	f.write("current/terraform/main.tf", legacyMainTfS3)
	legacyStateURL = func() string { return "http://127.0.0.1:1" }

	if msg := f.block("proj_owner", tfSandboxCanvas); !strings.Contains(msg, "unresolved: s3") {
		t.Errorf("sandbox run with unreadable sandbox state: %q", msg)
	}
	if msg := f.block("proj_owner", tfLiveCanvas); msg != "" {
		t.Errorf("a live run was blocked by an unreachable LocalStack: %s", msg)
	}
}

func TestAdoptLocalStateCopiesAndRefusesToOverwrite(t *testing.T) {
	f := newLegacyFixture(t)
	f.write("current/terraform/terraform.tfstate", stateJSON("i-0001"))
	f.write("current/terraform/main.tf", legacyMainTfLocal)
	f.write("current/terraform/.terraform.lock.hcl", "lock")
	f.run("r1", "proj_owner", "apply", tfLiveCanvas, "", "2026-01-01 10:00:00")

	if code, out := f.command("adopt", "--source", "local", "--project", "nope", "--target", "live"); code == 0 {
		t.Errorf("adopted into a project that does not exist: %s", out)
	}
	if code, out := f.command("adopt", "--source", "local", "--project", "proj_owner", "--target", "prod"); code == 0 {
		t.Errorf("accepted an unknown target: %s", out)
	}
	f.write("projects/proj_other/sandbox/terraform/terraform.tfstate", "already here")
	if code, out := f.command("adopt", "--source", "local", "--project", "proj_other", "--target", "sandbox"); code == 0 || !strings.Contains(out, "refusing to overwrite") {
		t.Errorf("adopt over existing state: exit %d, %s", code, out)
	}

	code, out := f.command("adopt", "--source", "local", "--project", "proj_owner", "--target", "live")
	if code != 0 || !strings.Contains(out, "configuration was copied too") {
		t.Fatalf("adopt: exit %d\n%s", code, out)
	}
	for rel, want := range map[string]string{
		"projects/proj_owner/live/terraform/terraform.tfstate":   stateJSON("i-0001"),
		"projects/proj_owner/live/terraform/main.tf":             legacyMainTfLocal,
		"projects/proj_owner/live/terraform/.terraform.lock.hcl": "lock",
		"projects/proj_owner/live/applied":                       "local\n",
		"current/terraform/terraform.tfstate":                    stateJSON("i-0001"),
		"current/terraform/main.tf":                              legacyMainTfLocal,
	} {
		if got := f.read(rel); got != want {
			t.Errorf("%s = %q, want %q", rel, got, want)
		}
	}
	if msg := f.block("proj_owner", tfLiveCanvas); msg != "" {
		t.Errorf("owner still blocked: %s", msg)
	}
	if code, out := f.command("adopt", "--source", "local", "--project", "proj_other", "--target", "live"); code == 0 {
		t.Errorf("a state was adopted twice: %s", out)
	}
}

func TestAdoptSkipsConfigurationAnotherProjectWroteLast(t *testing.T) {
	f := newLegacyFixture(t)
	f.write("current/terraform/terraform.tfstate", stateJSON("i-0001"))
	f.write("current/terraform/main.tf", "# another project's planned configuration\n")
	f.run("r1", "proj_owner", "apply", tfLiveCanvas, "", "2026-01-01 10:00:00")
	f.run("r2", "proj_other", "plan", tfLiveCanvas, "", "2026-01-02 10:00:00")

	code, out := f.command("adopt", "--source", "local", "--project", "proj_owner", "--target", "live")
	if code != 0 || !strings.Contains(out, "was not copied") {
		t.Fatalf("adopt: exit %d\n%s", code, out)
	}
	if got := f.read("projects/proj_owner/live/terraform/main.tf"); got != "" {
		t.Errorf("another project's configuration was copied: %q", got)
	}
	if f.read("projects/proj_owner/live/terraform/terraform.tfstate") == "" {
		t.Error("state was not copied")
	}
}

func TestAdoptSandboxStateFromS3(t *testing.T) {
	f := newLegacyFixture(t)
	f.write("current/terraform/main.tf", legacyMainTfS3)
	f.write("current/terraform/terraform.tfstate", "") // left empty by a backend migration
	f.bucket.objects[legacyObject] = stateJSON("i-0002")
	f.run("r1", "proj_owner", "apply", tfSandboxCanvas, "", "2026-01-01 10:00:00")

	code, out := f.command("adopt", "--source", "s3", "--project", "proj_owner", "--target", "sandbox")
	if code != 0 {
		t.Fatalf("adopt: %s", out)
	}
	copied, ok := f.bucket.get("/whiparc-state-bucket/" + runner.ProjectStateKey("proj_owner"))
	if !ok || copied != stateJSON("i-0002") {
		t.Errorf("state object not copied to the project key: %q", copied)
	}
	if original, _ := f.bucket.get(legacyObject); original != stateJSON("i-0002") {
		t.Error("the legacy object changed")
	}
	if got := f.read("projects/proj_owner/sandbox/applied"); got != "s3\n" {
		t.Errorf("applied = %q", got)
	}
	if got := f.read("projects/proj_owner/sandbox/terraform/main.tf"); got != legacyMainTfS3 {
		t.Errorf("main.tf = %q", got)
	}
	// The adopted resources are in LocalStack's default account.
	if _, err := os.Stat(filepath.Join(f.workspace, "projects", "proj_owner", "sandbox", "localstack-default-account")); err != nil {
		t.Errorf("default account marker missing: %v", err)
	}
}

func TestAdoptRefusesToOverwriteAnExistingStateObject(t *testing.T) {
	f := newLegacyFixture(t)
	f.write("current/terraform/main.tf", legacyMainTfS3)
	f.bucket.objects[legacyObject] = stateJSON("i-0002")
	destination := "/whiparc-state-bucket/" + runner.ProjectStateKey("proj_owner")
	f.bucket.objects[destination] = "newer"

	if code, out := f.command("adopt", "--source", "s3", "--project", "proj_owner", "--target", "sandbox"); code == 0 {
		t.Fatalf("overwrote an existing object: %s", out)
	}
	if got, _ := f.bucket.get(destination); got != "newer" {
		t.Errorf("destination = %q", got)
	}
}

// A plan under the old code could move live local state into the sandbox
// bucket, so the S3 state can belong to a live target.
func TestAdoptS3StateIntoLiveTargetBecomesLocalState(t *testing.T) {
	f := newLegacyFixture(t)
	f.write("current/terraform/main.tf", legacyMainTfS3)
	f.bucket.objects[legacyObject] = stateJSON("i-0003")
	f.run("r1", "proj_owner", "apply", tfLiveCanvas, "", "2026-01-01 10:00:00")

	code, out := f.command("adopt", "--source", "s3", "--project", "proj_owner", "--target", "live")
	if code != 0 || !strings.Contains(out, "was not copied") {
		t.Fatalf("adopt: exit %d\n%s", code, out)
	}
	if got := f.read("projects/proj_owner/live/terraform/terraform.tfstate"); got != stateJSON("i-0003") {
		t.Errorf("state = %q", got)
	}
	if got := f.read("projects/proj_owner/live/applied"); got != "local\n" {
		t.Errorf("applied = %q", got)
	}
}

func TestStartupRemovesOnlyLeftoverCredentials(t *testing.T) {
	f := newLegacyFixture(t)
	f.write("current/gcp-creds-temp.json", "secret")
	f.write("current/ansible-ssh-key-temp.pem", "secret")
	f.write("current/terraform/terraform.tfstate", stateJSON("i-0001"))

	startupLegacyStateCheck()

	for _, rel := range []string{"current/gcp-creds-temp.json", "current/ansible-ssh-key-temp.pem"} {
		if f.read(rel) != "" {
			t.Errorf("%s was not removed", rel)
		}
	}
	if f.read("current/terraform/terraform.tfstate") == "" {
		t.Error("legacy state was removed")
	}
}

func runRequest(handler http.HandlerFunc, projectID, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodPost, "/api/projects/"+projectID+"/run", strings.NewReader(body))
	req.SetPathValue("id", projectID)
	w := httptest.NewRecorder()
	handler(w, asUser(req, "u_1"))
	return w
}

func TestBusyProjectRejectsDeployPlanAndDestroy(t *testing.T) {
	newLegacyFixture(t)
	release, ok := runner.TryLockProject("proj_owner")
	if !ok {
		t.Fatal("lock")
	}
	defer release()

	for name, handler := range map[string]http.HandlerFunc{"deploy": handleDeploy, "plan": handlePlan, "destroy": handleDestroy} {
		w := runRequest(handler, "proj_owner", `{"canvas":{"nodes":[],"edges":[]}}`)
		if w.Code != http.StatusConflict || !strings.Contains(w.Body.String(), "already running") {
			t.Errorf("%s: %d %s", name, w.Code, w.Body.String())
		}
	}
	if n := count(t, "SELECT COUNT(*) FROM pipeline_runs"); n != 0 {
		t.Errorf("rejected requests created %d run rows", n)
	}
}

func TestHandlersReleaseTheProjectLockWhenTheRunEnds(t *testing.T) {
	newLegacyFixture(t)
	for name, handler := range map[string]http.HandlerFunc{"deploy": handleDeploy, "plan": handlePlan, "destroy": handleDestroy} {
		// An empty canvas runs no external tool.
		w := runRequest(handler, "proj_owner", `{"canvas":{"nodes":[],"edges":[]}}`)
		if w.Code != http.StatusOK {
			t.Fatalf("%s: %d %s", name, w.Code, w.Body.String())
		}
		deadline := time.Now().Add(20 * time.Second)
		for {
			if release, ok := runner.TryLockProject("proj_owner"); ok {
				release()
				break
			}
			if time.Now().After(deadline) {
				t.Fatalf("%s never released the project lock", name)
			}
			time.Sleep(20 * time.Millisecond)
		}
		if n := count(t, "SELECT COUNT(*) FROM pipeline_runs WHERE status != 'SUCCESS'"); n != 0 {
			t.Errorf("%s: run did not finish successfully", name)
		}
	}
}

func TestDestroyHandlerRefusesWhileLegacyStateIsUnresolved(t *testing.T) {
	f := newLegacyFixture(t)
	f.write("current/terraform/terraform.tfstate", stateJSON("i-0001"))
	f.run("r1", "proj_owner", "apply", tfLiveCanvas, "", "2026-01-01 10:00:00")

	// A sandbox canvas, so that deploy gets past its SSH credential check.
	for name, handler := range map[string]http.HandlerFunc{"deploy": handleDeploy, "destroy": handleDestroy} {
		w := runRequest(handler, "proj_owner", `{"canvas":`+tfSandboxCanvas+`}`)
		if w.Code != http.StatusConflict || !strings.Contains(w.Body.String(), "legacy-state report") {
			t.Errorf("%s: %d %s", name, w.Code, w.Body.String())
		}
	}
	if n := count(t, "SELECT COUNT(*) FROM pipeline_runs"); n != 1 {
		t.Errorf("refused requests created run rows: %d total", n)
	}
}
