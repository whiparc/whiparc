package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	pb "api/checkspb"
)

// Run against a real engine: start apps/checkd and set CHECKD_TEST_ADDR.
func withCheckd(t *testing.T) {
	t.Helper()
	addr := os.Getenv("CHECKD_TEST_ADDR")
	if addr == "" {
		t.Skip("CHECKD_TEST_ADDR is not set")
	}
	t.Setenv("CHECKD_ADDR", addr)
	oldChecker, oldConn := arenaChecker, arenaCheckConn
	if err := initArenaChecker(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_ = arenaCheckConn.Close()
		arenaChecker, arenaCheckConn = oldChecker, oldConn
	})
}

func TestCheckdGradesAnAttempt(t *testing.T) {
	withCheckd(t)
	withTestDB(t)
	if state := arenaCheckerState(context.Background()); state != "ok" {
		t.Fatalf("checkd health: %s", state)
	}
	root := t.TempDir()
	writePlayCase(t, root, "playable", 1, "Playable")
	importFolder(t, root)
	token := verifiedPlayer(t, "u1")

	console := decodeArena[arenaConsole](t, arenaDo(t, "POST", "/api/arena/cases/playable/attempts", token, ""), http.StatusCreated)
	base := "/api/arena/attempts/" + console.Attempt.ID

	report := decodeArena[validateResponse](t, arenaDo(t, "POST", base+"/validate", token, `{"version": 1}`), http.StatusOK)
	if report.Result.Passed != 0 || report.Result.Results[0].Status != arenaCheckFail {
		t.Fatalf("seed canvas: %+v", report.Result)
	}
	decodeArena[map[string]any](t, arenaDo(t, "PUT", base+"/canvas", token, saveBody(testSolvedCanvas, 1)), http.StatusOK)
	report = decodeArena[validateResponse](t, arenaDo(t, "POST", base+"/validate", token, `{"version": 2}`), http.StatusOK)
	if report.Result.Passed != 1 || report.Result.Results[0].Status != arenaCheckPass || report.Result.Results[1].Status != arenaCheckPending {
		t.Fatalf("solved canvas: %+v", report.Result)
	}
	if report.Result.Engine == "" || report.Result.Engine == "fake" {
		t.Fatalf("engine version: %q", report.Result.Engine)
	}
}

func TestCheckdRefusesABrokenCheck(t *testing.T) {
	withCheckd(t)
	err := loadArenaChecks("broken", []arenaCheck{{ID: "a", Label: "A", Kind: arenaCheckGraph,
		Rules: []map[string]any{{"rule": "count", "type": "aws_vpc", "min": 1, "colour": "red"}}}})
	if err == nil || !strings.Contains(err.Error(), "colour") {
		t.Fatalf("broken check: %v", err)
	}
	// A request the API would never send is refused, not graded.
	if _, err := arenaEvaluate(context.Background(), arenaLoadTimeout, &pb.EvaluateRequest{ChecksJson: "[]"}); err == nil {
		t.Fatal("a request with no mode was graded")
	}
}

// Grades real case folders kept outside this repository: set ARENA_CASES_DIR.
// Each seed canvas must fail and each solution.canvas.json must pass, with the
// probes a live check expects filled in from its rules.
func TestCheckdCaseFoldersCanBeSolved(t *testing.T) {
	root := os.Getenv("ARENA_CASES_DIR")
	if root == "" {
		t.Skip("ARENA_CASES_DIR is not set")
	}
	withCheckd(t)
	cases, err := loadArenaCaseFolders(root)
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range cases {
		t.Run(c.Slug, func(t *testing.T) {
			pc := arenaPlayCase{checks: c.Checks}
			pc.Slug, pc.Version = c.Slug, 1
			seed, err := parseArenaCanvas(c.SeedCanvas)
			if err != nil {
				t.Fatal(err)
			}
			raw, err := os.ReadFile(filepath.Join(root, c.Slug, "solution.canvas.json"))
			if err != nil {
				t.Fatal(err)
			}
			solution, err := parseArenaCanvas(raw)
			if err != nil {
				t.Fatal(err)
			}
			if err := checkArenaRules(solution, seed, c.Rules); err != nil {
				t.Fatalf("the solution breaks the case's rules: %v", err)
			}

			probes := map[string]any{}
			for _, check := range c.Checks {
				for _, rule := range check.Rules {
					if rule["rule"] != "probe" {
						continue
					}
					address := rule["probe"].(string)
					found, ok := probes[address].(map[string]any)
					if !ok {
						found = map[string]any{}
						probes[address] = found
					}
					found[rule["path"].(string)] = rule["equals"]
				}
			}
			grade := func(canvas arenaCanvas, mode pb.Mode, live map[string]any) arenaCheckReport {
				compiled, err := compileArenaCanvas(canvas)
				if err != nil {
					t.Fatal(err)
				}
				report, err := gradeArenaCanvas(httptest.NewRequest(http.MethodPost, "/", nil), arenaLoadTimeout, mode, pc, compiled, live)
				if err != nil {
					t.Fatal(err)
				}
				return report
			}
			broken := grade(seed, pb.Mode_MODE_VALIDATE, nil)
			if !slices.ContainsFunc(broken.Results, func(r arenaCheckOutcome) bool { return r.Status == arenaCheckFail }) {
				t.Errorf("the seed canvas fails nothing: %+v", broken.Results)
			}
			for _, r := range grade(solution, pb.Mode_MODE_RUN, probes).Results {
				if r.Status != arenaCheckPass {
					t.Errorf("solution: %s is %s: %s", r.ID, r.Status, r.Detail)
				}
			}
			for _, resource := range mustCompileArena(t, solution).Resources {
				delete(probes, resource.Address)
			}
			if len(probes) != 0 {
				t.Errorf("live checks probe resources the solution does not create: %v", probes)
			}
		})
	}
}

func mustCompileArena(t *testing.T, c arenaCanvas) arenaCompiled {
	t.Helper()
	compiled, err := compileArenaCanvas(c)
	if err != nil {
		t.Fatal(err)
	}
	return compiled
}
