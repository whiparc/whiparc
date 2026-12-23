package main

import (
	"encoding/json"
	"net/http"
	"os"
	"slices"
	"strings"
	"time"
)

// Plans and the Team waitlist.
//
//	GET  /api/arena/plans
//	POST /api/arena/waitlist {email, team_size, uses, note}
//
// No price is shown until Paddle prices exist: the browser asks Paddle for them
// with the price ids given here.

var arenaWaitlistLimiter = NewRateLimiter(5, time.Minute, 5)

type arenaPlanInfo struct {
	ID       string            `json:"id"`
	PriceIDs map[string]string `json:"price_ids,omitempty"`
}

func registerArenaPlanRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/arena/plans", enableCORS(handleArenaPlans))
	mux.HandleFunc("POST /api/arena/waitlist", enableCORS(handleArenaWaitlist))
}

func handleArenaPlans(w http.ResponseWriter, r *http.Request) {
	pro := arenaPlanInfo{ID: "pro"}
	for cycle, env := range map[string]string{"monthly": "PADDLE_PRICE_ARENA_MONTHLY", "yearly": "PADDLE_PRICE_ARENA_YEARLY"} {
		if id := os.Getenv(env); id != "" {
			if pro.PriceIDs == nil {
				pro.PriceIDs = map[string]string{}
			}
			pro.PriceIDs[cycle] = id
		}
	}
	writeArenaCached(w, r, map[string]any{
		"plans":          []arenaPlanInfo{{ID: "free"}, pro},
		"hosted_minutes": arenaSetting("ARENA_HOSTED_MINUTES", 120),
		"runs_per_day":   arenaSetting("ARENA_RUNS_PER_DAY", 10),
	}, 5*time.Minute)
}

var arenaTeamSizes = []string{"2 to 5", "6 to 20", "21 to 100", "More than 100"}
var arenaTeamUses = []string{"Hiring assessments", "Team training", "Private cases", "Something else"}

func handleArenaWaitlist(w http.ResponseWriter, r *http.Request) {
	if !arenaWaitlistLimiter.Allow(ClientIP(r)) {
		writeError(w, http.StatusTooManyRequests, "", "Too many tries. Wait a minute.", nil)
		return
	}
	var in struct {
		Email    string   `json:"email"`
		TeamSize string   `json:"team_size"`
		Uses     []string `json:"uses"`
		Note     string   `json:"note"`
	}
	if !decodeArenaBody(w, r, 8<<10, &in) {
		return
	}
	email := strings.ToLower(strings.TrimSpace(in.Email))
	if len(email) > 254 || !safeEmailAddressPattern.MatchString(email) {
		writeError(w, http.StatusBadRequest, "", "Enter a valid email address.", nil)
		return
	}
	if in.TeamSize != "" && !slices.Contains(arenaTeamSizes, in.TeamSize) ||
		slices.ContainsFunc(in.Uses, func(u string) bool { return !slices.Contains(arenaTeamUses, u) }) || len(in.Uses) > len(arenaTeamUses) {
		writeError(w, http.StatusBadRequest, "", "Pick from the listed options.", nil)
		return
	}
	uses, err := json.Marshal(in.Uses)
	if err != nil {
		writeArenaAttemptError(w, "waitlist", err)
		return
	}
	res, err := db.Exec(`INSERT INTO arena_waitlist (email, team_size, uses_json, note) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING`,
		email, in.TeamSize, string(uses), cleanFreeText(in.Note, 1000))
	if err != nil {
		writeArenaAttemptError(w, "waitlist", err)
		return
	}
	added, _ := res.RowsAffected()
	writeArenaJSON(w, r, http.StatusOK, map[string]any{"already_joined": added == 0})
}
