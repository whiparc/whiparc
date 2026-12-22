package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"net/http"
	"os"
	"strconv"
	"strings"

	"gopkg.in/yaml.v3"
)

// Arcie's scripted hints. A case's private hints.yaml has three levels, each a
// little more telling than the last and none of them the answer:
//
//	nudge: where to look
//	pointer: which resource and which setting
//	walkthrough: what is wrong and why, never the fix
//
//	POST /api/arena/attempts/{id}/hints  {level}
//
// Where plans are enforced, hints come with Pro. ARENA_HINT_COSTS (points, one
// per level, default 0,0,0) comes off the case's points when it is solved, and
// ARENA_HINTS_PER_DAY (default 0, no limit) caps new hints a day. A hint already
// taken can be read again for nothing.

const arenaHintsFileName = "hints.yaml"

var arenaHintLevels = []string{"nudge", "pointer", "walkthrough"}

type arenaHints struct {
	Nudge       string `yaml:"nudge" json:"nudge"`
	Pointer     string `yaml:"pointer" json:"pointer"`
	Walkthrough string `yaml:"walkthrough" json:"walkthrough"`
}

func (h arenaHints) texts() []string { return []string{h.Nudge, h.Pointer, h.Walkthrough} }

// readArenaHints reads hints.yaml. A case may have none.
func readArenaHints(path string) (*arenaHints, error) {
	raw, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var h arenaHints
	dec := yaml.NewDecoder(bytes.NewReader(raw))
	dec.KnownFields(true)
	if err := dec.Decode(&h); err != nil {
		return nil, err
	}
	if err := dec.Decode(new(any)); err != io.EOF {
		return nil, errors.New("only one YAML document is allowed")
	}
	for i, text := range h.texts() {
		if strings.TrimSpace(text) == "" || len(text) > 600 {
			return nil, errors.New(arenaHintLevels[i] + " must be 1 to 600 characters")
		}
	}
	return &h, nil
}

type arenaTakenHint struct {
	Level string `json:"level"`
	Text  string `json:"text"`
	Cost  int    `json:"cost"`
}

type arenaHintState struct {
	// Costs is one per level, or empty for a case with no hints.
	Costs []int            `json:"costs"`
	Taken []arenaTakenHint `json:"taken"`
}

func arenaHintCosts() []int {
	costs := make([]int, len(arenaHintLevels))
	for i, part := range strings.Split(os.Getenv("ARENA_HINT_COSTS"), ",") {
		if n, err := strconv.Atoi(strings.TrimSpace(part)); err == nil && n > 0 && i < len(costs) {
			costs[i] = n
		}
	}
	return costs
}

func loadArenaHints(caseID string) (*arenaHints, error) {
	var raw string
	if err := db.QueryRow("SELECT hints_json FROM arena_cases WHERE id = ?", caseID).Scan(&raw); err != nil {
		return nil, err
	}
	var h *arenaHints
	return h, json.Unmarshal([]byte(raw), &h)
}

func arenaHintsFor(userID, caseID string) (arenaHintState, error) {
	state := arenaHintState{Costs: []int{}, Taken: []arenaTakenHint{}}
	hints, err := loadArenaHints(caseID)
	if err != nil || hints == nil {
		return state, err
	}
	state.Costs = arenaHintCosts()
	rows, err := db.Query("SELECT level, cost FROM arena_hints WHERE user_id = ? AND case_id = ? ORDER BY level", userID, caseID)
	if err != nil {
		return state, err
	}
	defer rows.Close()
	for rows.Next() {
		var level, cost int
		if err := rows.Scan(&level, &cost); err != nil {
			return state, err
		}
		if level >= 0 && level < len(arenaHintLevels) {
			state.Taken = append(state.Taken, arenaTakenHint{arenaHintLevels[level], hints.texts()[level], cost})
		}
	}
	return state, rows.Err()
}

func handleArenaHint(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Level string `json:"level"`
	}
	a, _, ok := ownArenaAttempt(w, r)
	if !ok || !decodeArenaBody(w, r, 1<<10, &in) {
		return
	}
	level := -1
	for i, name := range arenaHintLevels {
		if name == in.Level {
			level = i
		}
	}
	if level < 0 {
		writeError(w, http.StatusBadRequest, "", "level must be nudge, pointer or walkthrough.", nil)
		return
	}
	if arenaPlan(a.userID) != arenaPlanPro {
		writeError(w, http.StatusPaymentRequired, codePlanRequired, "Hints come with Pro.", nil)
		return
	}
	hints, err := loadArenaHints(a.caseID)
	if err != nil {
		writeArenaAttemptError(w, "hints", err)
		return
	}
	if hints == nil {
		writeError(w, http.StatusNotFound, "", "This case has no hints.", nil)
		return
	}

	var have, today int
	now := arenaNow()
	if err := db.QueryRow("SELECT COUNT(*) FROM arena_hints WHERE user_id = ? AND case_id = ? AND level = ?",
		a.userID, a.caseID, level).Scan(&have); err != nil {
		writeArenaAttemptError(w, "hints", err)
		return
	}
	if have == 0 {
		if limit := arenaSetting("ARENA_HINTS_PER_DAY", 0); limit > 0 {
			if err := db.QueryRow("SELECT COUNT(*) FROM arena_hints WHERE user_id = ? AND created_at >= ?",
				a.userID, arenaDayStart(now)).Scan(&today); err != nil {
				writeArenaAttemptError(w, "hints", err)
				return
			}
			if today >= limit {
				writeError(w, http.StatusTooManyRequests, codeHintLimit, "That is all the hints for today.", nil)
				return
			}
		}
		// A case already solved has been paid for, so a hint costs nothing.
		cost := arenaHintCosts()[level]
		solved, err := solvedArenaCases(a.userID)
		if err != nil {
			writeArenaAttemptError(w, "solved cases", err)
			return
		}
		if solved[a.caseID] {
			cost = 0
		}
		if _, err := db.Exec(`INSERT INTO arena_hints (user_id, case_id, level, cost, created_at) VALUES (?, ?, ?, ?, ?)
			ON CONFLICT DO NOTHING`, a.userID, a.caseID, level, cost, arenaStamp(now)); err != nil {
			writeArenaAttemptError(w, "save hint", err)
			return
		}
	}
	state, err := arenaHintsFor(a.userID, a.caseID)
	if err != nil {
		writeArenaAttemptError(w, "hints", err)
		return
	}
	writeArenaJSON(w, r, http.StatusOK, state)
}
