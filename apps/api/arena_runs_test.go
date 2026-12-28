package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"api/runner"
)

// fakeArenaSandbox stands in for Terraform and LocalStack.
func fakeArenaSandbox(t *testing.T, state string, err error) *[]string {
	t.Helper()
	var configs []string
	old := arenaApply
	arenaApply = func(_ context.Context, run runner.ArenaRun) ([]byte, error) {
		configs = append(configs, run.MainTf("ami-12345678"))
		run.Stage("plan")
		run.Stage("apply")
		run.Log("Apply complete!")
		return []byte(state), err
	}
	t.Cleanup(func() { arenaApply = old })
	return &configs
}

const testArenaState = `{"values":{"root_module":{"resources":[{"address":"aws_subnet.app_subnet","values":{"id":"subnet-1"}}]}}}`

// queueArenaRun saves the solved canvas on the case and presses Run.
func queueArenaRun(t *testing.T, token, slug, canvas string) (attemptID, runID string) {
	t.Helper()
	w := arenaDo(t, "POST", "/api/arena/cases/"+slug+"/attempts", token, "")
	if w.Code != http.StatusCreated && w.Code != http.StatusOK {
		t.Fatalf("start: %d %s", w.Code, w.Body.String())
	}
	console := decodeArena[arenaConsole](t, w, w.Code)
	base := "/api/arena/attempts/" + console.Attempt.ID
	saved := decodeArena[struct {
		CanvasVersion int `json:"canvas_version"`
	}](t, arenaDo(t, "PUT", base+"/canvas", token, saveBody(canvas, console.Attempt.CanvasVersion)), http.StatusOK)
	queued := decodeArena[struct {
		RunID string `json:"run_id"`
	}](t, arenaDo(t, "POST", base+"/run", token, versionBody(saved.CanvasVersion)), http.StatusAccepted)
	return console.Attempt.ID, queued.RunID
}

func versionBody(v int) string { return `{"version": ` + itoa(v) + `}` }

func workArenaRun(t *testing.T) {
	t.Helper()
	job, ok, err := claimArenaRun()
	if err != nil || !ok {
		t.Fatalf("claim: %v %v", ok, err)
	}
	doArenaRun(context.Background(), job)
}

type runView struct {
	Status string          `json:"status"`
	Events []arenaRunEvent `json:"events"`
}

func readArenaRun(t *testing.T, token, runID string) (runView, arenaResult) {
	t.Helper()
	view := decodeArena[runView](t, arenaDo(t, "GET", "/api/arena/runs/"+runID, token, ""), http.StatusOK)
	last := view.Events[len(view.Events)-1]
	var result arenaResult
	if last.Type == arenaEventResult {
		unmarshalInto(t, last.Data, &result)
	}
	return view, result
}

func setupArenaRuns(t *testing.T) (token string) {
	t.Helper()
	withTestDB(t)
	withFakeArenaEngine(t)
	root := t.TempDir()
	writePlayCase(t, root, "playable", 1, "Playable")
	importFolder(t, root)
	return verifiedPlayer(t, "u1")
}

func TestArenaRunPass(t *testing.T) {
	token := setupArenaRuns(t)
	configs := fakeArenaSandbox(t, testArenaState, nil)
	attempt, runID := queueArenaRun(t, token, "playable", testSolvedCanvas)

	// One run at a time.
	expectArenaError(t, arenaDo(t, "POST", "/api/arena/attempts/"+attempt+"/run", token, versionBody(2)),
		http.StatusConflict, codeRunInProgress)

	workArenaRun(t)
	view, result := readArenaRun(t, token, runID)
	if view.Status != arenaRunPassed || result.Passed != 2 || result.Total != 2 {
		t.Fatalf("run: %+v %+v", view, result)
	}
	// The only live case is the case of the day.
	if result.PointsGained != 100+arenaDailyBonus() || len(result.Awards) != 2 || result.Streak != 1 {
		t.Fatalf("awards: %+v", result)
	}
	if result.SeasonPoints != (arenaChange{Before: 0, After: result.PointsGained}) {
		t.Fatalf("season: %+v", result.SeasonPoints)
	}
	if cfg := (*configs)[0]; !strings.Contains(cfg, `provider "aws"`) || !strings.Contains(cfg, `resource "aws_subnet"`) {
		t.Fatalf("config: %s", cfg)
	}
	var stages []string
	for _, e := range view.Events {
		stages = append(stages, e.Type)
	}
	if got := strings.Join(stages, " "); got != "stage stage stage stage check check result" {
		t.Fatalf("events: %s", got)
	}
	later := decodeArena[runView](t, arenaDo(t, "GET", "/api/arena/runs/"+runID+"?after=5", token, ""), http.StatusOK)
	if len(later.Events) != len(view.Events)-5 {
		t.Fatalf("after: %+v", later)
	}
	expectArenaError(t, arenaDo(t, "GET", "/api/arena/runs/"+runID, verifiedPlayer(t, "u2"), ""), http.StatusNotFound, "")

	console := decodeArena[arenaConsole](t, arenaDo(t, "GET", "/api/arena/attempts/"+attempt, token, ""), http.StatusOK)
	if console.Attempt.Status != arenaAttemptSolved || console.Attempt.Runs != 1 || !console.Closed {
		t.Fatalf("attempt: %+v", console.Attempt)
	}

	// A replay pays nothing more the same day.
	_, again := queueArenaRun(t, token, "playable", testSolvedCanvas)
	workArenaRun(t)
	if _, result := readArenaRun(t, token, again); result.Status != arenaRunPassed || result.PointsGained != 0 {
		t.Fatalf("replay: %+v", result)
	}
	players, corrected, err := arenaRecount()
	if err != nil || players != 1 || corrected != 0 {
		t.Fatalf("recount: %d %d %v", players, corrected, err)
	}
}

func TestArenaRunFailures(t *testing.T) {
	token := setupArenaRuns(t)

	fakeArenaSandbox(t, "", &runner.ArenaDesignError{Stage: "apply", Message: "InvalidSubnet.Range"})
	_, runID := queueArenaRun(t, token, "playable", testSolvedCanvas)
	workArenaRun(t)
	view, result := readArenaRun(t, token, runID)
	if view.Status != arenaRunFailed || result.PointsGained != 0 || !strings.Contains(result.Message, "InvalidSubnet.Range") {
		t.Fatalf("design error: %+v %+v", view.Status, result)
	}

	// The sandbox not working is not the player's fault.
	fakeArenaSandbox(t, "", errors.New("connection refused"))
	_, runID = queueArenaRun(t, token, "playable", testSolvedCanvas)
	workArenaRun(t)
	view, result = readArenaRun(t, token, runID)
	if view.Status != arenaRunError || result.Message == "" || strings.Contains(result.Message, "refused") {
		t.Fatalf("sandbox down: %+v %+v", view.Status, result)
	}
	var seconds, runs int
	if err := db.QueryRow("SELECT seconds_used FROM arena_runs WHERE id = ?", runID).Scan(&seconds); err != nil || seconds != 0 {
		t.Fatalf("seconds: %d %v", seconds, err)
	}
	if err := db.QueryRow("SELECT runs FROM arena_attempts WHERE user_id = 'u1'").Scan(&runs); err != nil || runs != 1 {
		t.Fatalf("an errored run was counted: %d %v", runs, err)
	}

	// A run whose worker died is ended.
	fakeArenaSandbox(t, testArenaState, nil)
	_, runID = queueArenaRun(t, token, "playable", testSolvedCanvas)
	if _, ok, err := claimArenaRun(); !ok || err != nil {
		t.Fatal(ok, err)
	}
	advanceArenaClock(t, time.Hour)
	reapArenaRuns()
	if view, _ := readArenaRun(t, token, runID); view.Status != arenaRunError {
		t.Fatalf("stale run: %s", view.Status)
	}
}

func advanceArenaClock(t *testing.T, by time.Duration) {
	t.Helper()
	old := arenaNow
	arenaNow = func() time.Time { return old().Add(by) }
	t.Cleanup(func() { arenaNow = old })
}

func TestArenaRunPlanLimits(t *testing.T) {
	token := setupArenaRuns(t)
	fakeArenaSandbox(t, testArenaState, nil)
	t.Setenv("PLAN_ENFORCEMENT", "true")
	attempt := decodeArena[arenaConsole](t, arenaDo(t, "POST", "/api/arena/cases/playable/attempts", token, ""), http.StatusCreated).Attempt.ID
	press := "/api/arena/attempts/" + attempt + "/run"

	// Not one of the free plan's hosted cases.
	expectArenaError(t, arenaDo(t, "POST", press, token, versionBody(1)), http.StatusPaymentRequired, codePlanRequired)

	if _, err := db.Exec("UPDATE arena_cases SET hosted_free = TRUE"); err != nil {
		t.Fatal(err)
	}
	t.Setenv("ARENA_HOSTED_MINUTES", "1")
	runID := decodeArena[struct {
		RunID string `json:"run_id"`
	}](t, arenaDo(t, "POST", press, token, versionBody(1)), http.StatusAccepted).RunID
	workArenaRun(t)
	_, result := readArenaRun(t, token, runID)
	if result.Hosted == nil || result.Hosted.MinutesLeft != 0 {
		t.Fatalf("hosted: %+v", result.Hosted)
	}
	expectArenaError(t, arenaDo(t, "POST", press, token, versionBody(1)), http.StatusPaymentRequired, codeHostedTimeUsed)

	// Next week it is back.
	advanceArenaClock(t, 7*24*time.Hour)
	t.Setenv("ARENA_RUNS_PER_DAY", "0")
	if w := arenaDo(t, "POST", press, token, versionBody(1)); w.Code != http.StatusAccepted {
		t.Fatalf("after the reset: %d %s", w.Code, w.Body.String())
	}
}

func TestArenaStreakAndWeek(t *testing.T) {
	withTestDB(t)
	day := time.Date(2026, 12, 22, 23, 0, 0, 0, time.UTC) // a Tuesday
	if got := arenaWeekStart(day); got.Format(arenaDayLayout) != "2026-12-21" {
		t.Fatalf("week: %v", got)
	}
	if got := arenaWeekStart(time.Date(2026, 12, 27, 0, 0, 0, 0, time.UTC)); got.Format(arenaDayLayout) != "2026-12-21" {
		t.Fatalf("sunday: %v", got)
	}

	var bonuses int
	pass := func(at time.Time) []arenaAward {
		t.Helper()
		tx, err := db.Begin()
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = tx.Rollback() }()
		if err := arenaEnsurePlayer(tx, "u1", at); err != nil {
			t.Fatal(err)
		}
		awards, err := arenaPassTx(tx, "u1", "case-a", false, at)
		if err != nil {
			t.Fatal(err)
		}
		if err := tx.Commit(); err != nil {
			t.Fatal(err)
		}
		bonuses += len(awards)
		return awards
	}
	for i := range 7 {
		awards := pass(day.AddDate(0, 0, i))
		if (i == 6) != (len(awards) == 1) {
			t.Fatalf("day %d: %+v", i+1, awards)
		}
		pass(day.AddDate(0, 0, i).Add(time.Minute)) // twice a day counts once
	}
	var current, best, total int
	read := func() {
		if err := db.QueryRow("SELECT streak_current, streak_best, points_total FROM arena_players WHERE user_id = 'u1'").
			Scan(&current, &best, &total); err != nil {
			t.Fatal(err)
		}
	}
	if read(); current != 7 || best != 7 || total != arenaStreakBonus() || bonuses != 1 {
		t.Fatalf("after a week: %d %d %d %d", current, best, total, bonuses)
	}
	if arenaStreakNow(current, "2026-12-28", day.AddDate(0, 0, 8)) != 0 {
		t.Fatal("a missed day kept the streak")
	}
	pass(day.AddDate(0, 0, 9))
	if read(); current != 1 || best != 7 {
		t.Fatalf("after a gap: %d %d", current, best)
	}
}

func itoa(n int) string { return strconv.Itoa(n) }

func unmarshalInto(t *testing.T, raw []byte, dst any) {
	t.Helper()
	if err := json.Unmarshal(raw, dst); err != nil {
		t.Fatal(err)
	}
}

// Terraform's output is read through add: if add waits for the database, the
// output is not read and a command that succeeded is reported as failed.
func TestArenaLogRelayTakesLinesWhileTheDatabaseIsBusy(t *testing.T) {
	setupArenaRuns(t)
	db.SetMaxOpenConns(1) // as in production SQLite
	busy, err := db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	relay := &arenaLogRelay{runID: "arun_busy"}
	relay.add("first")
	flushed := make(chan struct{})
	go func() {
		defer close(flushed)
		relay.flush()
	}()
	time.Sleep(100 * time.Millisecond) // the flush is now waiting for the connection

	added := make(chan struct{})
	go func() {
		defer close(added)
		relay.add("second")
	}()
	select {
	case <-added:
	case <-time.After(time.Second):
		t.Error("add waited for the database")
	}
	if err := busy.Rollback(); err != nil {
		t.Fatal(err)
	}
	<-flushed
	<-added
}

// The terminal is told before it builds, not when it sends the result.
func TestArenaBundleRefusedWhileARunIsGoing(t *testing.T) {
	token := setupArenaRuns(t)
	fakeArenaSandbox(t, testArenaState, nil)
	queueArenaRun(t, token, "playable", testSolvedCanvas)
	bundle := func() *httptest.ResponseRecorder {
		return arenaDo(t, "GET", "/api/arena/cases/playable/bundle", token, "")
	}

	expectArenaError(t, bundle(), http.StatusConflict, codeRunInProgress)
	workArenaRun(t)
	if w := bundle(); w.Code != http.StatusOK {
		t.Fatalf("after the run: %d %s", w.Code, w.Body.String())
	}
}

// A console that does not know its attempt has passed is told so by code.
func TestArenaClosedAttemptRefusalHasACode(t *testing.T) {
	token := setupArenaRuns(t)
	fakeArenaSandbox(t, testArenaState, nil)
	attempt, _ := queueArenaRun(t, token, "playable", testSolvedCanvas)
	workArenaRun(t)

	expectArenaError(t, arenaDo(t, "POST", "/api/arena/attempts/"+attempt+"/reset", token, ""),
		http.StatusConflict, codeAttemptClosed)
}
