package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strings"
	"time"

	"api/runner"
)

// The website's Run on the player's own machine. Once the free hosted allowance
// is used up, a Run is queued for the computer running `whiparc arena connect`
// instead of the platform's sandbox. That computer asks for work, applies the
// case in its own LocalStack and sends the Terraform state back to be graded.
// The website follows it like any other run.
//
//	POST   /api/arena/cli/jobs {machine, os}   heartbeat; answers 204 or a job
//	POST   /api/arena/cli/jobs/{id}            progress, and in the end the state
//	DELETE /api/arena/cli/jobs                 disconnect

const (
	// The CLI is heard from every few seconds while it is connected.
	arenaMachineFor = 30 * time.Second
	// A local run whose machine has been quiet this long is ended.
	arenaMachineLost = time.Minute
	// The first run pulls images, so a local one may take far longer than a hosted one.
	arenaLocalRunLimit = 20 * time.Minute
	arenaLocalLogMax   = 200
)

func registerArenaLocalRoutes(mux *http.ServeMux) {
	mux.Handle("POST /api/arena/cli/jobs", arenaCLIAuth(handleArenaNextJob))
	mux.Handle("POST /api/arena/cli/jobs/{id}", arenaCLIAuth(handleArenaJobReport))
	mux.Handle("DELETE /api/arena/cli/jobs", arenaCLIAuth(handleArenaDisconnect))
}

// arenaMachine is the player's connected computer, or "" if none is.
func arenaMachine(userID string) (string, error) {
	var name string
	err := db.QueryRow("SELECT machine FROM arena_machines WHERE user_id = ? AND seen_at > ?",
		userID, arenaNow().Add(-arenaMachineFor).Unix()).Scan(&name)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return name, err
}

func arenaSeeMachine(userID, machine, system string) error {
	_, err := db.Exec(`INSERT INTO arena_machines (user_id, machine, os, seen_at) VALUES (?, ?, ?, ?)
		ON CONFLICT (user_id) DO UPDATE SET machine = excluded.machine, os = excluded.os, seen_at = excluded.seen_at`,
		userID, machine, system, arenaNow().Unix())
	return err
}

func handleArenaNextJob(w http.ResponseWriter, r *http.Request) {
	user, _ := GetUserFromContext(r)
	var in struct {
		Machine string `json:"machine"`
		OS      string `json:"os"`
	}
	if !decodeArenaBody(w, r, 1<<10, &in) {
		return
	}
	machine := cleanSingleLine(in.Machine, 60)
	if machine == "" {
		machine = "your computer"
	}
	if err := arenaSeeMachine(user.ID, machine, cleanSingleLine(in.OS, 30)); err != nil {
		writeArenaAttemptError(w, "save machine", err)
		return
	}

	var id, caseID, saved string
	err := db.QueryRow(`UPDATE arena_runs SET status = ?, claimed_at = ? WHERE status = ? AND id =
		(SELECT id FROM arena_runs WHERE user_id = ? AND status = ? AND id LIKE ? ORDER BY created_at, id LIMIT 1)
		RETURNING id, case_id, canvas_json`,
		arenaRunRunning, arenaStamp(arenaNow()), arenaRunQueued, user.ID, arenaRunQueued, arenaCLIRunIDPrefix+"%").
		Scan(&id, &caseID, &saved)
	if errors.Is(err, sql.ErrNoRows) {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if err != nil {
		writeArenaAttemptError(w, "claim local run", err)
		return
	}
	pc, err := loadArenaPlayCase(caseID)
	var compiled arenaCompiled
	if err == nil {
		var canvas arenaCanvas
		if canvas, err = parseArenaCanvas([]byte(saved)); err == nil {
			compiled, err = compileArenaCanvas(canvas)
		}
	}
	if err != nil {
		endArenaRunInError(id, "The design could not be prepared. Nothing was counted against you.")
		writeArenaAttemptError(w, "prepare local run", err)
		return
	}
	writeArenaJSON(w, r, http.StatusOK, map[string]any{
		"run_id": id,
		"case":   map[string]any{"slug": pc.Slug, "num": pc.Num, "title": pc.Title},
		// The CLI adds its own provider block and the sandbox's image.
		"main_tf":        arenaHCL(compiled.Resources, ""),
		"needs_instance": arenaHasInstance(compiled),
	})
}

// localArenaJob loads a run the caller's machine is doing.
func localArenaJob(w http.ResponseWriter, r *http.Request) (arenaJob, bool) {
	user, _ := GetUserFromContext(r)
	job := arenaJob{userID: user.ID, source: arenaSourceCLI}
	err := db.QueryRow(`SELECT id, attempt_id, case_id, canvas_json, canvas_version, claimed_at FROM arena_runs
		WHERE id = ? AND user_id = ? AND status = ? AND id LIKE ?`,
		r.PathValue("id"), user.ID, arenaRunRunning, arenaCLIRunIDPrefix+"%").
		Scan(&job.id, &job.attemptID, &job.caseID, &job.canvas, &job.canvasVersion, &job.claimedAt)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, codeAttemptNotFound, "That run is no longer waiting for this computer.", nil)
		return job, false
	}
	if err != nil {
		writeArenaAttemptError(w, "load local run", err)
		return job, false
	}
	return job, true
}

func handleArenaJobReport(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Stage string          `json:"stage"`
		Lines []string        `json:"lines"`
		State json.RawMessage `json:"state"`
		// Failed is Terraform refusing the design.
		Failed string `json:"failed"`
		// Error is this computer not managing to run it at all.
		Error string `json:"error"`
	}
	job, ok := localArenaJob(w, r)
	if !ok || !decodeArenaBody(w, r, arenaStateMax+1<<18, &in) {
		return
	}
	var machine string
	if err := db.QueryRow("SELECT machine FROM arena_machines WHERE user_id = ?", job.userID).Scan(&machine); err != nil {
		machine = "your computer"
	}
	if _, err := db.Exec("UPDATE arena_machines SET seen_at = ? WHERE user_id = ?", arenaNow().Unix(), job.userID); err != nil {
		log.Printf("[ARENA] machine heartbeat: %v", err)
	}

	if in.Stage == "plan" || in.Stage == "apply" {
		appendArenaEvent(job.id, arenaEventStage, map[string]any{"stage": in.Stage, "detail": "On " + machine})
	}
	if len(in.Lines) > 0 {
		lines := in.Lines[max(0, len(in.Lines)-arenaLocalLogMax):]
		for i := range lines {
			lines[i] = cleanSingleLine(lines[i], 500)
		}
		var wanted bool
		if err := db.QueryRow("SELECT log_wanted FROM arena_runs WHERE id = ?", job.id).Scan(&wanted); err == nil && wanted {
			appendArenaEvent(job.id, arenaEventLog, map[string]any{"lines": lines})
		}
	}

	var design *runner.ArenaDesignError
	var state []byte
	switch {
	case in.Error != "":
		endArenaRunInError(job.id, machine+" could not run it: "+cleanSingleLine(in.Error, 300)+" Nothing was counted against you.")
	case in.Failed != "":
		design = &runner.ArenaDesignError{Stage: "apply", Message: cleanSingleLine(in.Failed, 1000)}
	case len(in.State) > 0:
		if _, err := arenaProbes(in.State); err != nil {
			writeError(w, http.StatusBadRequest, "", "state must be the output of terraform show -json.", nil)
			return
		}
		state = in.State
	}
	if design != nil || state != nil {
		a, pc, compiled, err := loadArenaJob(job)
		if err == nil {
			err = gradeArenaRun(r.Context(), job, a, pc, compiled, state, design)
		}
		if err != nil {
			log.Printf("[ARENA] local run %s: %v", job.id, err)
			endArenaRunInError(job.id, "The checks did not work. Nothing was counted against you.")
		}
	}
	w.WriteHeader(http.StatusNoContent)
}

func handleArenaDisconnect(w http.ResponseWriter, r *http.Request) {
	user, _ := GetUserFromContext(r)
	if _, err := db.Exec("DELETE FROM arena_machines WHERE user_id = ?", user.ID); err != nil {
		writeArenaAttemptError(w, "disconnect", err)
		return
	}
	endLostArenaRuns("SELECT id FROM arena_runs WHERE user_id = ? AND status IN (?, ?) AND id LIKE ? AND claimed_at IS NOT NULL",
		user.ID, arenaRunQueued, arenaRunRunning, arenaCLIRunIDPrefix+"%")
	endLostArenaRuns("SELECT id FROM arena_runs WHERE user_id = ? AND status = ? AND id LIKE ?",
		user.ID, arenaRunQueued, arenaCLIRunIDPrefix+"%")
	w.WriteHeader(http.StatusNoContent)
}

func endLostArenaRuns(query string, args ...any) {
	rows, err := db.Query(query, args...)
	if err != nil {
		log.Printf("[ARENA] find lost local runs: %v", err)
		return
	}
	var ids []string
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()
	for _, id := range ids {
		endArenaRunInError(id, "Your computer stopped answering. Nothing was counted against you.")
	}
}

// reapLocalArenaRuns ends local runs whose machine went away or that never end.
func reapLocalArenaRuns(now time.Time) {
	endLostArenaRuns(`SELECT r.id FROM arena_runs r WHERE r.id LIKE ? AND r.status IN (?, ?)
		AND (r.created_at < ? OR (r.created_at < ? AND NOT EXISTS
			(SELECT 1 FROM arena_machines m WHERE m.user_id = r.user_id AND m.seen_at > ?)))`,
		arenaCLIRunIDPrefix+"%", arenaRunQueued, arenaRunRunning,
		arenaStamp(now.Add(-arenaLocalRunLimit)), arenaStamp(now.Add(-arenaMachineLost)), now.Add(-arenaMachineLost).Unix())
}

// arenaConnectAdvice adds how to go on without the platform's sandbox.
func arenaConnectAdvice(message string) string {
	return strings.TrimSpace(message) + " To keep pressing Run here on your own computer, start: whiparc arena connect"
}
