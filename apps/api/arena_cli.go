package main

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strings"
	"time"

	pb "api/checkspb"
)

// The CLI. Pairing is a device code: the CLI asks for one, the player approves
// it on the website, and the CLI collects a token that reaches only the CLI
// routes below: the player's own progress, a case bundle and its grading.
//
//	POST /api/arena/cli/device-code {machine, os}
//	GET  /api/arena/cli/device?code=      what is asking, for the approve screen
//	POST /api/arena/cli/approve {code}
//	POST /api/arena/cli/token {device_code}
//	GET  /api/arena/cli/me                 the player's progress, for the CLI's lists
//	DELETE /api/arena/cli/session          sign this pairing out
//	GET  /api/arena/cases/{slug}/bundle
//	POST /api/arena/attempts/{id}/local-results {canvas_version, state}
//
// The website's Run on the player's machine is in arena_local.go.
//
// The CLI applies on the player's machine and sends the Terraform state; the
// grading is done here, so check files never leave the server. A player can edit
// their own state, so these solves are marked as CLI solves.

const (
	arenaCLIScope    = "arena-cli"
	arenaDeviceFor   = 10 * time.Minute
	arenaCLITokenFor = 30 * 24 * time.Hour
	arenaStateMax    = 1 << 20
)

var arenaDeviceLimiter = NewRateLimiter(10, time.Minute, 10)

func registerArenaCLIRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/arena/cli/device-code", enableCORS(handleArenaDeviceCode))
	mux.HandleFunc("POST /api/arena/cli/token", enableCORS(handleArenaDeviceToken))
	mux.Handle("GET /api/arena/cli/device", AuthMiddleware(http.HandlerFunc(handleArenaDevice)))
	mux.Handle("POST /api/arena/cli/approve", AuthMiddleware(http.HandlerFunc(handleArenaDeviceApprove)))
	registerArenaLocalRoutes(mux)
	mux.Handle("GET /api/arena/cli/me", arenaCLIAuth(handleArenaCLIMe))
	mux.Handle("DELETE /api/arena/cli/session", arenaCLIAuth(handleArenaCLISignOut))
	mux.Handle("GET /api/arena/cases/{slug}/bundle", arenaCLIAuth(handleArenaBundle))
	mux.Handle("POST /api/arena/attempts/{id}/local-results", arenaCLIAuth(handleArenaLocalResults))
}

// arenaCLIAuth takes the CLI's token, or a signed-in player's.
func arenaCLIAuth(next http.HandlerFunc) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		claims, err := verifyScopedToken(requestToken(r))
		if err != nil || (claims.Scope != "" && claims.Scope != arenaCLIScope) {
			writeError(w, http.StatusUnauthorized, codeAuthRequired, "Sign in with: whiparc arena login", nil)
			return
		}
		var one int
		if err := db.QueryRow("SELECT 1 FROM users WHERE id = ?", claims.ID).Scan(&one); err != nil {
			writeError(w, http.StatusUnauthorized, codeSessionExpired, "Sign in with: whiparc arena login", nil)
			return
		}
		noteSession(claims, r.UserAgent())
		next(w, r.WithContext(withUser(r.Context(), claims)))
	})
}

// handleArenaCLISignOut ends the token the CLI is calling with, so that a copy
// of it is no use after `whiparc arena logout`. A website sign-in is refused:
// this route is not how a browser signs out.
func handleArenaCLISignOut(w http.ResponseWriter, r *http.Request) {
	user, _ := GetUserFromContext(r)
	if user.Scope != arenaCLIScope {
		writeError(w, http.StatusForbidden, "", "Only the CLI's sign-in ends here.", nil)
		return
	}
	now := arenaStamp(time.Now())
	if _, err := db.Exec(`INSERT INTO auth_sessions (id, user_id, user_agent, created_at, last_seen_at, expires_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT (id) DO UPDATE SET revoked_at = excluded.revoked_at`,
		user.Sid, user.ID, truncateRunes(r.UserAgent(), 200), now, now, user.Exp, now); err != nil {
		writeArenaAttemptError(w, "sign out the CLI", err)
		return
	}
	forgetSessionChecks()
	w.WriteHeader(http.StatusNoContent)
}

func arenaDeviceHash(code string) string {
	sum := sha256.Sum256([]byte(code))
	return hex.EncodeToString(sum[:])
}

// arenaUserCode is the code a person types: no letters that look like digits.
func arenaUserCode() (string, error) {
	const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	raw := make([]byte, 8)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	for i, b := range raw {
		raw[i] = alphabet[int(b)%len(alphabet)]
	}
	return string(raw[:4]) + "-" + string(raw[4:]), nil
}

func handleArenaDeviceCode(w http.ResponseWriter, r *http.Request) {
	if !arenaDeviceLimiter.Allow(ClientIP(r)) {
		writeError(w, http.StatusTooManyRequests, "", "Too many codes. Wait a minute.", nil)
		return
	}
	var in struct {
		Machine string `json:"machine"`
		OS      string `json:"os"`
	}
	if !decodeArenaBody(w, r, 1<<10, &in) {
		return
	}
	code, err := arenaUserCode()
	if err != nil {
		writeArenaAttemptError(w, "device code", err)
		return
	}
	device := generateRandomHex(32)
	now := arenaNow()
	if _, err := db.Exec("DELETE FROM arena_device_codes WHERE expires_at < ?", now.Unix()); err != nil {
		log.Printf("[ARENA] prune device codes: %v", err)
	}
	if _, err := db.Exec("INSERT INTO arena_device_codes (device_hash, user_code, machine, os, expires_at) VALUES (?, ?, ?, ?, ?)",
		arenaDeviceHash(device), code, cleanSingleLine(in.Machine, 60), cleanSingleLine(in.OS, 30), now.Add(arenaDeviceFor).Unix()); err != nil {
		writeArenaAttemptError(w, "save device code", err)
		return
	}
	writeArenaJSON(w, r, http.StatusOK, map[string]any{
		"device_code": device, "user_code": code, "expires_in": int(arenaDeviceFor.Seconds()), "interval": 3,
		"verify_url": arenaFrontendURL() + "/arena/cli?code=" + code,
	})
}

func handleArenaDevice(w http.ResponseWriter, r *http.Request) {
	var machine, system string
	err := db.QueryRow("SELECT machine, os FROM arena_device_codes WHERE user_code = ? AND expires_at > ? AND user_id IS NULL",
		strings.ToUpper(r.URL.Query().Get("code")), arenaNow().Unix()).Scan(&machine, &system)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "", "That code is not waiting. Start again from the CLI.", nil)
		return
	}
	if err != nil {
		writeArenaAttemptError(w, "read device code", err)
		return
	}
	writeArenaJSON(w, r, http.StatusOK, map[string]any{"machine": machine, "os": system})
}

func handleArenaDeviceApprove(w http.ResponseWriter, r *http.Request) {
	user, _ := GetUserFromContext(r)
	if !arenaDeviceLimiter.Allow("approve/" + user.ID) {
		writeError(w, http.StatusTooManyRequests, "", "Too many tries. Wait a minute.", nil)
		return
	}
	var in struct {
		Code string `json:"code"`
	}
	if !decodeArenaBody(w, r, 1<<10, &in) {
		return
	}
	res, err := db.Exec("UPDATE arena_device_codes SET user_id = ? WHERE user_code = ? AND expires_at > ? AND user_id IS NULL",
		user.ID, strings.ToUpper(strings.TrimSpace(in.Code)), arenaNow().Unix())
	if err != nil {
		writeArenaAttemptError(w, "approve device", err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, http.StatusNotFound, "", "That code is not waiting. Start again from the CLI.", nil)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func handleArenaDeviceToken(w http.ResponseWriter, r *http.Request) {
	var in struct {
		DeviceCode string `json:"device_code"`
	}
	if !decodeArenaBody(w, r, 1<<10, &in) {
		return
	}
	var userID sql.NullString
	err := db.QueryRow("SELECT user_id FROM arena_device_codes WHERE device_hash = ? AND expires_at > ?",
		arenaDeviceHash(in.DeviceCode), arenaNow().Unix()).Scan(&userID)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "", "That code has expired. Run the command again.", nil)
		return
	}
	if err != nil {
		writeArenaAttemptError(w, "read device code", err)
		return
	}
	if !userID.Valid {
		writeArenaJSON(w, r, http.StatusAccepted, map[string]any{"status": "pending"})
		return
	}
	// One code gives one token.
	res, err := db.Exec("DELETE FROM arena_device_codes WHERE device_hash = ?", arenaDeviceHash(in.DeviceCode))
	if err != nil {
		writeArenaAttemptError(w, "use device code", err)
		return
	}
	if n, _ := res.RowsAffected(); n != 1 {
		writeError(w, http.StatusNotFound, "", "That code has expired. Run the command again.", nil)
		return
	}
	var email, name string
	var verified bool
	if err := db.QueryRow("SELECT email, name, email_verified FROM users WHERE id = ?", userID.String).Scan(&email, &name, &verified); err != nil {
		writeArenaAttemptError(w, "load account", err)
		return
	}
	token, err := signToken(TokenClaims{ID: userID.String, Email: email, Name: name, EmailVerified: verified, Scope: arenaCLIScope}, arenaCLITokenFor)
	if err != nil {
		writeArenaAttemptError(w, "sign token", err)
		return
	}
	var handle sql.NullString
	_ = db.QueryRow("SELECT handle FROM arena_players WHERE user_id = ?", userID.String).Scan(&handle)
	writeArenaJSON(w, r, http.StatusOK, map[string]any{"token": token, "handle": handle.String})
}

// handleArenaCLIMe is what `whiparc today`, `top`, `open` and `status` show:
// the live cases with the player's progress on them, and what is left of the
// website's run limits. web_url is where the CLI opens a case in the browser.
func handleArenaCLIMe(w http.ResponseWriter, r *http.Request) {
	user, _ := GetUserFromContext(r)
	p, err := buildArenaProfile(user.ID)
	if err != nil {
		writeArenaAttemptError(w, "load profile", err)
		return
	}
	_, cases, err := arenaCurrentCase(user.ID)
	if err != nil {
		writeArenaAttemptError(w, "load cases", err)
		return
	}
	if err := addArenaPassRates(cases); err != nil {
		log.Printf("[ARENA] pass rates: %v", err)
	}
	now := arenaNow()
	used, err := arenaRunsToday(user.ID, now)
	if err != nil {
		writeArenaAttemptError(w, "count runs", err)
		return
	}
	writeArenaJSON(w, r, http.StatusOK, map[string]any{
		"handle": p.Handle, "plan": p.Plan, "points": p.Points, "rank": p.Rank, "solved": p.Solved,
		"streak": p.Streak.Current, "hosted": p.Hosted, "daily": p.Daily, "cases": cases,
		"runs":    map[string]any{"used": used, "limit": arenaRunsPerDay(), "resets_at": arenaDayStart(now).AddDate(0, 0, 1)},
		"web_url": arenaFrontendURL(),
	})
}

// arenaCaseOpenToPlayer refuses a Pro-only case to the free plan, on the
// player's machine as on the website.
func arenaCaseOpenToPlayer(w http.ResponseWriter, userID string, pc arenaPlayCase) bool {
	if pc.HostedFree || arenaPlan(userID) == arenaPlanPro {
		return true
	}
	writeError(w, http.StatusPaymentRequired, codePlanRequired, "This case needs Pro.", nil)
	return false
}

// handleArenaBundle is what the CLI needs to run a case here: the player's saved
// canvas as Terraform for a sandbox on their machine. No answers are in it.
func handleArenaBundle(w http.ResponseWriter, r *http.Request) {
	user, _ := GetUserFromContext(r)
	var attemptID string
	err := db.QueryRow(`SELECT a.id FROM arena_attempts a JOIN arena_cases c ON c.id = a.case_id
		WHERE a.user_id = ? AND c.slug = ? AND a.status <> ? ORDER BY a.created_at DESC LIMIT 1`,
		user.ID, r.PathValue("slug"), arenaAttemptAbandoned).Scan(&attemptID)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, codeAttemptNotFound, "Open this case on the website once, then run it here.", nil)
		return
	}
	if err != nil {
		writeArenaAttemptError(w, "find attempt", err)
		return
	}
	a, err := scanArenaAttempt(db.QueryRow("SELECT "+arenaAttemptColumns+" FROM arena_attempts WHERE id = ?", attemptID))
	if err != nil {
		writeArenaAttemptError(w, "load attempt", err)
		return
	}
	pc, err := loadArenaPlayCase(a.caseID)
	if err != nil {
		writeArenaAttemptError(w, "load case", err)
		return
	}
	if !arenaCaseOpenToPlayer(w, user.ID, pc) {
		return
	}
	// A player has one run at a time, so this one's result would be refused.
	// Say so now, before the terminal spends minutes building it.
	var going int
	if err := db.QueryRow("SELECT COUNT(*) FROM arena_runs WHERE user_id = ? AND status IN (?, ?)",
		user.ID, arenaRunQueued, arenaRunRunning).Scan(&going); err != nil {
		writeArenaAttemptError(w, "find a run", err)
		return
	}
	if going > 0 {
		writeError(w, http.StatusConflict, codeRunInProgress,
			"A run of yours is already going. Wait for it to finish, then run this again.", nil)
		return
	}
	saved, err := a.canvasJSON()
	if err != nil {
		writeArenaAttemptError(w, "read canvas", err)
		return
	}
	canvas, err := parseArenaCanvas([]byte(saved))
	if err != nil {
		writeArenaAttemptError(w, "read canvas", err)
		return
	}
	compiled, err := compileArenaCanvas(canvas)
	if err != nil {
		writeArenaAttemptError(w, "compile canvas", err)
		return
	}
	writeArenaJSON(w, r, http.StatusOK, map[string]any{
		"attempt_id": a.ID, "canvas_version": a.CanvasVersion,
		"case": map[string]any{"slug": pc.Slug, "num": pc.Num, "title": pc.Title},
		// The CLI adds its own provider block and the sandbox's image.
		"main_tf":        arenaHCL(compiled.Resources, ""),
		"needs_instance": arenaHasInstance(compiled),
	})
}

func handleArenaLocalResults(w http.ResponseWriter, r *http.Request) {
	var in struct {
		CanvasVersion int             `json:"canvas_version"`
		State         json.RawMessage `json:"state"`
	}
	a, pc, ok := ownArenaAttempt(w, r)
	if !ok || !decodeArenaBody(w, r, arenaStateMax, &in) || !arenaCaseOpenToPlayer(w, a.userID, pc) {
		return
	}
	if in.CanvasVersion != a.CanvasVersion {
		writeArenaConflict(w, a.CanvasVersion)
		return
	}
	probes, err := arenaProbes(in.State)
	if err != nil {
		writeError(w, http.StatusBadRequest, "", "state must be the output of terraform show -json.", nil)
		return
	}
	saved, err := a.canvasJSON()
	if err != nil {
		writeArenaAttemptError(w, "read canvas", err)
		return
	}
	canvas, err := parseArenaCanvas([]byte(saved))
	if err != nil {
		writeArenaAttemptError(w, "read canvas", err)
		return
	}
	compiled, err := compileArenaCanvas(canvas)
	if err != nil {
		writeArenaAttemptError(w, "compile canvas", err)
		return
	}
	report, err := gradeArenaCanvas(r, arenaLoadTimeout, pb.Mode_MODE_RUN, pc, compiled, probes)
	if err != nil {
		writeArenaAttemptError(w, "grade", err)
		return
	}
	report.CanvasVersion = a.CanvasVersion

	job := arenaJob{id: arenaCLIRunIDPrefix + generateRandomHex(12), attemptID: a.ID, userID: a.userID, caseID: a.caseID,
		canvas: saved, canvasVersion: a.CanvasVersion, claimedAt: arenaStamp(arenaNow()), source: arenaSourceCLI}
	// seconds_used stays 0: the player's machine did the work.
	if _, err := db.Exec(`INSERT INTO arena_runs (id, attempt_id, user_id, case_id, status, canvas_json, canvas_version, created_at, claimed_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, job.id, job.attemptID, job.userID, job.caseID, arenaRunRunning,
		job.canvas, job.canvasVersion, job.claimedAt, job.claimedAt); err != nil {
		writeError(w, http.StatusConflict, codeRunInProgress, "A run of yours is already going.", nil)
		return
	}
	for _, result := range report.Results {
		appendArenaEvent(job.id, arenaEventCheck, result)
	}
	passed := report.Passed == report.Total
	if err := finishArenaRun(job, a, pc, report, passed, nil); err != nil {
		endArenaRunInError(job.id, "Could not record the result.")
		writeArenaAttemptError(w, "record the result", err)
		return
	}
	events, err := arenaEventsAfter(job.id, 0)
	if err != nil {
		writeArenaAttemptError(w, "read the result", err)
		return
	}
	writeArenaJSON(w, r, http.StatusOK, map[string]any{"run_id": job.id, "events": events})
}
