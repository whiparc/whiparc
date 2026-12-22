package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"slices"
	"strings"
	"time"
)

// AI Arcie. The web app shows Arcie's scripted line at once and reports what the
// player did; the director here decides whether that moment deserves a line of
// its own, takes one from the shared cache or asks the model server for it, and
// sends it on the player's socket. Without a model server nothing is generated
// and the scripted lines are all there is.
//
//	POST  /api/arcie/events        {screen, case, events: [{kind}]}
//	GET   /api/ws/me               lines for this player, as they are ready
//	GET   /api/arcie/audio/{hash}  a line's voice, WAV
//	GET   /api/arcie/settings      {ai_on, voice_on, ai_available, voice_available}
//	PATCH /api/arcie/settings      {ai_on?, voice_on?}
//
// The events carry no free text: screens and kinds are from fixed lists, so
// nothing a player types reaches the prompt.

// arcieKinds lists what the director knows, most worth a line first. Hints are
// not among them: they stay as written for each case.
var arcieKinds = []string{"run_passed", "run_failed", "validate_failed", "validate_passed", "open", "idle"}

var arcieScreens = []string{"challenges", "archive", "case", "console", "profile"}

const (
	arcieMaxEvents    = 20
	arcieRecentLines  = 30
	arcieEventDays    = 30
	arcieRateMessage  = "Too many events. Arcie keeps his written lines for now."
	arcieSocketPrefix = "arcie:"
)

var arcieEventLimiter = NewRateLimiter(12, time.Minute, 12)

func registerArcieRoutes(mux *http.ServeMux) {
	mux.Handle("POST /api/arcie/events", AuthMiddleware(http.HandlerFunc(handleArcieEvents)))
	mux.Handle("GET /api/ws/me", AuthMiddleware(http.HandlerFunc(handleArcieSocket)))
	mux.HandleFunc("GET /api/arcie/audio/{hash}", enableCORS(handleArcieAudio))
	mux.Handle("GET /api/arcie/settings", AuthMiddleware(http.HandlerFunc(handleGetArcieSettings)))
	mux.Handle("PATCH /api/arcie/settings", AuthMiddleware(http.HandlerFunc(handlePatchArcieSettings)))
}

// arcieProfile is what is kept about one player: the two settings, when the
// last line went out, the lines already heard and which checks trip them up.
type arcieProfile struct {
	AIOn      bool
	VoiceOn   bool
	LastLine  int64
	Recent    []string
	Struggles map[string]int
}

// loadArcieProfile reads the player's profile, making it first if needed.
func loadArcieProfile(userID string) (arcieProfile, error) {
	p := arcieProfile{}
	if _, err := db.Exec(`INSERT INTO arcie_profiles (user_id, updated_at) VALUES (?, ?)
		ON CONFLICT (user_id) DO NOTHING`, userID, arenaStamp(arenaNow())); err != nil {
		return p, err
	}
	var recent, struggles string
	err := db.QueryRow("SELECT ai_on, voice_on, last_line_at, recent_json, struggles_json FROM arcie_profiles WHERE user_id = ?", userID).
		Scan(&p.AIOn, &p.VoiceOn, &p.LastLine, &recent, &struggles)
	if err != nil {
		return p, err
	}
	// Damaged JSON only loses what Arcie remembered.
	_ = json.Unmarshal([]byte(recent), &p.Recent)
	_ = json.Unmarshal([]byte(struggles), &p.Struggles)
	if p.Struggles == nil {
		p.Struggles = map[string]int{}
	}
	return p, nil
}

func handleArcieEvents(w http.ResponseWriter, r *http.Request) {
	user, _ := GetUserFromContext(r)
	var in struct {
		Screen string `json:"screen"`
		Case   string `json:"case"`
		Events []struct {
			Kind string `json:"kind"`
		} `json:"events"`
	}
	if !decodeArenaBody(w, r, 4<<10, &in) {
		return
	}
	if !slices.Contains(arcieScreens, in.Screen) || len(in.Events) == 0 || len(in.Events) > arcieMaxEvents ||
		(in.Case != "" && !arenaSlugPattern.MatchString(in.Case)) {
		writeError(w, http.StatusBadRequest, "", "Unknown screen, case or event list.", nil)
		return
	}
	best := len(arcieKinds)
	kinds := make([]string, 0, len(in.Events))
	for _, e := range in.Events {
		i := slices.Index(arcieKinds, e.Kind)
		if i < 0 {
			writeError(w, http.StatusBadRequest, "", "Unknown event kind.", nil)
			return
		}
		best = min(best, i)
		kinds = append(kinds, e.Kind)
	}
	if !arcieEventLimiter.Allow(user.ID) {
		writeError(w, http.StatusTooManyRequests, "", arcieRateMessage, nil)
		return
	}
	profile, err := loadArcieProfile(user.ID)
	if err != nil {
		log.Printf("[ARCIE] profile: %v", err)
		writeError(w, http.StatusInternalServerError, "", "Internal server error", nil)
		return
	}
	// A player who turned him off leaves no trail.
	if profile.AIOn && arcie.model != nil {
		now := arenaNow().Unix()
		for _, kind := range kinds {
			if _, err := db.Exec("INSERT INTO arcie_events (user_id, screen, kind, case_slug, created_at) VALUES (?, ?, ?, ?, ?)",
				user.ID, in.Screen, kind, in.Case, now); err != nil {
				log.Printf("[ARCIE] event: %v", err)
			}
		}
		arcie.consider(user.ID, arcieMoment{Screen: in.Screen, Case: in.Case, Kind: arcieKinds[best]})
	}
	w.WriteHeader(http.StatusAccepted)
}

type arcieSettings struct {
	AIOn           bool `json:"ai_on"`
	VoiceOn        bool `json:"voice_on"`
	AIAvailable    bool `json:"ai_available"`
	VoiceAvailable bool `json:"voice_available"`
}

func writeArcieSettings(w http.ResponseWriter, r *http.Request, userID string) {
	p, err := loadArcieProfile(userID)
	if err != nil {
		log.Printf("[ARCIE] settings: %v", err)
		writeError(w, http.StatusInternalServerError, "", "Internal server error", nil)
		return
	}
	writeArenaJSON(w, r, http.StatusOK, arcieSettings{
		AIOn: p.AIOn, VoiceOn: p.VoiceOn,
		AIAvailable: arcie.model != nil, VoiceAvailable: arcie.voice != nil,
	})
}

func handleGetArcieSettings(w http.ResponseWriter, r *http.Request) {
	user, _ := GetUserFromContext(r)
	writeArcieSettings(w, r, user.ID)
}

func handlePatchArcieSettings(w http.ResponseWriter, r *http.Request) {
	user, _ := GetUserFromContext(r)
	var in struct {
		AIOn    *bool `json:"ai_on"`
		VoiceOn *bool `json:"voice_on"`
	}
	if !decodeArenaBody(w, r, 1<<10, &in) {
		return
	}
	if _, err := loadArcieProfile(user.ID); err != nil {
		log.Printf("[ARCIE] settings: %v", err)
		writeError(w, http.StatusInternalServerError, "", "Internal server error", nil)
		return
	}
	for column, value := range map[string]*bool{"ai_on": in.AIOn, "voice_on": in.VoiceOn} {
		if value == nil {
			continue
		}
		if _, err := db.Exec("UPDATE arcie_profiles SET "+column+" = ?, updated_at = ? WHERE user_id = ?",
			*value, arenaStamp(arenaNow()), user.ID); err != nil {
			log.Printf("[ARCIE] settings: %v", err)
			writeError(w, http.StatusInternalServerError, "", "Internal server error", nil)
			return
		}
	}
	writeArcieSettings(w, r, user.ID)
}

// takeArciePending returns the line waiting for a player and when it was made,
// if it is newer than after (unix milliseconds).
func takeArciePending(userID string, after int64) (string, int64, error) {
	var line string
	var at int64
	err := db.QueryRow("SELECT pending_json, pending_at FROM arcie_profiles WHERE user_id = ? AND pending_at > ?", userID, after).
		Scan(&line, &at)
	if errors.Is(err, sql.ErrNoRows) {
		return "", after, nil
	}
	return line, at, err
}

// handleArcieSocket sends this player's lines until the client goes. A line
// made while no socket was open is not sent late: the moment has passed.
func handleArcieSocket(w http.ResponseWriter, r *http.Request) {
	user, _ := GetUserFromContext(r)
	after := arenaNow().UnixMilli()
	wake, unsubscribe := arenaSubscribe(arcieSocketPrefix + user.ID)
	defer unsubscribe()
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		log.Printf("[ARCIE] socket upgrade: %v", err)
		return
	}
	defer conn.Close()
	conn.SetReadLimit(1 << 10)

	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	go func() {
		defer cancel()
		for {
			if _, _, err := conn.ReadMessage(); err != nil {
				return
			}
		}
	}()

	ping := time.NewTicker(30 * time.Second)
	defer ping.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ping.C:
			if err := conn.WriteControl(9, nil, time.Now().Add(10*time.Second)); err != nil {
				return
			}
		case <-wake:
			line, at, err := takeArciePending(user.ID, after)
			if err != nil {
				log.Printf("[ARCIE] pending line: %v", err)
				continue
			}
			if line == "" {
				continue
			}
			after = at
			_ = conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
			if err := conn.WriteMessage(1, []byte(line)); err != nil {
				return
			}
		}
	}
}

// pruneArcie drops raw events once they are old. The profile's summary stays
// for as long as the account does.
func pruneArcie(now time.Time) {
	if _, err := db.Exec("DELETE FROM arcie_events WHERE created_at < ?", now.AddDate(0, 0, -arcieEventDays).Unix()); err != nil {
		log.Printf("[ARCIE] prune: %v", err)
	}
}

// arcieLabel is one line of public case text for a prompt: one line, bounded.
func arcieLabel(s string, limit int) string {
	s = strings.Join(strings.Fields(s), " ")
	if r := []rune(s); len(r) > limit {
		return string(r[:limit])
	}
	return s
}

// exportArcie is what Arcie remembers about a player, for the account export.
type exportArcie struct {
	AIOn      bool           `json:"ai_on"`
	VoiceOn   bool           `json:"voice_on"`
	Struggles map[string]int `json:"checks_failed"`
	Events    []exportEvent  `json:"events"`
}

type exportEvent struct {
	Screen string `json:"screen"`
	Kind   string `json:"kind"`
	Case   string `json:"case,omitempty"`
	At     string `json:"at"`
}

// exportArcieData is nil for a player Arcie has never met.
func exportArcieData(userID string) (*exportArcie, error) {
	out := &exportArcie{Events: []exportEvent{}}
	var struggles string
	err := db.QueryRow("SELECT ai_on, voice_on, struggles_json FROM arcie_profiles WHERE user_id = ?", userID).
		Scan(&out.AIOn, &out.VoiceOn, &struggles)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal([]byte(struggles), &out.Struggles)
	rows, err := db.Query("SELECT screen, kind, case_slug, created_at FROM arcie_events WHERE user_id = ? ORDER BY created_at", userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var e exportEvent
		var at int64
		if err := rows.Scan(&e.Screen, &e.Kind, &e.Case, &at); err != nil {
			return nil, err
		}
		e.At = time.Unix(at, 0).UTC().Format(time.RFC3339)
		out.Events = append(out.Events, e)
	}
	return out, rows.Err()
}
