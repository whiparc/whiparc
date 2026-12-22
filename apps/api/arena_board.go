package main

import (
	"database/sql"
	"encoding/base64"
	"errors"
	"log"
	"net/http"
	"strconv"
	"time"
)

// The leaderboard, the points log and the badges.
//
//	GET /api/arena/leaderboard?scope=season|all&cursor=&limit=50
//	GET /api/arena/me/points?cursor=
//
// There is one board: solves made with the CLI count on it and are marked. Pages
// are read by cursor, never by OFFSET.

const (
	arenaPageSize = 50
	arenaScopeAll = "all"

	arenaSourceWeb = "web"
	arenaSourceCLI = "cli"
)

type arenaBoardRow struct {
	Rank   int    `json:"rank"`
	Handle string `json:"handle"`
	Streak int    `json:"streak"`
	Solved int    `json:"solved"`
	Points int    `json:"points"`
	// CLI is how many of the solves were graded on the player's own machine.
	CLI int  `json:"cli,omitempty"`
	You bool `json:"you,omitempty"`

	userID string
}

type arenaBoard struct {
	Scope  string          `json:"scope"`
	Season string          `json:"season"`
	Rows   []arenaBoardRow `json:"rows"`
	// You is the caller's row, when they are on the board.
	You        *arenaBoardRow `json:"you,omitempty"`
	Players    int            `json:"players"`
	NextCursor string         `json:"next_cursor,omitempty"`
}

func registerArenaBoardRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/arena/leaderboard", enableCORS(handleArenaLeaderboard))
	mux.Handle("GET /api/arena/me/points", AuthMiddleware(http.HandlerFunc(handleArenaPointsLog)))
}

// arenaBoardQuery selects board rows of one scope. The points column is picked
// from the two constants, never from the request.
type arenaBoardQuery struct {
	column string
	where  string
}

func newArenaBoardQuery(scope string) arenaBoardQuery {
	q := arenaBoardQuery{column: "points_season"}
	if scope == arenaScopeAll {
		q.column = "points_total"
	}
	q.where = "p.handle IS NOT NULL AND p.on_leaderboard = TRUE AND u.email_verified = TRUE AND p." + q.column + " > 0"
	return q
}

// ahead is the SQL for "p ranks above the player joined as me".
func (q arenaBoardQuery) ahead(p, me string) string {
	c := q.column
	return "(" + p + "." + c + " > " + me + "." + c + " OR (" + p + "." + c + " = " + me + "." + c + " AND (" +
		p + ".points_reached_at < " + me + ".points_reached_at OR (" + p + ".points_reached_at = " + me + ".points_reached_at AND " +
		p + ".user_id < " + me + ".user_id))))"
}

func (q arenaBoardQuery) rows(join, where string, limit int, args ...any) ([]arenaBoardRow, error) {
	rows, err := db.Query(`SELECT p.user_id, p.handle, p.streak_current, COALESCE(p.last_pass_day, ''), p.solved, p.`+q.column+`,
		(SELECT COUNT(*) FROM arena_points s WHERE s.user_id = p.user_id AND s.kind = 'solve' AND s.source = 'cli')
		FROM arena_players p JOIN users u ON u.id = p.user_id `+join+`
		WHERE `+q.where+where+`
		ORDER BY p.`+q.column+` DESC, p.points_reached_at, p.user_id LIMIT `+strconv.Itoa(limit), args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []arenaBoardRow{}
	now := arenaNow()
	for rows.Next() {
		var row arenaBoardRow
		var last string
		if err := rows.Scan(&row.userID, &row.Handle, &row.Streak, &last, &row.Solved, &row.Points, &row.CLI); err != nil {
			return nil, err
		}
		row.Streak = arenaStreakNow(row.Streak, last, now)
		out = append(out, row)
	}
	return out, rows.Err()
}

// rank is the player's place, or 0 if they are not on this board.
func (q arenaBoardQuery) rank(userID string) (int, error) {
	var ahead int
	var on int
	if err := db.QueryRow(`SELECT COUNT(*) FROM arena_players p JOIN users u ON u.id = p.user_id WHERE `+q.where+` AND p.user_id = ?`,
		userID).Scan(&on); err != nil || on == 0 {
		return 0, err
	}
	err := db.QueryRow(`SELECT COUNT(*) FROM arena_players p JOIN users u ON u.id = p.user_id JOIN arena_players me ON me.user_id = ?
		WHERE `+q.where+` AND `+q.ahead("p", "me"), userID).Scan(&ahead)
	return ahead + 1, err
}

func buildArenaBoard(scope, after, userID string, limit int) (arenaBoard, error) {
	board := arenaBoard{Scope: scope, Season: arenaSeason}
	q := newArenaBoardQuery(scope)
	if err := db.QueryRow(`SELECT COUNT(*) FROM arena_players p JOIN users u ON u.id = p.user_id WHERE ` + q.where).Scan(&board.Players); err != nil {
		return board, err
	}
	var rows []arenaBoardRow
	var err error
	if after == "" {
		rows, err = q.rows("", "", limit+1)
	} else {
		rows, err = q.rows("JOIN arena_players last ON last.user_id = ?", " AND "+q.ahead("last", "p"), limit+1, after)
	}
	if err != nil {
		return board, err
	}
	if len(rows) > limit {
		rows = rows[:limit]
		board.NextCursor = base64.RawURLEncoding.EncodeToString([]byte(rows[limit-1].userID))
	}
	if len(rows) > 0 {
		first, err := q.rank(rows[0].userID)
		if err != nil {
			return board, err
		}
		for i := range rows {
			rows[i].Rank = first + i
			rows[i].You = rows[i].userID == userID
		}
	}
	board.Rows = rows

	if userID != "" {
		rank, err := q.rank(userID)
		if err != nil {
			return board, err
		}
		if rank > 0 {
			own, err := q.rows("", " AND p.user_id = ?", 1, userID)
			if err != nil {
				return board, err
			}
			if len(own) == 1 {
				own[0].Rank, own[0].You = rank, true
				board.You = &own[0]
			}
		}
	}
	return board, nil
}

// arenaCursor reads a cursor made by base64 of an id, or "".
func arenaCursor(r *http.Request) (string, bool) {
	raw, err := base64.RawURLEncoding.DecodeString(r.URL.Query().Get("cursor"))
	return string(raw), err == nil && len(raw) <= 200
}

func handleArenaLeaderboard(w http.ResponseWriter, r *http.Request) {
	scope := r.URL.Query().Get("scope")
	if scope != arenaScopeAll {
		scope = "season"
	}
	limit, err := strconv.Atoi(r.URL.Query().Get("limit"))
	if err != nil || limit < 1 || limit > arenaPageSize {
		limit = arenaPageSize
	}
	after, ok := arenaCursor(r)
	if !ok {
		writeError(w, http.StatusBadRequest, "", "Unknown cursor.", nil)
		return
	}
	userID := ""
	if claims, ok := optionalUser(r); ok {
		userID = claims.ID
	}
	board, err := buildArenaBoard(scope, after, userID, limit)
	if err != nil {
		log.Printf("[ARENA] leaderboard: %v", err)
		writeError(w, http.StatusInternalServerError, codeInternal, "Failed to load the leaderboard", nil)
		return
	}
	writeArenaJSON(w, r, http.StatusOK, board)
}

/* --------------------------------------------------------------- points log */

type arenaPointsEntry struct {
	At     time.Time `json:"at"`
	Kind   string    `json:"kind"`
	Points int       `json:"points"`
	// Case is the case solved, or the day's case for a daily bonus.
	Case *arenaCaseRef `json:"case,omitempty"`
}

func arenaPointsPage(userID, after string) ([]arenaPointsEntry, string, error) {
	where, args := "", []any{userID}
	if after != "" {
		var one int
		err := db.QueryRow("SELECT 1 FROM arena_points WHERE id = ? AND user_id = ?", after, userID).Scan(&one)
		if errors.Is(err, sql.ErrNoRows) {
			return []arenaPointsEntry{}, "", nil
		}
		if err != nil {
			return nil, "", err
		}
		where = ` AND (p.created_at < (SELECT created_at FROM arena_points WHERE id = ?)
			OR (p.created_at = (SELECT created_at FROM arena_points WHERE id = ?) AND p.id < ?))`
		args = append(args, after, after, after)
	}
	rows, err := db.Query(`SELECT p.id, p.created_at, p.kind, p.points, c.slug, c.num, c.title
		FROM arena_points p LEFT JOIN arena_cases c ON c.id = p.case_id
		WHERE p.user_id = ?`+where+` ORDER BY p.created_at DESC, p.id DESC LIMIT `+strconv.Itoa(arenaPageSize+1), args...)
	if err != nil {
		return nil, "", err
	}
	defer rows.Close()
	entries, ids := []arenaPointsEntry{}, []string{}
	for rows.Next() {
		var e arenaPointsEntry
		var id string
		var slug, title sql.NullString
		var num sql.NullInt64
		if err := rows.Scan(&id, &e.At, &e.Kind, &e.Points, &slug, &num, &title); err != nil {
			return nil, "", err
		}
		if slug.Valid {
			e.Case = &arenaCaseRef{Slug: slug.String, Num: int(num.Int64), Title: title.String}
		}
		entries, ids = append(entries, e), append(ids, id)
	}
	next := ""
	if len(entries) > arenaPageSize {
		entries = entries[:arenaPageSize]
		next = base64.RawURLEncoding.EncodeToString([]byte(ids[arenaPageSize-1]))
	}
	return entries, next, rows.Err()
}

func handleArenaPointsLog(w http.ResponseWriter, r *http.Request) {
	user, _ := GetUserFromContext(r)
	after, ok := arenaCursor(r)
	if !ok {
		writeError(w, http.StatusBadRequest, "", "Unknown cursor.", nil)
		return
	}
	entries, next, err := arenaPointsPage(user.ID, after)
	if err != nil {
		writeArenaAttemptError(w, "points log", err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSONStatus(w, http.StatusOK, map[string]any{"entries": entries, "next_cursor": next})
}

/* ------------------------------------------------------------------- badges */

const (
	arenaBadgeFirstBlood = "first_blood"
	arenaBadgeTerraform  = "terraform_novice"
	arenaBadgeStreak     = "streak_7"
	arenaBadgeTopWeek    = "top_10_week"

	// arenaTopWeekPlayers is how many players must have scored in a week before
	// its top tenth means anything.
	arenaTopWeekPlayers = 10
)

// arenaBadges is the badges the player has, each a rule read from the ledger,
// so there is nothing to keep in step.
func arenaBadges(userID string, bestStreak int) ([]string, error) {
	badges := []string{}
	var solves, terraform int
	if err := db.QueryRow(`SELECT COUNT(*), COALESCE(SUM(CASE WHEN LOWER(c.category) IN ('terraform', 'iac') THEN 1 ELSE 0 END), 0)
		FROM arena_points p LEFT JOIN arena_cases c ON c.id = p.case_id WHERE p.user_id = ? AND p.kind = 'solve'`,
		userID).Scan(&solves, &terraform); err != nil {
		return nil, err
	}
	if solves > 0 {
		badges = append(badges, arenaBadgeFirstBlood)
	}
	if terraform > 0 {
		badges = append(badges, arenaBadgeTerraform)
	}
	if bestStreak >= 7 {
		badges = append(badges, arenaBadgeStreak)
	}

	week := arenaStamp(arenaWeekStart(arenaNow()))
	var mine, scorers int
	if err := db.QueryRow("SELECT COALESCE(SUM(points), 0) FROM arena_points WHERE user_id = ? AND created_at >= ?",
		userID, week).Scan(&mine); err != nil {
		return nil, err
	}
	if mine > 0 {
		var ahead int
		if err := db.QueryRow(`SELECT COUNT(*), COALESCE(SUM(CASE WHEN total > ? THEN 1 ELSE 0 END), 0) FROM
			(SELECT SUM(points) AS total FROM arena_points WHERE created_at >= ? GROUP BY user_id) AS week_totals`,
			mine, week).Scan(&scorers, &ahead); err != nil {
			return nil, err
		}
		if scorers >= arenaTopWeekPlayers && (ahead+1)*10 <= scorers {
			badges = append(badges, arenaBadgeTopWeek)
		}
	}
	return badges, nil
}
