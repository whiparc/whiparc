package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"slices"
	"time"

	pb "api/checkspb"
)

// Attempts: the console's API. A player starts or resumes an attempt on a case,
// saves the canvas as they change it, and asks Validate what the graph and
// policy checks make of it. Every route runs behind AuthMiddleware and serves
// only the caller's own attempts.
//
//	POST /api/arena/cases/{slug}/attempts   start or resume, the whole console
//	GET  /api/arena/attempts/{id}           the same, on reload
//	PUT  /api/arena/attempts/{id}/canvas    {canvas, version}
//	POST /api/arena/attempts/{id}/validate  {version}
//	POST /api/arena/attempts/{id}/reset     back to the case's starting canvas

const (
	arenaAttemptActive    = "active"
	arenaAttemptSolved    = "solved"
	arenaAttemptAbandoned = "abandoned"

	arenaModeValidate = "validate"
	arenaModeRun      = "run"

	arenaCheckPass    = "pass"
	arenaCheckFail    = "fail"
	arenaCheckPending = "pending"
)

// arenaValidateLimiter caps Validate per player: it is the one call that costs
// the check engine work.
var arenaValidateLimiter = NewRateLimiter(30, time.Minute, 30)

// arenaPlayCase is everything about a case that grading needs. It holds the
// checks' rules and is never written to a response as it is.
type arenaPlayCase struct {
	arenaCaseDetail
	checks []arenaCheck
	seed   arenaCanvas
}

var errArenaNotPlayable = errors.New("the case has no checks or a canvas the Arena cannot read")

type arenaAttempt struct {
	ID            string      `json:"id"`
	Status        string      `json:"status"`
	CaseVersion   int         `json:"case_version"`
	Canvas        arenaCanvas `json:"canvas"`
	CanvasVersion int         `json:"canvas_version"`
	Validates     int         `json:"validates"`
	Runs          int         `json:"runs"`

	userID string
	caseID string
}

type arenaCheckOutcome struct {
	arenaCheckInfo
	// Status is pass, fail, or pending for a live check that has not run.
	Status string `json:"status"`
	Detail string `json:"detail,omitempty"`
}

type arenaCheckReport struct {
	Mode          string              `json:"mode"`
	CanvasVersion int                 `json:"canvas_version"`
	Engine        string              `json:"engine"`
	Passed        int                 `json:"passed"`
	Total         int                 `json:"total"`
	Results       []arenaCheckOutcome `json:"results"`
}

// arenaConsole is the whole console in one response.
type arenaConsole struct {
	Attempt arenaAttempt `json:"attempt"`
	Case    struct {
		arenaCaseSummary
		arenaWorkspace
	} `json:"case"`
	// Closed: the player has already solved this case, so a pass pays nothing.
	Closed     bool              `json:"closed"`
	Rules      arenaRules        `json:"rules"`
	Checks     []arenaCheckInfo  `json:"checks"`
	LastResult *arenaCheckReport `json:"last_result"`
	// Hints is what this case offers and what the player has already read.
	Hints arenaHintState `json:"hints"`
	// Terraform is the canvas compiled, read only. TerraformError says why there
	// is none.
	Terraform      string `json:"terraform"`
	TerraformError string `json:"terraform_error,omitempty"`
}

func registerArenaAttemptRoutes(mux *http.ServeMux) {
	handle := func(pattern string, h http.HandlerFunc) { mux.Handle(pattern, AuthMiddleware(h)) }
	handle("POST /api/arena/cases/{slug}/attempts", handleStartArenaAttempt)
	handle("GET /api/arena/attempts/{id}", handleGetArenaAttempt)
	handle("PUT /api/arena/attempts/{id}/canvas", handleSaveArenaCanvas)
	handle("POST /api/arena/attempts/{id}/validate", handleValidateArenaAttempt)
	handle("POST /api/arena/attempts/{id}/reset", handleResetArenaAttempt)
	handle("POST /api/arena/attempts/{id}/hints", handleArenaHint)
}

/* ------------------------------------------------------------------ reading */

// arenaOpenCase returns the case's id if it is live and open to the player, and
// whether they have solved it. It answers the request itself otherwise.
func arenaOpenCase(w http.ResponseWriter, r *http.Request, userID, slug string) (caseID string, solved, ok bool) {
	cases, err := listLiveArenaCases()
	if err != nil {
		writeArenaCaseError(w, r, err)
		return "", false, false
	}
	done, err := solvedArenaCases(userID)
	if err != nil {
		writeArenaCaseError(w, r, err)
		return "", false, false
	}
	markArenaProgress(cases, done)
	i := slices.IndexFunc(cases, func(c arenaCaseSummary) bool { return c.Slug == slug })
	if i < 0 {
		writeArenaCaseError(w, r, sql.ErrNoRows)
		return "", false, false
	}
	if cases[i].Status == arenaProgressLocked {
		writeError(w, http.StatusForbidden, codeCaseLocked, "This case is still locked.",
			map[string]any{"unlocks_after": arenaUnlocksAfter(cases, i)})
		return "", false, false
	}
	return cases[i].id, cases[i].Status == arenaProgressSolved, true
}

func loadArenaPlayCase(caseID string) (arenaPlayCase, error) {
	var pc arenaPlayCase
	var slug, checks string
	if err := db.QueryRow("SELECT slug, checks_json FROM arena_cases WHERE id = ? AND status = ?", caseID, arenaStatusLive).
		Scan(&slug, &checks); err != nil {
		return pc, err
	}
	detail, err := loadLiveArenaCase(slug)
	if err != nil {
		return pc, err
	}
	pc.arenaCaseDetail = detail
	pc.id = caseID
	if err := json.Unmarshal([]byte(checks), &pc.checks); err != nil {
		return pc, err
	}
	seed, err := parseArenaCanvas(pc.SeedCanvas)
	if err != nil || len(pc.checks) == 0 {
		return pc, errArenaNotPlayable
	}
	pc.seed = seed
	return pc, nil
}

const arenaAttemptColumns = "id, user_id, case_id, case_version, status, canvas_json, canvas_version, validates, runs"

func scanArenaAttempt(row interface{ Scan(...any) error }) (arenaAttempt, error) {
	var a arenaAttempt
	var canvas string
	if err := row.Scan(&a.ID, &a.userID, &a.caseID, &a.CaseVersion, &a.Status, &canvas, &a.CanvasVersion, &a.Validates, &a.Runs); err != nil {
		return a, err
	}
	var err error
	a.Canvas, err = parseArenaCanvas([]byte(canvas))
	return a, err
}

// ownArenaAttempt reads the caller's attempt. Someone else's is not found.
func ownArenaAttempt(w http.ResponseWriter, r *http.Request) (arenaAttempt, arenaPlayCase, bool) {
	user, _ := GetUserFromContext(r)
	a, err := scanArenaAttempt(db.QueryRow("SELECT "+arenaAttemptColumns+" FROM arena_attempts WHERE id = ? AND user_id = ? AND status <> ?",
		r.PathValue("id"), user.ID, arenaAttemptAbandoned))
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, codeAttemptNotFound, "Attempt not found", nil)
		return a, arenaPlayCase{}, false
	}
	if err != nil {
		writeArenaAttemptError(w, "load attempt", err)
		return a, arenaPlayCase{}, false
	}
	pc, err := loadArenaPlayCase(a.caseID)
	if err != nil {
		writeArenaAttemptError(w, "load the attempt's case", err)
		return a, pc, false
	}
	return a, pc, true
}

func writeArenaAttemptError(w http.ResponseWriter, what string, err error) {
	var bad arenaCanvasError
	switch {
	case errors.Is(err, errArenaNotPlayable):
		writeError(w, http.StatusConflict, codeCaseNotPlayable, "This case cannot be played yet.", nil)
	case errors.Is(err, sql.ErrNoRows):
		writeError(w, http.StatusNotFound, codeCaseNotFound, "Case not found", nil)
	case errors.As(err, &bad):
		writeError(w, http.StatusUnprocessableEntity, codeCanvasInvalid, bad.msg, nil)
	default:
		log.Printf("[ARENA] %s: %v", what, err)
		writeError(w, http.StatusInternalServerError, codeInternal, "Something went wrong. Please try again.", nil)
	}
}

// canvasJSON is the attempt's canvas as it is stored.
func (a arenaAttempt) canvasJSON() (string, error) {
	raw, err := json.Marshal(a.Canvas)
	return string(raw), err
}

// lastArenaReport is the newest result for the canvas as it now is, or nil: a
// result for an earlier canvas says nothing about this one.
func lastArenaReport(attemptID string, canvasVersion int) (*arenaCheckReport, error) {
	var report arenaCheckReport
	var results string
	err := db.QueryRow(`SELECT mode, canvas_version, engine_version, results_json, passed, total FROM arena_check_results
		WHERE attempt_id = ? AND canvas_version = ? ORDER BY created_at DESC, id DESC LIMIT 1`, attemptID, canvasVersion).
		Scan(&report.Mode, &report.CanvasVersion, &report.Engine, &results, &report.Passed, &report.Total)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &report, json.Unmarshal([]byte(results), &report.Results)
}

func arenaTerraform(c arenaCanvas) (hcl, problem string) {
	compiled, err := compileArenaCanvas(c)
	if err != nil {
		return "", err.Error()
	}
	return arenaHCL(compiled.Resources, ""), ""
}

func writeArenaConsole(w http.ResponseWriter, r *http.Request, status int, a arenaAttempt, pc arenaPlayCase) {
	solved, err := solvedArenaCases(a.userID)
	if err != nil {
		writeArenaAttemptError(w, "solved cases", err)
		return
	}
	last, err := lastArenaReport(a.ID, a.CanvasVersion)
	if err != nil {
		writeArenaAttemptError(w, "last result", err)
		return
	}
	out := arenaConsole{
		Attempt:    a,
		Closed:     solved[a.caseID],
		Rules:      pc.Rules,
		Checks:     arenaCheckInfos(pc.checks),
		LastResult: last,
	}
	if out.Hints, err = arenaHintsFor(a.userID, a.caseID); err != nil {
		writeArenaAttemptError(w, "hints", err)
		return
	}
	out.Case.arenaCaseSummary = pc.arenaCaseSummary
	out.Case.arenaWorkspace = pc.Workspace
	out.Terraform, out.TerraformError = arenaTerraform(a.Canvas)
	writeArenaJSON(w, r, status, out)
}

/* ------------------------------------------------------------------ writing */

func seedArenaCanvasJSON(pc arenaPlayCase) (string, error) {
	raw, err := json.Marshal(pc.seed)
	return string(raw), err
}

// startArenaAttempt returns the player's active attempt on the case, creating
// one from the seed canvas if there is none. An attempt on an earlier version of
// the case keeps its canvas when the case's rules still accept it.
func startArenaAttempt(userID string, pc arenaPlayCase) (arenaAttempt, bool, error) {
	read := func() (arenaAttempt, error) {
		return scanArenaAttempt(db.QueryRow("SELECT "+arenaAttemptColumns+" FROM arena_attempts WHERE user_id = ? AND case_id = ? AND status = ?",
			userID, pc.id, arenaAttemptActive))
	}
	seed, err := seedArenaCanvasJSON(pc)
	if err != nil {
		return arenaAttempt{}, false, err
	}
	now := arenaStamp(arenaNow())

	var canvasError arenaCanvasError
	a, err := read()
	switch {
	case err == nil, errors.As(err, &canvasError):
		unreadable := err != nil
		if !unreadable && a.CaseVersion == pc.Version {
			return a, false, nil
		}
		if !unreadable && checkArenaRules(a.Canvas, pc.seed, pc.Rules) == nil {
			_, err = db.Exec("UPDATE arena_attempts SET case_version = ?, updated_at = ? WHERE id = ?", pc.Version, now, a.ID)
		} else {
			_, err = db.Exec(`UPDATE arena_attempts SET case_version = ?, canvas_json = ?, canvas_version = canvas_version + 1,
				updated_at = ? WHERE user_id = ? AND case_id = ? AND status = ?`, pc.Version, seed, now, userID, pc.id, arenaAttemptActive)
		}
		if err != nil {
			return a, false, err
		}
		a, err = read()
		return a, false, err
	case !errors.Is(err, sql.ErrNoRows):
		return a, false, err
	}

	_, err = db.Exec(`INSERT INTO arena_attempts (id, user_id, case_id, case_version, status, canvas_json, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		"att_"+generateRandomHex(12), userID, pc.id, pc.Version, arenaAttemptActive, seed, now, now)
	// Two tabs starting at once: the loser reads the winner's attempt.
	if err != nil && !isUniqueViolation(err) {
		return arenaAttempt{}, false, err
	}
	created := err == nil
	a, err = read()
	return a, created, err
}

func handleStartArenaAttempt(w http.ResponseWriter, r *http.Request) {
	user, _ := GetUserFromContext(r)
	caseID, _, ok := arenaOpenCase(w, r, user.ID, r.PathValue("slug"))
	if !ok {
		return
	}
	pc, err := loadArenaPlayCase(caseID)
	if err != nil {
		writeArenaAttemptError(w, "load case to start", err)
		return
	}
	a, created, err := startArenaAttempt(user.ID, pc)
	if err != nil {
		writeArenaAttemptError(w, "start attempt", err)
		return
	}
	status := http.StatusOK
	if created {
		status = http.StatusCreated
	}
	writeArenaConsole(w, r, status, a, pc)
}

func handleGetArenaAttempt(w http.ResponseWriter, r *http.Request) {
	a, pc, ok := ownArenaAttempt(w, r)
	if ok {
		writeArenaConsole(w, r, http.StatusOK, a, pc)
	}
}

// decodeArenaBody reads one JSON object of at most limit bytes into dst.
func decodeArenaBody(w http.ResponseWriter, r *http.Request, limit int64, dst any) bool {
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, limit))
	dec.DisallowUnknownFields()
	err := dec.Decode(dst)
	if err == nil {
		if err = dec.Decode(&struct{}{}); err == io.EOF {
			return true
		}
		err = errors.New("unexpected data after the JSON object")
	}
	var tooBig *http.MaxBytesError
	if errors.As(err, &tooBig) {
		writeError(w, http.StatusRequestEntityTooLarge, "", "Request body is too large", nil)
		return false
	}
	writeError(w, http.StatusBadRequest, "", "The request body is not what this endpoint takes.", nil)
	return false
}

func writeArenaConflict(w http.ResponseWriter, current int) {
	writeError(w, http.StatusConflict, codeCanvasConflict, "The canvas was saved somewhere else. Reload to see it.",
		map[string]any{"canvas_version": current})
}

// handleSaveArenaCanvas is the autosave. The version is the one the client last
// saw; a save over a newer one is refused.
func handleSaveArenaCanvas(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Canvas  json.RawMessage `json:"canvas"`
		Version int             `json:"version"`
	}
	a, pc, ok := ownArenaAttempt(w, r)
	if !ok || !decodeArenaBody(w, r, arenaMaxCanvasBody+1<<10, &in) {
		return
	}
	if a.Status != arenaAttemptActive {
		writeError(w, http.StatusConflict, codeAttemptClosed, "This attempt is closed.", nil)
		return
	}
	canvas, err := parseArenaCanvas(in.Canvas)
	if err == nil {
		err = checkArenaRules(canvas, pc.seed, pc.Rules)
	}
	if err != nil {
		writeArenaAttemptError(w, "check canvas", err)
		return
	}
	raw, err := json.Marshal(canvas)
	if err != nil {
		writeArenaAttemptError(w, "encode canvas", err)
		return
	}
	res, err := db.Exec(`UPDATE arena_attempts SET canvas_json = ?, canvas_version = canvas_version + 1, updated_at = ?
		WHERE id = ? AND canvas_version = ? AND status = ?`, string(raw), arenaStamp(arenaNow()), a.ID, in.Version, arenaAttemptActive)
	if err != nil {
		writeArenaAttemptError(w, "save canvas", err)
		return
	}
	if n, err := res.RowsAffected(); err != nil || n == 0 {
		writeArenaConflict(w, a.CanvasVersion)
		return
	}
	hcl, problem := arenaTerraform(canvas)
	writeJSONStatus(w, http.StatusOK, map[string]any{
		"canvas_version": in.Version + 1, "terraform": hcl, "terraform_error": problem,
	})
}

func handleResetArenaAttempt(w http.ResponseWriter, r *http.Request) {
	a, pc, ok := ownArenaAttempt(w, r)
	if !ok {
		return
	}
	if a.Status != arenaAttemptActive {
		writeError(w, http.StatusConflict, codeAttemptClosed, "This attempt is closed.", nil)
		return
	}
	seed, err := seedArenaCanvasJSON(pc)
	if err == nil {
		_, err = db.Exec(`UPDATE arena_attempts SET canvas_json = ?, case_version = ?, canvas_version = canvas_version + 1,
			updated_at = ? WHERE id = ? AND status = ?`, seed, pc.Version, arenaStamp(arenaNow()), a.ID, arenaAttemptActive)
	}
	if err != nil {
		writeArenaAttemptError(w, "reset attempt", err)
		return
	}
	a.Canvas, a.CaseVersion, a.CanvasVersion = pc.seed, pc.Version, a.CanvasVersion+1
	writeArenaConsole(w, r, http.StatusOK, a, pc)
}

/* ------------------------------------------------------------------ grading */

// gradeArenaCanvas has the engine grade a compiled canvas. probes is nil outside
// a Run.
func gradeArenaCanvas(r *http.Request, timeout time.Duration, mode pb.Mode, pc arenaPlayCase,
	compiled arenaCompiled, probes map[string]any) (arenaCheckReport, error) {
	report := arenaCheckReport{Mode: arenaModeValidate, Results: []arenaCheckOutcome{}}
	if mode == pb.Mode_MODE_RUN {
		report.Mode = arenaModeRun
	}
	req := &pb.EvaluateRequest{CaseSlug: pc.Slug, CaseVersion: int32(pc.Version), Mode: mode}
	for _, part := range []struct {
		dst *string
		v   any
	}{
		{&req.ChecksJson, pc.checks},
		{&req.GraphJson, compiled.Graph},
		{&req.ResourcesJson, compiled.Resources},
		{&req.ProbesJson, probes},
	} {
		raw, err := json.Marshal(part.v)
		if err != nil {
			return report, err
		}
		*part.dst = string(raw)
	}
	if probes == nil {
		req.ProbesJson = ""
	}

	res, err := arenaEvaluate(r.Context(), timeout, req)
	if err != nil {
		return report, err
	}
	byID := map[string]*pb.CheckResult{}
	for _, result := range res.Results {
		byID[result.Id] = result
	}
	report.Engine = res.Engine
	// The case decides what is listed. A check the engine did not answer is not
	// passed.
	for _, check := range arenaCheckInfos(pc.checks) {
		out := arenaCheckOutcome{arenaCheckInfo: check, Status: arenaCheckPending}
		switch result := byID[check.ID]; {
		case result == nil:
			return report, errors.New("the check engine left a check out")
		case result.Evaluated && result.Pass:
			out.Status, out.Detail = arenaCheckPass, result.Detail
			report.Passed++
		case result.Evaluated:
			out.Status, out.Detail = arenaCheckFail, result.Detail
		}
		report.Results = append(report.Results, out)
	}
	report.Total = len(report.Results)
	return report, nil
}

// saveArenaReport stores a result and counts it on the attempt.
func saveArenaReport(tx *dbTx, a arenaAttempt, report arenaCheckReport, runID any, at time.Time) error {
	results, err := json.Marshal(report.Results)
	if err != nil {
		return err
	}
	if _, err := tx.Exec(`INSERT INTO arena_check_results
		(id, attempt_id, user_id, mode, run_id, canvas_version, engine_version, results_json, passed, total, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		"chk_"+generateRandomHex(12), a.ID, a.userID, report.Mode, runID, report.CanvasVersion, report.Engine,
		string(results), report.Passed, report.Total, arenaStamp(at)); err != nil {
		return err
	}
	if report.Mode == arenaModeValidate {
		_, err = tx.Exec("UPDATE arena_attempts SET validates = validates + 1, updated_at = ? WHERE id = ?", arenaStamp(at), a.ID)
	}
	return err
}

// handleValidateArenaAttempt grades the saved canvas. Nothing is saved when the
// engine cannot answer.
func handleValidateArenaAttempt(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Version int `json:"version"`
	}
	a, pc, ok := ownArenaAttempt(w, r)
	if !ok || !decodeArenaBody(w, r, 1<<10, &in) {
		return
	}
	if !arenaValidateLimiter.Allow(a.userID) {
		writeError(w, http.StatusTooManyRequests, "", "Too many checks at once. Please wait a moment.", nil)
		return
	}
	if in.Version != a.CanvasVersion {
		writeArenaConflict(w, a.CanvasVersion)
		return
	}
	compiled, err := compileArenaCanvas(a.Canvas)
	if err != nil {
		writeArenaAttemptError(w, "compile canvas", err)
		return
	}
	report, err := gradeArenaCanvas(r, arenaValidateTimeout, pb.Mode_MODE_VALIDATE, pc, compiled, nil)
	if err != nil {
		log.Printf("[ARENA] validate %s: %v", a.ID, err)
		writeError(w, http.StatusServiceUnavailable, codeChecksBusy, "Checks are busy. Please try again.", nil)
		return
	}
	report.CanvasVersion = a.CanvasVersion

	tx, err := db.Begin()
	if err == nil {
		defer func() { _ = tx.Rollback() }()
		if err = saveArenaReport(tx, a, report, nil, arenaNow()); err == nil {
			err = tx.Commit()
		}
	}
	if err != nil {
		writeArenaAttemptError(w, "save result", err)
		return
	}
	writeJSONStatus(w, http.StatusOK, map[string]any{"result": report, "validates": a.Validates + 1})
}
