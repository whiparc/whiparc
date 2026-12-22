package main

import (
	"errors"
	"fmt"
	"io"
	"log"
	"time"
)

// The Arena player store: the points ledger, the per-day activity counts and the
// cached totals on arena_players (migration 20).
//
// Nothing here is reachable from a route. No endpoint accepts a result: the
// helpers are for the code that will judge attempts, and a case can only be
// scored through arenaAwardSolve.

// arenaSeason is the current season. There is one; seasons are not implemented.
const arenaSeason = "s1"

// What a row in arena_points is for. Only solves are awarded so far.
const (
	arenaPointsSolve  = "solve"
	arenaPointsDaily  = "daily"
	arenaPointsStreak = "streak"
)

const arenaDayLayout = "2006-01-02"

// arenaNow is the clock the profile code reads, so tests can move it.
var arenaNow = func() time.Time { return time.Now().UTC() }

// arenaDay is the UTC calendar day a moment falls on.
func arenaDay(t time.Time) string { return t.UTC().Format(arenaDayLayout) }

// arenaStamp is a moment as stored: UTC, microseconds, which is what Postgres
// keeps and what keeps SQLite's text ordering true to the time order.
func arenaStamp(t time.Time) time.Time { return t.UTC().Truncate(time.Microsecond) }

// arenaEnsurePlayer gives the user a default arena_players row if they have none.
func arenaEnsurePlayer(tx *dbTx, userID string, at time.Time) error {
	_, err := tx.Exec(
		`INSERT INTO arena_players (user_id, season, created_at, updated_at) VALUES (?, ?, ?, ?)
		 ON CONFLICT (user_id) DO NOTHING`,
		userID, arenaSeason, arenaStamp(at), arenaStamp(at))
	return err
}

// arenaBumpDay adds one run or one solve to the user's count for the day.
func arenaBumpDay(tx *dbTx, userID, day string, runs, solves int) error {
	_, err := tx.Exec(
		`INSERT INTO arena_daily (user_id, day, runs, solves) VALUES (?, ?, ?, ?)
		 ON CONFLICT (user_id, day) DO UPDATE
		 SET runs = arena_daily.runs + excluded.runs, solves = arena_daily.solves + excluded.solves`,
		userID, day, runs, solves)
	return err
}

// arenaAwardSolve scores a solved case for a player: one ledger row, and the
// cached totals, solved count and today's solves move with it, all or nothing.
// A case already solved by that player is a no-op and reports false, so calling
// it twice for the same solve is safe. points is the case's value; attemptID
// may be empty.
//
// A streak is not touched: the streak rule is not decided yet.
func arenaAwardSolve(userID, caseID, attemptID string, points int, at time.Time) (bool, error) {
	if userID == "" || caseID == "" {
		return false, errors.New("arena award needs a user and a case")
	}
	if points < 0 {
		return false, fmt.Errorf("arena award of %d points", points)
	}
	tx, err := db.Begin()
	if err != nil {
		return false, err
	}
	defer func() { _ = tx.Rollback() }()

	ok, err := arenaAwardSolveTx(tx, userID, caseID, attemptID, points, at)
	if err != nil || !ok {
		return false, err
	}
	if err := tx.Commit(); err != nil {
		return false, err
	}
	return true, nil
}

// arenaAwardSolveTx is arenaAwardSolve inside the caller's transaction, which
// also writes what else a passing Run changes.
func arenaAwardSolveTx(tx *dbTx, userID, caseID, attemptID string, points int, at time.Time) (bool, error) {
	at = arenaStamp(at)
	var attempt any
	if attemptID != "" {
		attempt = attemptID
	}
	res, err := tx.Exec(
		`INSERT INTO arena_points (id, user_id, case_id, attempt_id, kind, points, season, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT DO NOTHING`,
		"pts_"+generateRandomHex(12), userID, caseID, attempt, arenaPointsSolve, points, arenaSeason, at)
	if err != nil {
		return false, err
	}
	if n, err := res.RowsAffected(); err != nil {
		return false, err
	} else if n == 0 {
		return false, nil // already solved
	}

	if err := arenaEnsurePlayer(tx, userID, at); err != nil {
		return false, err
	}
	// The rank tiebreak moves only when the total does.
	update := `UPDATE arena_players
		SET points_total = points_total + ?, points_season = points_season + ?, season = ?,
		    solved = solved + 1, last_active_day = ?, updated_at = ?`
	args := []any{points, points, arenaSeason, arenaDay(at), at}
	if points > 0 {
		update += ", points_reached_at = ?"
		args = append(args, at)
	}
	update += " WHERE user_id = ?"
	args = append(args, userID)
	if _, err := tx.Exec(update, args...); err != nil {
		return false, err
	}
	if err := arenaBumpDay(tx, userID, arenaDay(at), 0, 1); err != nil {
		return false, err
	}
	return true, nil
}

// arenaRecordRun counts one run on the player's day and marks them active.
func arenaRecordRun(userID string, at time.Time) error {
	if userID == "" {
		return errors.New("arena run needs a user")
	}
	at = arenaStamp(at)

	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	if err := arenaEnsurePlayer(tx, userID, at); err != nil {
		return err
	}
	if _, err := tx.Exec("UPDATE arena_players SET last_active_day = ?, updated_at = ? WHERE user_id = ?",
		arenaDay(at), at, userID); err != nil {
		return err
	}
	if err := arenaBumpDay(tx, userID, arenaDay(at), 1, 0); err != nil {
		return err
	}
	return tx.Commit()
}

// solvedArenaCases returns the ids of the cases a player has solved, read from
// the points ledger. Its rows are closed before it returns, so a caller may
// query again straight away (SQLite has one connection).
func solvedArenaCases(userID string) (map[string]bool, error) {
	rows, err := db.Query("SELECT case_id FROM arena_points WHERE user_id = ? AND kind = ?", userID, arenaPointsSolve)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	solved := map[string]bool{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		solved[id] = true
	}
	return solved, rows.Err()
}

// The cached columns of arena_players that the ledger and the daily counts
// decide, each as the query that computes it. arena-recount sets them and
// checks them against these. The streak columns are not here: no rule computes
// them yet, so nothing may reset them.
const (
	arenaOwnPoints = "SELECT %s FROM arena_points WHERE arena_points.user_id = arena_players.user_id"
	arenaOwnDays   = "SELECT MAX(day) FROM arena_daily WHERE arena_daily.user_id = arena_players.user_id"
)

var (
	arenaRecountTotal   = "COALESCE((" + fmt.Sprintf(arenaOwnPoints, "SUM(points)") + "), 0)"
	arenaRecountSeason  = "COALESCE((" + fmt.Sprintf(arenaOwnPoints, "SUM(points)") + " AND arena_points.season = ?), 0)"
	arenaRecountSolved  = "(" + fmt.Sprintf(arenaOwnPoints, "COUNT(*)") + " AND arena_points.kind = 'solve')"
	arenaRecountReached = "(" + fmt.Sprintf(arenaOwnPoints, "MAX(created_at)") + ")"
	arenaRecountDay     = "(" + arenaOwnDays + ")"
)

// arenaRecount rebuilds the cached columns of every arena_players row from
// arena_points and arena_daily, and gives a row to anyone who has points or
// activity but none. Handles, the leaderboard choice and streaks are left as
// they are. It returns how many players there are and how many of them had a
// cache that disagreed with the ledger (all of them are rewritten).
func arenaRecount() (players, corrected int, err error) {
	tx, err := db.Begin()
	if err != nil {
		return 0, 0, err
	}
	defer func() { _ = tx.Rollback() }()

	// Read the ids first and close the rows: the inserts below use the same
	// connection.
	rows, err := tx.Query(`SELECT user_id FROM
		(SELECT user_id FROM arena_points UNION SELECT user_id FROM arena_daily) AS players_seen
		WHERE user_id NOT IN (SELECT user_id FROM arena_players)`)
	if err != nil {
		return 0, 0, err
	}
	var missing []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return 0, 0, err
		}
		missing = append(missing, id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, 0, err
	}
	now := arenaNow()
	for _, id := range missing {
		if err := arenaEnsurePlayer(tx, id, now); err != nil {
			return 0, 0, err
		}
	}

	// A NULL-safe inequality is not spelled the same in SQLite and Postgres, so
	// the two nullable columns are compared with their NULL cases written out.
	if err := tx.QueryRow(`SELECT COUNT(*) FROM arena_players WHERE
		points_total <> `+arenaRecountTotal+` OR
		points_season <> `+arenaRecountSeason+` OR
		solved <> `+arenaRecountSolved+` OR
		(points_reached_at IS NULL) <> (`+arenaRecountReached+` IS NULL) OR
		(last_active_day IS NULL) <> (`+arenaRecountDay+` IS NULL) OR
		last_active_day <> `+arenaRecountDay, arenaSeason).Scan(&corrected); err != nil {
		return 0, 0, err
	}
	if _, err := tx.Exec(`UPDATE arena_players SET
		points_total = `+arenaRecountTotal+`,
		points_season = `+arenaRecountSeason+`,
		solved = `+arenaRecountSolved+`,
		points_reached_at = `+arenaRecountReached+`,
		last_active_day = `+arenaRecountDay+`,
		updated_at = ?`, arenaSeason, arenaStamp(now)); err != nil {
		return 0, 0, err
	}
	if err := tx.QueryRow("SELECT COUNT(*) FROM arena_players").Scan(&players); err != nil {
		return 0, 0, err
	}
	if err := tx.Commit(); err != nil {
		return 0, 0, err
	}
	return players, corrected, nil
}

const arenaRecountUsage = "usage: arena-recount"

// runArenaRecountCommand is the arena-recount subcommand: it rebuilds the
// cached player totals from the points ledger. Run it after anything edits
// arena_points by hand, or to check that the cache has not drifted.
func runArenaRecountCommand(args []string, out io.Writer) int {
	if len(args) != 0 {
		fmt.Fprintln(out, arenaRecountUsage)
		return 2
	}
	players, corrected, err := arenaRecount()
	if err != nil {
		log.Printf("[ARENA] recount: %v", err)
		fmt.Fprintf(out, "arena-recount failed, nothing was changed: %v\n", err)
		return 1
	}
	fmt.Fprintf(out, "recounted %d players; %d had totals that did not match the ledger\n", players, corrected)
	return 0
}
