package main

import (
	"database/sql"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// Run: the console's button that applies the case in the sandbox.
//
//	POST /api/arena/attempts/{id}/run     {version}, answers 202 with the run id
//	GET  /api/arena/runs/{id}?after=n     status and events, without a socket
//	GET  /api/ws/runs/{id}?after=n        the same, pushed (ids start arun_)
//
// The request only queues the run; the worker (arena_worker.go) does it.

const (
	arenaRunQueued  = "queued"
	arenaRunRunning = "running"
	arenaRunPassed  = "passed"
	arenaRunFailed  = "failed"
	arenaRunError   = "error"

	arenaRunIDPrefix = "arun_"
	// A run graded from the player's own machine. It is not a website Run.
	arenaCLIRunIDPrefix = arenaRunIDPrefix + "cli_"
)

func registerArenaRunRoutes(mux *http.ServeMux) {
	mux.Handle("POST /api/arena/attempts/{id}/run", AuthMiddleware(http.HandlerFunc(handleStartArenaRun)))
	mux.Handle("GET /api/arena/runs/{id}", AuthMiddleware(http.HandlerFunc(handleGetArenaRun)))
}

func handleStartArenaRun(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Version int `json:"version"`
	}
	a, pc, ok := ownArenaAttempt(w, r)
	if !ok || !decodeArenaBody(w, r, 1<<10, &in) {
		return
	}
	if a.Status != arenaAttemptActive {
		writeError(w, http.StatusConflict, codeAttemptClosed, "This attempt is closed.", nil)
		return
	}
	if in.Version != a.CanvasVersion {
		writeArenaConflict(w, a.CanvasVersion)
		return
	}
	err := checkArenaRules(a.Canvas, pc.seed, pc.Rules)
	if err == nil {
		_, err = compileArenaCanvas(a.Canvas)
	}
	if err != nil {
		writeArenaAttemptError(w, "compile canvas", err)
		return
	}

	now := arenaStamp(arenaNow())
	today, err := arenaRunsToday(a.userID, now)
	if err != nil {
		writeArenaAttemptError(w, "count runs", err)
		return
	}
	limit := arenaRunsPerDay()
	blocked, err := arenaSandboxRefusal(a.userID, pc, now, today, limit)
	if err != nil {
		writeArenaAttemptError(w, "hosted time", err)
		return
	}
	// A Pro-only case stays closed to the free plan's Run, connected or not.
	if blocked != nil && blocked.code == codePlanRequired {
		writeError(w, blocked.status, blocked.code, blocked.message, blocked.details)
		return
	}
	// Past the free allowance the run goes to the player's own computer, if one
	// is connected. The platform's sandbox is not used.
	machine := ""
	if blocked != nil {
		if machine, err = arenaMachine(a.userID); err != nil {
			writeArenaAttemptError(w, "find machine", err)
			return
		}
		if machine == "" {
			writeError(w, blocked.status, blocked.code, arenaConnectAdvice(blocked.message), blocked.details)
			return
		}
	}

	canvas, err := a.canvasJSON()
	if err != nil {
		writeArenaAttemptError(w, "encode canvas", err)
		return
	}
	id := arenaRunIDPrefix + generateRandomHex(12)
	if machine != "" {
		id = arenaCLIRunIDPrefix + generateRandomHex(12)
	}
	_, err = db.Exec(`INSERT INTO arena_runs (id, attempt_id, user_id, case_id, status, canvas_json, canvas_version, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, id, a.ID, a.userID, a.caseID, arenaRunQueued, canvas, a.CanvasVersion, now)
	if isUniqueViolation(err) {
		var running string
		_ = db.QueryRow("SELECT id FROM arena_runs WHERE user_id = ? AND status IN (?, ?)",
			a.userID, arenaRunQueued, arenaRunRunning).Scan(&running)
		writeError(w, http.StatusConflict, codeRunInProgress, "A Run of yours is still going.",
			map[string]any{"run_id": running})
		return
	}
	if err != nil {
		writeArenaAttemptError(w, "queue run", err)
		return
	}
	detail := fmt.Sprintf("Run %d today", today+1)
	if limit > 0 {
		detail = fmt.Sprintf("Run %d of %d today", today+1, limit)
	}
	if machine != "" {
		detail = "Waiting for " + machine
	}
	appendArenaEvent(id, arenaEventStage, map[string]any{"stage": "queued", "detail": detail})
	arenaNotify("")
	writeJSONStatus(w, http.StatusAccepted, map[string]any{"run_id": id, "machine": machine})
}

// arenaRefusal is why the platform's sandbox will not take a Run.
type arenaRefusal struct {
	status        int
	code, message string
	details       map[string]any
}

// arenaSandboxRefusal is nil while the player's allowance covers the Run.
func arenaSandboxRefusal(userID string, pc arenaPlayCase, now time.Time, today, limit int) (*arenaRefusal, error) {
	hosted, err := arenaHostedTime(userID)
	if err != nil {
		return nil, err
	}
	if hosted != nil {
		if !pc.HostedFree {
			return &arenaRefusal{http.StatusPaymentRequired, codePlanRequired,
				"This case needs Pro.", nil}, nil
		}
		if hosted.MinutesLeft == 0 {
			return &arenaRefusal{http.StatusPaymentRequired, codeHostedTimeUsed,
				fmt.Sprintf("This week's hosted time is used up. Keep going on your own machine: whiparc arena play %d.", pc.Num),
				map[string]any{"resets_at": hosted.ResetsAt}}, nil
		}
	}
	if limit > 0 && today >= limit {
		return &arenaRefusal{http.StatusTooManyRequests, codeRunLimit,
			fmt.Sprintf("That is all the Runs for today. Validate still works, or run it on your own machine: whiparc arena play %d.", pc.Num),
			map[string]any{"limit": limit, "resets_at": arenaDayStart(now).AddDate(0, 0, 1)}}, nil
	}
	return nil, nil
}

// arenaRunsToday counts the website Runs that use up the day's limit. A run on
// the player's own machine costs the platform no sandbox, so it is not counted.
func arenaRunsToday(userID string, now time.Time) (int, error) {
	var n int
	err := db.QueryRow("SELECT COUNT(*) FROM arena_runs WHERE user_id = ? AND created_at >= ? AND status <> ? AND id NOT LIKE ?",
		userID, arenaDayStart(now), arenaRunError, arenaCLIRunIDPrefix+"%").Scan(&n)
	return n, err
}

// ownArenaRun returns the status of the caller's run. Someone else's is not found.
func ownArenaRun(w http.ResponseWriter, r *http.Request) (string, bool) {
	user, _ := GetUserFromContext(r)
	var status string
	err := db.QueryRow("SELECT status FROM arena_runs WHERE id = ? AND user_id = ?", r.PathValue("id"), user.ID).Scan(&status)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, codeAttemptNotFound, "Run not found", nil)
		return "", false
	}
	if err != nil {
		writeArenaAttemptError(w, "load run", err)
		return "", false
	}
	return status, true
}

func arenaAfter(r *http.Request) int {
	n, err := strconv.Atoi(r.URL.Query().Get("after"))
	if err != nil || n < 0 {
		return 0
	}
	return n
}

func handleGetArenaRun(w http.ResponseWriter, r *http.Request) {
	status, ok := ownArenaRun(w, r)
	if !ok {
		return
	}
	events, err := arenaEventsAfter(r.PathValue("id"), arenaAfter(r))
	if err != nil {
		writeArenaAttemptError(w, "run events", err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSONStatus(w, http.StatusOK, map[string]any{"status": status, "events": events})
}

func isArenaRunID(id string) bool { return strings.HasPrefix(id, arenaRunIDPrefix) }

// handleArenaRunSocket pushes a run's events until the result has gone out. The
// client may send {"logs": true} while its log panel is open.
func handleArenaRunSocket(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if _, ok := ownArenaRun(w, r); !ok {
		return
	}
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		log.Printf("[ARENA] socket upgrade for %s: %v", id, err)
		return
	}
	defer conn.Close()
	conn.SetReadLimit(1 << 10)

	wake, unsubscribe := arenaSubscribe(id)
	defer unsubscribe()
	gone := make(chan struct{})
	go func() {
		defer close(gone)
		for {
			var msg struct {
				Logs *bool `json:"logs"`
			}
			if err := conn.ReadJSON(&msg); err != nil {
				return
			}
			if msg.Logs != nil {
				if _, err := db.Exec("UPDATE arena_runs SET log_wanted = ? WHERE id = ?", *msg.Logs, id); err != nil {
					log.Printf("[ARENA] run %s: log panel: %v", id, err)
				}
			}
		}
	}()

	after := arenaAfter(r)
	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	// quiet counts ticks after the run ended without its result showing up.
	quiet := 0
	for {
		events, err := arenaEventsAfter(id, after)
		if err != nil {
			log.Printf("[ARENA] run %s events: %v", id, err)
			return
		}
		for _, e := range events {
			_ = conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
			if err := conn.WriteJSON(e); err != nil {
				return
			}
			after = e.Seq
			if e.Type == arenaEventResult {
				return
			}
		}
		select {
		case <-gone:
			return
		case <-wake:
		case <-tick.C:
			var status string
			if err := db.QueryRow("SELECT status FROM arena_runs WHERE id = ?", id).Scan(&status); err != nil {
				return
			}
			if status != arenaRunQueued && status != arenaRunRunning {
				if quiet++; quiet > 3 {
					return
				}
			}
		}
	}
}
