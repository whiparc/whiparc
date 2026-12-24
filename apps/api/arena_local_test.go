package main

import (
	"net/http"
	"strings"
	"testing"
	"time"
)

type localJob struct {
	RunID  string `json:"run_id"`
	MainTf string `json:"main_tf"`
}

func pollArenaJob(t *testing.T, token string) (localJob, int) {
	t.Helper()
	w := arenaDo(t, "POST", "/api/arena/cli/jobs", token, `{"machine":"dev-laptop","os":"linux"}`)
	if w.Code != http.StatusOK {
		return localJob{}, w.Code
	}
	return decodeArena[localJob](t, w, http.StatusOK), w.Code
}

func TestArenaRunOnPlayersMachine(t *testing.T) {
	token := setupArenaRuns(t)
	t.Setenv("PLAN_ENFORCEMENT", "true")
	t.Setenv("ARENA_HOSTED_MINUTES", "0")
	if _, err := db.Exec("UPDATE arena_cases SET hosted_free = TRUE"); err != nil {
		t.Fatal(err)
	}
	attempt := decodeArena[arenaConsole](t, arenaDo(t, "POST", "/api/arena/cases/playable/attempts", token, ""), http.StatusCreated).Attempt.ID
	saved := decodeArena[struct {
		CanvasVersion int `json:"canvas_version"`
	}](t, arenaDo(t, "PUT", "/api/arena/attempts/"+attempt+"/canvas", token, saveBody(testSolvedCanvas, 1)), http.StatusOK)
	press := func() (string, string) {
		out := decodeArena[struct {
			RunID   string `json:"run_id"`
			Machine string `json:"machine"`
		}](t, arenaDo(t, "POST", "/api/arena/attempts/"+attempt+"/run", token, versionBody(saved.CanvasVersion)), http.StatusAccepted)
		return out.RunID, out.Machine
	}

	// A Pro-only case stays blocked even with a computer connected.
	if _, err := db.Exec("UPDATE arena_cases SET hosted_free = FALSE"); err != nil {
		t.Fatal(err)
	}
	if _, code := pollArenaJob(t, token); code != http.StatusNoContent {
		t.Fatalf("idle poll: %d", code)
	}
	expectArenaError(t, arenaDo(t, "POST", "/api/arena/attempts/"+attempt+"/run", token, versionBody(saved.CanvasVersion)),
		http.StatusPaymentRequired, codePlanRequired)
	// The terminal's play follows the same rule.
	expectArenaError(t, arenaDo(t, "GET", "/api/arena/cases/playable/bundle", token, ""), http.StatusPaymentRequired, codePlanRequired)
	expectArenaError(t, arenaDo(t, "POST", "/api/arena/attempts/"+attempt+"/local-results", token,
		`{"canvas_version":`+itoa(saved.CanvasVersion)+`,"state":`+testArenaState+`}`), http.StatusPaymentRequired, codePlanRequired)
	if _, err := db.Exec("UPDATE arena_cases SET hosted_free = TRUE"); err != nil {
		t.Fatal(err)
	}
	// Disconnected again for what follows.
	expectArenaError(t, arenaDo(t, "DELETE", "/api/arena/cli/jobs", token, ""), http.StatusNoContent, "")

	// Nothing connected: the website says how to go on.
	w := arenaDo(t, "POST", "/api/arena/attempts/"+attempt+"/run", token, versionBody(saved.CanvasVersion))
	expectArenaError(t, w, http.StatusPaymentRequired, codeHostedTimeUsed)
	if !strings.Contains(w.Body.String(), "whiparc arena connect") {
		t.Fatalf("no advice: %s", w.Body.String())
	}

	if _, code := pollArenaJob(t, token); code != http.StatusNoContent {
		t.Fatalf("idle poll: %d", code)
	}
	runID, machine := press()
	if machine != "dev-laptop" || !strings.HasPrefix(runID, arenaCLIRunIDPrefix) {
		t.Fatalf("queued: %q on %q", runID, machine)
	}
	// The platform's sandbox must never take it.
	if _, ok, err := claimArenaRun(); ok || err != nil {
		t.Fatalf("the worker claimed a local run: %v %v", ok, err)
	}

	job, code := pollArenaJob(t, token)
	if code != http.StatusOK || job.RunID != runID || !strings.Contains(job.MainTf, `resource "aws_subnet"`) {
		t.Fatalf("job: %d %+v", code, job)
	}
	report := "/api/arena/cli/jobs/" + runID
	expectArenaError(t, arenaDo(t, "POST", report, token, `{"stage":"apply"}`), http.StatusNoContent, "")
	advanceArenaClock(t, 10*time.Second)
	expectArenaError(t, arenaDo(t, "POST", report, token, `{"state":`+testArenaState+`}`), http.StatusNoContent, "")

	view, result := readArenaRun(t, token, runID)
	if view.Status != arenaRunPassed || result.Passed != 2 || result.PointsGained == 0 {
		t.Fatalf("run: %+v %+v", view, result)
	}
	var used int
	if err := db.QueryRow("SELECT seconds_used FROM arena_runs WHERE id = ?", runID).Scan(&used); err != nil || used != 0 {
		t.Fatalf("hosted time was used: %d %v", used, err)
	}
	// A finished run takes no second report.
	expectArenaError(t, arenaDo(t, "POST", report, token, `{"state":`+testArenaState+`}`), http.StatusNotFound, codeAttemptNotFound)
}

func TestArenaLocalRunMachineLost(t *testing.T) {
	token := setupArenaRuns(t)
	t.Setenv("ARENA_RUNS_PER_DAY", "1")
	attempt, first := queueArenaRun(t, token, "playable", testSolvedCanvas)
	fakeArenaSandbox(t, testArenaState, nil)
	workArenaRun(t)
	_ = first
	if _, code := pollArenaJob(t, token); code != http.StatusNoContent {
		t.Fatalf("idle poll: %d", code)
	}
	var version int
	if err := db.QueryRow("SELECT canvas_version FROM arena_attempts WHERE id = ?", attempt).Scan(&version); err != nil {
		t.Fatal(err)
	}
	var status string
	if err := db.QueryRow("SELECT status FROM arena_attempts WHERE id = ?", attempt).Scan(&status); err != nil {
		t.Fatal(err)
	}
	if status != arenaAttemptActive {
		// A passed case is closed: open it again for a second Run.
		if _, err := db.Exec("UPDATE arena_attempts SET status = ? WHERE id = ?", arenaAttemptActive, attempt); err != nil {
			t.Fatal(err)
		}
	}
	runID := decodeArena[struct {
		RunID string `json:"run_id"`
	}](t, arenaDo(t, "POST", "/api/arena/attempts/"+attempt+"/run", token, versionBody(version)), http.StatusAccepted).RunID
	if !strings.HasPrefix(runID, arenaCLIRunIDPrefix) {
		t.Fatalf("over the day's limit it should run locally: %s", runID)
	}

	advanceArenaClock(t, 2*time.Minute)
	reapArenaRuns()
	view, _ := readArenaRun(t, token, runID)
	if view.Status != arenaRunError {
		t.Fatalf("lost machine: %+v", view)
	}
}
