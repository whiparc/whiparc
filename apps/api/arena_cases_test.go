package main

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"
)

// Made-up content: real cases, and anything that answers them, do not belong in
// this repository.
const (
	testCaseYAML = `num: %d
title: %s
category: Networking
difficulty: Medium
status: %s
sandbox_needs: [ec2]
intro: {branch: "01", cycle: "01:00", status: Failing, transmission: Hello., brief: A test brief.}
workspace:
  scenario: A test scenario.
  criteria:
    - label: A test criterion
  incident_log:
    - {text: "[ci] failed", error: true}
rules:
  locked_nodes: [vpc-1]
  allowed_node_types: [vpc]
`
	testCanvas = `{"nodes": [{"id": "vpc-1", "type": "vpc", "position": {"x": 0, "y": 0}}], "edges": []}`
)

func writeFile(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func writeCase(t *testing.T, root, slug string, num int, title, status string) string {
	t.Helper()
	dir := filepath.Join(root, slug)
	writeFile(t, filepath.Join(dir, "case.yaml"), fmt.Sprintf(testCaseYAML, num, title, status))
	writeFile(t, filepath.Join(dir, "seed.canvas.json"), testCanvas)
	return dir
}

func importFolder(t *testing.T, root string) map[string]arenaImportResult {
	t.Helper()
	cases, err := loadArenaCaseFolders(root)
	if err != nil {
		t.Fatalf("load: %v", err)
	}
	results, err := importArenaCases(cases)
	if err != nil {
		t.Fatalf("import: %v", err)
	}
	bySlug := map[string]arenaImportResult{}
	for _, r := range results {
		bySlug[r.Slug] = r
	}
	return bySlug
}

func expectResult(t *testing.T, got arenaImportResult, action string, version int) {
	t.Helper()
	if got.Action != action || got.Version != version {
		t.Fatalf("%s: got %q version %d, want %q version %d", got.Slug, got.Action, got.Version, action, version)
	}
}

func countCases(t *testing.T) int {
	t.Helper()
	var n int
	if err := db.QueryRow("SELECT COUNT(*) FROM arena_cases").Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func TestArenaImportVersionsContentChangesOnly(t *testing.T) {
	withTestDB(t)
	root := t.TempDir()
	dir := writeCase(t, root, "first-case", 1, "First Case", "draft")
	yamlPath := filepath.Join(dir, "case.yaml")

	expectResult(t, importFolder(t, root)["first-case"], "added", 1)
	expectResult(t, importFolder(t, root)["first-case"], "unchanged", 1)

	// Reformatting and comments are not new content.
	writeFile(t, yamlPath, "# a comment\n"+fmt.Sprintf(testCaseYAML, 1, `"First Case"`, "draft"))
	writeFile(t, filepath.Join(dir, "seed.canvas.json"), `{
		"edges": [],
		"nodes": [{"position": {"y": 0, "x": 0}, "type": "vpc", "id": "vpc-1"}]
	}`)
	expectResult(t, importFolder(t, root)["first-case"], "unchanged", 1)

	// Publishing changes the status, not the case.
	writeFile(t, yamlPath, fmt.Sprintf(testCaseYAML, 1, "First Case", "live"))
	expectResult(t, importFolder(t, root)["first-case"], "settings updated", 1)

	writeFile(t, yamlPath, fmt.Sprintf(testCaseYAML, 1, "A New Title", "live"))
	expectResult(t, importFolder(t, root)["first-case"], "updated", 2)

	writeFile(t, filepath.Join(dir, "seed.canvas.json"), strings.Replace(testCanvas, `"x": 0`, `"x": 40`, 1))
	expectResult(t, importFolder(t, root)["first-case"], "updated", 3)

	var title, status string
	var points int
	if err := db.QueryRow("SELECT title, status, points FROM arena_cases WHERE slug = ?", "first-case").Scan(&title, &status, &points); err != nil {
		t.Fatal(err)
	}
	if title != "A New Title" || status != "live" || points != 250 {
		t.Fatalf("stored title=%q status=%q points=%d", title, status, points)
	}
}

func TestArenaImportNumbersAreUniqueAndAllOrNothing(t *testing.T) {
	withTestDB(t)
	root := t.TempDir()
	writeCase(t, root, "one", 1, "One", "live")
	writeCase(t, root, "two", 2, "Two", "live")
	importFolder(t, root)

	// A new case cannot take a number in use, and nothing else in the same
	// import is written either.
	clash := t.TempDir()
	writeCase(t, clash, "innocent", 9, "Innocent", "draft")
	writeCase(t, clash, "usurper", 1, "Usurper", "draft")
	cases, err := loadArenaCaseFolders(clash)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := importArenaCases(cases); err == nil || !strings.Contains(err.Error(), "num 1") {
		t.Fatalf("expected a num clash, got %v", err)
	}
	if n := countCases(t); n != 2 {
		t.Fatalf("a failed import wrote rows: %d cases", n)
	}

	// Two cases may swap numbers in one import.
	writeCase(t, root, "one", 2, "One", "live")
	writeCase(t, root, "two", 1, "Two", "live")
	got := importFolder(t, root)
	expectResult(t, got["one"], "updated", 2)
	expectResult(t, got["two"], "updated", 2)

	// Retiring a case frees its number.
	writeCase(t, root, "two", 1, "Two", "retired")
	importFolder(t, root)
	writeCase(t, clash, "usurper", 1, "Usurper", "live")
	expectResult(t, importFolder(t, clash)["usurper"], "added", 1)
}

func TestArenaCaseFolderValidation(t *testing.T) {
	valid := fmt.Sprintf(testCaseYAML, 1, "A Case", "live")
	tests := []struct {
		name   string
		slug   string
		yaml   string
		canvas string
		extra  string // another file to create
		want   string
	}{
		{name: "bad slug", slug: "Not_A_Slug", want: "slug"},
		{name: "unknown key", yaml: valid + "answers: [x]\n", want: "answers"},
		{name: "second document", yaml: valid + "---\nnum: 2\n", want: "one YAML document"},
		{name: "bad checks file", extra: "checks.yaml", want: "checks.yaml"},
		{name: "no num", yaml: strings.Replace(valid, "num: 1", "num: 0", 1), want: "num"},
		{name: "category", yaml: strings.Replace(valid, "category: Networking", "category: Knitting", 1), want: "category"},
		{name: "difficulty", yaml: strings.Replace(valid, "difficulty: Medium", "difficulty: Brutal", 1), want: "difficulty"},
		{name: "status", yaml: strings.Replace(valid, "status: live", "status: public", 1), want: "status"},
		{name: "live without a brief", yaml: strings.Replace(valid, "brief: A test brief.", `brief: ""`, 1), want: "intro.brief"},
		{name: "locked node not seeded", yaml: strings.Replace(valid, "[vpc-1]", "[vpc-2]", 1), want: "vpc-2"},
		{name: "canvas without edges", canvas: `{"nodes": []}`, want: "edges"},
		{name: "duplicate node id", canvas: `{"nodes": [{"id": "a"}, {"id": "a"}], "edges": []}`, want: "duplicate node id"},
		{name: "node without id", canvas: `{"nodes": [{}], "edges": []}`, want: "no id"},
		{name: "trailing data", canvas: testCanvas + " {}", want: "unexpected data"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			slug, body, canvas := tt.slug, tt.yaml, tt.canvas
			if slug == "" {
				slug = "a-case"
			}
			if body == "" {
				body = valid
			}
			if canvas == "" {
				canvas = testCanvas
			}
			dir := filepath.Join(t.TempDir(), slug)
			writeFile(t, filepath.Join(dir, "case.yaml"), body)
			writeFile(t, filepath.Join(dir, "seed.canvas.json"), canvas)
			if tt.extra != "" {
				writeFile(t, filepath.Join(dir, tt.extra), "x: 1\n")
			}
			if _, err := loadArenaCaseFolders(dir); err == nil || !strings.Contains(err.Error(), tt.want) {
				t.Fatalf("got %v, want an error mentioning %q", err, tt.want)
			}
		})
	}
}

func TestArenaImportCommand(t *testing.T) {
	withTestDB(t)
	root := t.TempDir()
	writeCase(t, root, "a-case", 1, "A Case", "draft")

	var out bytes.Buffer
	if code := runArenaImportCommand(nil, &out); code != 2 || !strings.Contains(out.String(), "usage") {
		t.Fatalf("no args: code %d, %q", code, out.String())
	}
	out.Reset()
	if code := runArenaImportCommand([]string{t.TempDir()}, &out); code != 1 || !strings.Contains(out.String(), "no case folders") {
		t.Fatalf("empty folder: code %d, %q", code, out.String())
	}
	out.Reset()
	if code := runArenaImportCommand([]string{root}, &out); code != 0 || !strings.Contains(out.String(), "added") {
		t.Fatalf("import: code %d, %q", code, out.String())
	}
}

func arenaRequest(t *testing.T, path, token string) *httptest.ResponseRecorder {
	t.Helper()
	mux := http.NewServeMux()
	registerArenaRoutes(mux)
	r := httptest.NewRequest(http.MethodGet, path, nil)
	if token != "" {
		r.Header.Set("Authorization", "Bearer "+token)
	}
	w := httptest.NewRecorder()
	mux.ServeHTTP(w, r)
	return w
}

func arenaList(t *testing.T, token string) []arenaCaseSummary {
	t.Helper()
	w := arenaRequest(t, "/api/arena/cases", token)
	if w.Code != http.StatusOK {
		t.Fatalf("list: %d %s", w.Code, w.Body.String())
	}
	if w.Header().Get("Access-Control-Allow-Origin") == "" {
		t.Fatal("list has no CORS header")
	}
	var body struct {
		Cases []arenaCaseSummary `json:"cases"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.Cases == nil {
		t.Fatalf("cases must be an array, got %s", w.Body.String())
	}
	return body.Cases
}

func signedInPlayer(t *testing.T, id string) string {
	t.Helper()
	if _, err := db.Exec("INSERT INTO users (id, email, password_hash, name) VALUES (?, ?, 'hash', 'Player')", id, id+"@example.test"); err != nil {
		t.Fatal(err)
	}
	token, err := GenerateToken(id, id+"@example.test", "Player", true)
	if err != nil {
		t.Fatal(err)
	}
	return token
}

// seedCatalog imports two live cases (out of order), a draft and a retired one.
func seedCatalog(t *testing.T) {
	t.Helper()
	root := t.TempDir()
	writeCase(t, root, "second-live", 2, "Second", "live")
	writeCase(t, root, "first-live", 1, "First", "live")
	writeCase(t, root, "a-draft", 3, "Draft", "draft")
	writeCase(t, root, "a-retired", 4, "Retired", "retired")
	importFolder(t, root)
}

func TestArenaCaseListIsPublicAndTheSameForEveryone(t *testing.T) {
	withTestDB(t)
	if got := arenaList(t, ""); len(got) != 0 {
		t.Fatalf("empty catalog returned %v", got)
	}
	seedCatalog(t)

	anonymous := arenaList(t, "")
	if len(anonymous) != 2 || anonymous[0].Slug != "first-live" || anonymous[1].Slug != "second-live" {
		t.Fatalf("want the two live cases in order, got %+v", anonymous)
	}
	public := arenaRequest(t, "/api/arena/cases", "")
	signedIn := arenaRequest(t, "/api/arena/cases", signedInPlayer(t, "usr_arena"))
	if public.Body.String() != signedIn.Body.String() || strings.Contains(public.Body.String(), `"status"`) {
		t.Fatalf("the list depends on the caller: %s / %s", public.Body.String(), signedIn.Body.String())
	}
	if !strings.HasPrefix(public.Header().Get("Cache-Control"), "public") || !strings.Contains(public.Body.String(), `"daily"`) {
		t.Fatalf("headers %v body %s", public.Header(), public.Body.String())
	}

	mux := http.NewServeMux()
	registerArenaRoutes(mux)
	r := httptest.NewRequest(http.MethodGet, "/api/arena/cases", nil)
	r.Header.Set("If-None-Match", public.Header().Get("ETag"))
	w := httptest.NewRecorder()
	mux.ServeHTTP(w, r)
	if w.Code != http.StatusNotModified || w.Body.Len() != 0 {
		t.Fatalf("revalidation: %d %s", w.Code, w.Body.String())
	}
}

func TestMarkArenaProgress(t *testing.T) {
	cases := []arenaCaseSummary{{id: "a"}, {id: "b"}, {id: "c"}, {id: "d"}}
	markArenaProgress(cases, map[string]bool{"a": true, "c": true})
	got := []string{cases[0].Status, cases[1].Status, cases[2].Status, cases[3].Status}
	want := []string{"solved", "current", "solved", "locked"}
	if strings.Join(got, " ") != strings.Join(want, " ") {
		t.Fatalf("got %v, want %v", got, want)
	}
}

func TestArenaCaseDetail(t *testing.T) {
	withTestDB(t)
	seedCatalog(t)
	// Whatever ends up in checks_json must never reach a player.
	if _, err := db.Exec(`UPDATE arena_cases SET checks_json = '["SENTINEL-CHECK"]'`); err != nil {
		t.Fatal(err)
	}
	token := signedInPlayer(t, "usr_arena")

	w := arenaRequest(t, "/api/arena/cases/first-live", token)
	if w.Code != http.StatusOK {
		t.Fatalf("detail: %d %s", w.Code, w.Body.String())
	}
	if strings.Contains(w.Body.String(), "SENTINEL-CHECK") || strings.Contains(w.Body.String(), "checks") {
		t.Fatalf("checks leaked: %s", w.Body.String())
	}
	if strings.Contains(w.Body.String(), `"preview"`) {
		t.Fatalf("a full case is marked as a preview: %s", w.Body.String())
	}
	var c arenaCaseDetail
	if err := json.Unmarshal(w.Body.Bytes(), &c); err != nil {
		t.Fatal(err)
	}
	if c.Slug != "first-live" || c.Status != "current" || c.Intro.Brief != "A test brief." || c.Workspace.Scenario != "A test scenario." ||
		len(c.Workspace.Criteria) != 1 || !c.Workspace.IncidentLog[0].Error ||
		c.SandboxNeeds[0] != "ec2" || c.Rules.LockedNodes[0] != "vpc-1" || !strings.Contains(string(c.SeedCanvas), `"vpc-1"`) {
		t.Fatalf("unexpected case: %s", w.Body.String())
	}
}

func TestArenaCasePreviewWhenSignedOut(t *testing.T) {
	withTestDB(t)
	seedCatalog(t)

	// A locked case has a preview too: nobody signed out has progress.
	for _, slug := range []string{"first-live", "second-live"} {
		w := arenaRequest(t, "/api/arena/cases/"+slug, "")
		if w.Code != http.StatusOK {
			t.Fatalf("%s: %d %s", slug, w.Code, w.Body.String())
		}
		var body map[string]any
		if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
			t.Fatal(err)
		}
		for _, hidden := range []string{"workspace", "seed_canvas", "rules", "sandbox_needs", "status"} {
			if _, ok := body[hidden]; ok {
				t.Fatalf("the preview carries %q: %s", hidden, w.Body.String())
			}
		}
		if strings.Contains(w.Body.String(), "brief") || strings.Contains(w.Body.String(), "A test scenario.") {
			t.Fatalf("the preview gives the case away: %s", w.Body.String())
		}
		intro, _ := body["intro"].(map[string]any)
		want := map[string]any{"branch": "01", "cycle": "01:00", "status": "Failing", "transmission": "Hello."}
		if body["preview"] != true || body["slug"] != slug || body["title"] == "" || body["category"] != "Networking" ||
			body["difficulty"] != "Medium" || !reflect.DeepEqual(intro, want) {
			t.Fatalf("unexpected preview: %s", w.Body.String())
		}
	}
}

func TestArenaCaseErrors(t *testing.T) {
	withTestDB(t)
	seedCatalog(t)
	root := t.TempDir()
	writeCase(t, root, "third-live", 5, "Third", "live")
	importFolder(t, root)
	token := signedInPlayer(t, "usr_arena")

	// Nothing is solved, so the second case waits for the first, and the third
	// for the second. The body is JSON without the opt-in header.
	for slug, after := range map[string]map[string]any{
		"second-live": {"slug": "first-live", "num": float64(1), "title": "First"},
		"third-live":  {"slug": "second-live", "num": float64(2), "title": "Second"},
	} {
		w := arenaRequest(t, "/api/arena/cases/"+slug, token)
		body := expectError(t, w, http.StatusForbidden, "CASE_LOCKED", "This case is still locked.")
		details, _ := body["details"].(map[string]any)
		if !reflect.DeepEqual(details["unlocks_after"], after) {
			t.Fatalf("%s: unlocks_after = %v, want %v", slug, details["unlocks_after"], after)
		}
		if strings.Contains(w.Body.String(), "brief") {
			t.Fatalf("a locked case leaked content: %s", w.Body.String())
		}
	}

	for _, slug := range []string{"a-draft", "a-retired", "no-such-case"} {
		for _, session := range []string{"", token} {
			w := arenaRequest(t, "/api/arena/cases/"+slug, session)
			expectError(t, w, http.StatusNotFound, "CASE_NOT_FOUND", "Case not found")
		}
	}

	// A token that is there but no good is refused, not shown the preview.
	for _, bad := range []string{"not-a-token", expiredToken(t)} {
		if w := arenaRequest(t, "/api/arena/cases/first-live", bad); w.Code != http.StatusUnauthorized {
			t.Fatalf("bad token: %d %s", w.Code, w.Body.String())
		}
	}
}

func TestArenaUnlocksAfterSkipsSolvedCases(t *testing.T) {
	cases := []arenaCaseSummary{{id: "a", Slug: "a"}, {id: "b", Slug: "b"}, {id: "c", Slug: "c"}, {id: "d", Slug: "d"}}
	markArenaProgress(cases, map[string]bool{"c": true})
	// d is locked, c is solved, so b is what stands in the way.
	if got := arenaUnlocksAfter(cases, 3).Slug; got != "b" {
		t.Fatalf("unlocks after %q, want b", got)
	}
}

// TestArenaCasesOnPostgres covers what SQLite cannot: migration 19 through
// pgSchema, the BOOLEAN column, and the import's queries after rebinding.
// Skipped unless TEST_DATABASE_URL is set (CI provides it); it works in its own
// throwaway schema.
func TestArenaCasesOnPostgres(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping Postgres integration test")
	}

	schema := fmt.Sprintf("arena_%d", time.Now().UnixNano())
	admin, err := sql.Open("pgx", dsn)
	if err != nil {
		t.Fatalf("sql.Open: %v", err)
	}
	defer admin.Close()
	if _, err := admin.Exec("CREATE SCHEMA " + schema); err != nil {
		t.Fatalf("create schema: %v", err)
	}
	defer admin.Exec("DROP SCHEMA " + schema + " CASCADE")

	sep := "?"
	if strings.Contains(dsn, "?") {
		sep = "&"
	}
	rawDB, err := sql.Open("pgx", dsn+sep+"search_path="+schema)
	if err != nil {
		t.Fatalf("sql.Open scoped: %v", err)
	}
	defer rawDB.Close()
	pg := &dbHandle{DB: rawDB, backend: "postgres"}
	if _, err := pg.Exec(pgSchema(sqliteSchemaSQL)); err != nil {
		t.Fatalf("base schema: %v", err)
	}
	if err := runMigrations(pg); err != nil {
		t.Fatalf("migrations on Postgres: %v", err)
	}
	oldDB := db
	db = pg
	defer func() { db = oldDB }()

	seedCatalog(t)
	root := t.TempDir()
	writeCase(t, root, "first-live", 1, "Renamed", "live")
	expectResult(t, importFolder(t, root)["first-live"], "updated", 2)
	expectResult(t, importFolder(t, root)["first-live"], "unchanged", 2)

	if got := arenaList(t, signedInPlayer(t, fmt.Sprintf("usr_%s", schema))); len(got) != 2 || got[0].Slug != "first-live" {
		t.Fatalf("list on Postgres: %+v", got)
	}
	if c, err := loadLiveArenaCase("first-live"); err != nil || c.Title != "Renamed" {
		t.Fatalf("detail on Postgres: %+v %v", c, err)
	}
}
