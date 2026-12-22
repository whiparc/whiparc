package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"regexp"
	"slices"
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
	Rank       *int        `json:"rank"`
	Percentile *int        `json:"percentile"`
	Solved     int         `json:"solved"`
	Streak     arenaStreak `json:"streak"`
	// Activity is the last 84 days, oldest first: runs and solves together, one
	// number a day, ending today.
	Activity []int    `json:"activity"`
	Badges   []string `json:"badges"`
	Plan     string   `json:"plan"`
	// Hosted is null for a player with no hosted time limit.
	Hosted   *arenaHosted  `json:"hosted"`
	Daily    *arenaDaily   `json:"daily"`
	Progress arenaProgress `json:"progress"`
}

type arenaStreak struct {
	Current int `json:"current"`
	Best    int `json:"best"`
	// Week is this week's days, Monday first: true where a Run passed.
	Week  [7]bool `json:"week"`
	Today bool    `json:"today"`
	// NextMilestone is 0 past the last one.
	NextMilestone int       `json:"next_milestone"`
	Bonus         int       `json:"bonus"`
	EndsAt        time.Time `json:"ends_at"`
}

type arenaDaily struct {
	arenaCaseRef
	Category   string    `json:"category"`
	Difficulty string    `json:"difficulty"`
	Points     int       `json:"points"`
	Bonus      int       `json:"bonus"`
	Done       bool      `json:"done"`
	ResetsAt   time.Time `json:"resets_at"`
}

// arenaProgress is which cases the player has solved and which they are on; the
// public case list carries neither.
type arenaProgress struct {
	Solved  []string `json:"solved"`
	Current string   `json:"current,omitempty"`
	// CLI is the solved cases that were closed with the CLI.
	CLI []string `json:"cli"`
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
		Badges:              []string{},
		Progress:            arenaProgress{Solved: []string{}, CLI: []string{}},
	}

	var verified bool
	if err := db.QueryRow("SELECT email_verified FROM users WHERE id = ?", userID).Scan(&verified); err != nil {
		return p, err
	}

	var handle sql.NullString
	var lastPass string
	err := db.QueryRow(
		`SELECT handle, on_leaderboard, points_total, points_season, solved, streak_current, streak_best, COALESCE(last_pass_day, '')
		 FROM arena_players WHERE user_id = ?`, userID,
	).Scan(&handle, &p.OnLeaderboard, &p.Points.Total, &p.Points.Season, &p.Solved, &p.Streak.Current, &p.Streak.Best, &lastPass)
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

	now := arenaNow()
	p.Streak.Current = arenaStreakNow(p.Streak.Current, lastPass, now)
	p.Streak.Today = lastPass == arenaDay(now)
	p.Streak.Bonus = arenaStreakBonus()
	p.Streak.EndsAt = arenaDayStart(now).AddDate(0, 0, 1)
	for _, m := range arenaStreakMilestones() {
		if m > p.Streak.Current {
			p.Streak.NextMilestone = m
			break
		}
	}
	if p.Streak.Week, err = arenaPassWeek(userID, now); err != nil {
		return p, err
	}
	if p.Activity, err = arenaActivity(userID, now); err != nil {
		return p, err
	}
	if p.Badges, err = arenaBadges(userID, p.Streak.Best); err != nil {
		return p, err
	}
	p.Plan = arenaPlan(userID)
	if p.Hosted, err = arenaHostedTime(userID); err != nil {
		return p, err
	}
	return p, addArenaCaseProgress(&p, userID, now)
}

// addArenaCaseProgress sets the player's solved and current cases and the case
// of the day.
func addArenaCaseProgress(p *arenaProfile, userID string, now time.Time) error {
	current, cases, err := arenaCurrentCase(userID)
	if err != nil {
		return err
	}
	if current != nil {
		p.Progress.Current = current.Slug
	}
	for _, c := range cases {
		if c.Status == arenaProgressSolved {
			p.Progress.Solved = append(p.Progress.Solved, c.Slug)
		}
	}
	rows, err := db.Query("SELECT case_id FROM arena_points WHERE user_id = ? AND kind = ? AND source = 'cli'", userID, arenaPointsSolve)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return err
		}
		if i := slices.IndexFunc(cases, func(c arenaCaseSummary) bool { return c.id == id }); i >= 0 {
			p.Progress.CLI = append(p.Progress.CLI, cases[i].Slug)
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}

	c, ok := arenaDailyCase(cases, now)
	if !ok {
		return nil
	}
	var done int
	if err := db.QueryRow("SELECT COUNT(*) FROM arena_points WHERE user_id = ? AND kind = ? AND day = ?",
		userID, arenaPointsDaily, arenaDay(now)).Scan(&done); err != nil {
		return err
	}
	p.Daily = &arenaDaily{
		arenaCaseRef: arenaCaseRef{Slug: c.Slug, Num: c.Num, Title: c.Title},
		Category:     c.Category, Difficulty: c.Difficulty, Points: c.Points,
		Bonus: arenaDailyBonus(), Done: done > 0, ResetsAt: arenaDayStart(now).AddDate(0, 0, 1),
	}
	return nil
}

// arenaPassWeek is which days of this week had a passing Run.
func arenaPassWeek(userID string, now time.Time) ([7]bool, error) {
	var week [7]bool
	monday := arenaWeekStart(now)
	rows, err := db.Query("SELECT day FROM arena_daily WHERE user_id = ? AND day >= ? AND passes > 0", userID, arenaDay(monday))
	if err != nil {
		return week, err
	}
	defer rows.Close()
	for rows.Next() {
		var day string
		if err := rows.Scan(&day); err != nil {
			return week, err
		}
		for i := range week {
			if arenaDay(monday.AddDate(0, 0, i)) == day {
				week[i] = true
			}
		}
	}
	return week, rows.Err()
}

// arenaActivity returns runs plus solves for each of the last 84 UTC days ending
// with the day of now, oldest first.
func arenaActivity(userID string, now time.Time) ([]int, error) {
	first := now.UTC().AddDate(0, 0, -(arenaActivityDays - 1))
	rows, err := db.Query("SELECT day, runs, solves FROM arena_daily WHERE user_id = ? AND day >= ? AND day <= ?",
		userID, arenaDay(first), arenaDay(now))
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	byDay := map[string]int{}
	for rows.Next() {
		var day string
		var runs, solves int
		if err := rows.Scan(&day, &runs, &solves); err != nil {
			return nil, err
		}
		byDay[day] = runs + solves
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	days := make([]int, arenaActivityDays)
	for i := range days {
		days[i] = byDay[arenaDay(first.AddDate(0, 0, i))]
	}
	return days, nil
}

func writeArenaProfile(w http.ResponseWriter, r *http.Request, userID string) {
	p, err := buildArenaProfile(userID)
	if err != nil {
		log.Printf("[ARENA] profile %s: %v", userID, err)
		writeError(w, http.StatusInternalServerError, codeInternal, "Failed to load your profile", nil)
		return
	}
	writeArenaJSON(w, r, http.StatusOK, p)
}

// handleGetArenaMe serves the caller's profile. It runs behind AuthMiddleware.
func handleGetArenaMe(w http.ResponseWriter, r *http.Request) {
	user, _ := GetUserFromContext(r)
	writeArenaProfile(w, r, user.ID)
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
	writeArenaProfile(w, r, user.ID)
}
