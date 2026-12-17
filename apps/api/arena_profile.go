package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"regexp"
	"strings"
	"time"
)

// The signed-in player's Arena profile: GET and PATCH /api/arena/me.
//
// A player appears in the Arena under a public handle they pick, and nothing
// else. Neither response here, nor any other under /api/arena, carries the
// account's name or email.

const (
	arenaActivityDays   = 84
	arenaProfileMaxBody = 1 << 10
)

// arenaHandlePattern: 3 to 20 characters, letters, digits and underscores,
// starting with a letter.
var arenaHandlePattern = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9_]{2,19}$`)

const arenaHandleRule = "A handle is 3 to 20 characters: letters, digits and underscores, starting with a letter."

// arenaReservedHandles are names a player may not take, compared by handle_key
// with underscores removed so "ad_min" does not get past "admin".
var arenaReservedHandles = map[string]bool{
	"admin": true, "administrator": true, "anonymous": true, "arena": true, "help": true,
	"moderator": true, "mod": true, "null": true, "official": true, "owner": true,
	"root": true, "security": true, "staff": true, "support": true, "system": true,
	"team": true, "undefined": true, "whiparc": true,
}

// arenaHandleKey is what handle_key stores, and what two handles are compared by.
func arenaHandleKey(handle string) string { return strings.ToLower(handle) }

// validateArenaHandle returns why a handle cannot be used, or "" if it can.
func validateArenaHandle(handle string) string {
	if !arenaHandlePattern.MatchString(handle) {
		return arenaHandleRule
	}
	if arenaReservedHandles[strings.ReplaceAll(arenaHandleKey(handle), "_", "")] {
		return "That handle is reserved."
	}
	return ""
}

// Why a player is not on the leaderboard.
const (
	arenaBlockerNoHandle   = "no_handle"
	arenaBlockerUnverified = "email_unverified"
	arenaBlockerOptedOut   = "opted_out"
)

type arenaActivityDay struct {
	Day    string `json:"day"`
	Runs   int    `json:"runs"`
	Solves int    `json:"solves"`
}

type arenaProfile struct {
	Handle              *string  `json:"handle"`
	OnLeaderboard       bool     `json:"on_leaderboard"`
	LeaderboardEligible bool     `json:"leaderboard_eligible"`
	LeaderboardBlockers []string `json:"leaderboard_blockers"`
	Season              string   `json:"season"`
	Points              struct {
		Season int `json:"season"`
		Total  int `json:"total"`
	} `json:"points"`
	// Rank and Percentile are null unless the player is eligible and has points.
	// Rank is by total points, from 1. Percentile is the share of ranked players
	// at or below this one, rounded down: 100 for first place.
	Rank       *int `json:"rank"`
	Percentile *int `json:"percentile"`
	Solved     int  `json:"solved"`
	Streak     struct {
		Current int `json:"current"`
		Best    int `json:"best"`
	} `json:"streak"`
	Activity []arenaActivityDay `json:"activity"`
	Badges   []any              `json:"badges"`
}

// The players who count on the leaderboard: a handle, a verified email (read
// from the account, not the session token), and not opted out. A player with no
// points is not ranked.
const (
	arenaRankedFrom  = "arena_players p JOIN users u ON u.id = p.user_id"
	arenaRankedWhere = "p.handle IS NOT NULL AND p.on_leaderboard = TRUE AND u.email_verified = TRUE AND p.points_total > 0"
)

// arenaRankOf returns the player's place among the ranked players and how many
// there are. More points rank higher; on the same total, whoever reached it
// first, and then the lower user id, so the order is never ambiguous. The
// player's own row is compared in SQL, so no timestamp makes a round trip.
func arenaRankOf(userID string) (rank, ranked int, err error) {
	if err := db.QueryRow("SELECT COUNT(*) FROM " + arenaRankedFrom + " WHERE " + arenaRankedWhere).Scan(&ranked); err != nil {
		return 0, 0, err
	}
	var ahead int
	if err := db.QueryRow(`SELECT COUNT(*) FROM `+arenaRankedFrom+` JOIN arena_players me ON me.user_id = ?
		WHERE `+arenaRankedWhere+` AND (p.points_total > me.points_total OR (p.points_total = me.points_total AND
		(p.points_reached_at < me.points_reached_at OR (p.points_reached_at = me.points_reached_at AND p.user_id < me.user_id))))`,
		userID).Scan(&ahead); err != nil {
		return 0, 0, err
	}
	return ahead + 1, ranked, nil
}

// buildArenaProfile reads a player's profile. It never writes: a player with no
// row gets the defaults.
func buildArenaProfile(userID string) (arenaProfile, error) {
	p := arenaProfile{
		OnLeaderboard:       true,
		LeaderboardBlockers: []string{},
		Season:              arenaSeason,
		Activity:            []arenaActivityDay{},
		Badges:              []any{},
	}

	var verified bool
	if err := db.QueryRow("SELECT email_verified FROM users WHERE id = ?", userID).Scan(&verified); err != nil {
		return p, err
	}

	var handle sql.NullString
	err := db.QueryRow(
		`SELECT handle, on_leaderboard, points_total, points_season, solved, streak_current, streak_best
		 FROM arena_players WHERE user_id = ?`, userID,
	).Scan(&handle, &p.OnLeaderboard, &p.Points.Total, &p.Points.Season, &p.Solved, &p.Streak.Current, &p.Streak.Best)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return p, err
	}
	if handle.Valid {
		p.Handle = &handle.String
	}

	if p.Handle == nil {
		p.LeaderboardBlockers = append(p.LeaderboardBlockers, arenaBlockerNoHandle)
	}
	if !verified {
		p.LeaderboardBlockers = append(p.LeaderboardBlockers, arenaBlockerUnverified)
	}
	if !p.OnLeaderboard {
		p.LeaderboardBlockers = append(p.LeaderboardBlockers, arenaBlockerOptedOut)
	}
	p.LeaderboardEligible = len(p.LeaderboardBlockers) == 0

	if p.LeaderboardEligible && p.Points.Total > 0 {
		rank, ranked, err := arenaRankOf(userID)
		if err != nil {
			return p, err
		}
		if ranked >= rank {
			percentile := 100 * (ranked - rank + 1) / ranked
			p.Rank, p.Percentile = &rank, &percentile
		}
	}

	p.Activity, err = arenaActivity(userID, arenaNow())
	return p, err
}

// arenaActivity returns the last 84 UTC days ending with the day of now, oldest
// first, with a zero row for each day nothing happened.
func arenaActivity(userID string, now time.Time) ([]arenaActivityDay, error) {
	first := now.UTC().AddDate(0, 0, -(arenaActivityDays - 1))
	rows, err := db.Query("SELECT day, runs, solves FROM arena_daily WHERE user_id = ? AND day >= ? AND day <= ?",
		userID, arenaDay(first), arenaDay(now))
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	byDay := map[string]arenaActivityDay{}
	for rows.Next() {
		var d arenaActivityDay
		if err := rows.Scan(&d.Day, &d.Runs, &d.Solves); err != nil {
			return nil, err
		}
		byDay[d.Day] = d
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	days := make([]arenaActivityDay, 0, arenaActivityDays)
	for i := 0; i < arenaActivityDays; i++ {
		day := arenaDay(first.AddDate(0, 0, i))
		d, ok := byDay[day]
		if !ok {
			d = arenaActivityDay{Day: day}
		}
		days = append(days, d)
	}
	return days, nil
}

func writeArenaProfile(w http.ResponseWriter, userID string) {
	p, err := buildArenaProfile(userID)
	if err != nil {
		log.Printf("[ARENA] profile %s: %v", userID, err)
		writeError(w, http.StatusInternalServerError, codeInternal, "Failed to load your profile", nil)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSONStatus(w, http.StatusOK, p)
}

// handleGetArenaMe serves the caller's profile. It runs behind AuthMiddleware.
func handleGetArenaMe(w http.ResponseWriter, r *http.Request) {
	user, _ := GetUserFromContext(r)
	writeArenaProfile(w, user.ID)
}

var errArenaHandleTaken = errors.New("arena handle taken")

// saveArenaProfile creates the player's row if they have none and applies the
// fields that are set. A handle another player has, in any letter case, is
// errArenaHandleTaken; the unique index decides it, so two players racing for
// one handle cannot both get it.
func saveArenaProfile(userID string, handle *string, onLeaderboard *bool) error {
	now := arenaStamp(arenaNow())
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	if err := arenaEnsurePlayer(tx, userID, now); err != nil {
		return err
	}
	set := "updated_at = ?"
	args := []any{now}
	if handle != nil {
		set += ", handle = ?, handle_key = ?"
		args = append(args, *handle, arenaHandleKey(*handle))
	}
	if onLeaderboard != nil {
		set += ", on_leaderboard = ?"
		args = append(args, *onLeaderboard)
	}
	args = append(args, userID)
	if _, err := tx.Exec("UPDATE arena_players SET "+set+" WHERE user_id = ?", args...); err != nil {
		if isUniqueViolation(err) {
			return errArenaHandleTaken
		}
		return err
	}
	return tx.Commit()
}

// handlePatchArenaMe changes the caller's handle and leaderboard choice, and
// answers with the profile as GET /api/arena/me would. It runs behind
// AuthMiddleware.
//
// Every attempt counts against the rate limit, valid or not, so the endpoint
// cannot be used to look up which handles are taken.
func handlePatchArenaMe(w http.ResponseWriter, r *http.Request) {
	user, _ := GetUserFromContext(r)
	if !arenaProfileLimiter.Allow(user.ID) {
		writeError(w, http.StatusTooManyRequests, "", "Too many profile changes. Please wait a few minutes and try again.", nil)
		return
	}

	tooLarge := func() {
		writeError(w, http.StatusRequestEntityTooLarge, "", "Request body is too large", nil)
	}
	if r.ContentLength > arenaProfileMaxBody {
		tooLarge()
		return
	}
	var in struct {
		Handle        json.RawMessage `json:"handle"`
		OnLeaderboard json.RawMessage `json:"on_leaderboard"`
	}
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, arenaProfileMaxBody))
	dec.DisallowUnknownFields()
	err := dec.Decode(&in)
	if err == nil {
		// Nothing may follow the object.
		if err = dec.Decode(&struct{}{}); err == io.EOF {
			err = nil
		} else if err == nil {
			err = errors.New("unexpected data after the JSON object")
		}
	}
	if err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			tooLarge()
			return
		}
		writeError(w, http.StatusBadRequest, "", "Send a JSON object with handle and/or on_leaderboard.", nil)
		return
	}

	var handle *string
	if in.Handle != nil {
		// A handle can be changed, not cleared: null and "" fail like any bad one.
		var s string
		if err := json.Unmarshal(in.Handle, &s); err != nil {
			s = ""
		}
		if why := validateArenaHandle(s); why != "" {
			writeError(w, http.StatusBadRequest, codeHandleInvalid, why, nil)
			return
		}
		handle = &s
	}
	var onLeaderboard *bool
	if in.OnLeaderboard != nil {
		var b bool
		if string(in.OnLeaderboard) == "null" || json.Unmarshal(in.OnLeaderboard, &b) != nil {
			writeError(w, http.StatusBadRequest, "", "on_leaderboard must be true or false.", nil)
			return
		}
		onLeaderboard = &b
	}

	if handle != nil || onLeaderboard != nil {
		switch err := saveArenaProfile(user.ID, handle, onLeaderboard); {
		case errors.Is(err, errArenaHandleTaken):
			writeError(w, http.StatusConflict, codeHandleTaken, "That handle is already taken.", nil)
			return
		case err != nil:
			log.Printf("[ARENA] save profile %s: %v", user.ID, err)
			writeError(w, http.StatusInternalServerError, codeInternal, "Failed to save your profile", nil)
			return
		}
	}
	writeArenaProfile(w, user.ID)
}
