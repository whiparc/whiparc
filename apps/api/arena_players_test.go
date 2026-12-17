package main

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"
)

// --- helpers ---------------------------------------------------------------

// meRequest sends a request to /api/arena/me through the same chain the server
// uses (CORS, error handling, the mux), asking for JSON errors.
func meRequest(t *testing.T, method, body, token string) *httptest.ResponseRecorder {
	t.Helper()
	var rd io.Reader
	if body != "" {
		rd = strings.NewReader(body)
	}
	r := httptest.NewRequest(method, "/api/arena/me", rd)
	return serveMe(r, token)
}

func serveMe(r *http.Request, token string) *httptest.ResponseRecorder {
	r.Header.Set(errorFormatHeader, "json")
	if token != "" {
		r.Header.Set("Authorization", "Bearer "+token)
	}
	mux := http.NewServeMux()
	registerArenaRoutes(mux)
	w := httptest.NewRecorder()
	apiHandler(mux).ServeHTTP(w, r)
	return w
}

func decodeProfile(t *testing.T, w *httptest.ResponseRecorder) arenaProfile {
	t.Helper()
	if w.Code != http.StatusOK {
		t.Fatalf("profile: %d %s", w.Code, w.Body.String())
	}
	var p arenaProfile
	if err := json.Unmarshal(w.Body.Bytes(), &p); err != nil {
		t.Fatal(err)
	}
	return p
}

func verifyEmail(t *testing.T, id string) {
	t.Helper()
	if _, err := db.Exec("UPDATE users SET email_verified = TRUE WHERE id = ?", id); err != nil {
		t.Fatal(err)
	}
}

// verifiedPlayer is a signed-in player whose email is verified in the database.
func verifiedPlayer(t *testing.T, id string) string {
	t.Helper()
	token := signedInPlayer(t, id)
	verifyEmail(t, id)
	return token
}

func caseID(t *testing.T, slug string) string {
	t.Helper()
	var id string
	if err := db.QueryRow("SELECT id FROM arena_cases WHERE slug = ?", slug).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

func award(t *testing.T, user, caseID string, points int, at time.Time) bool {
	t.Helper()
	ok, err := arenaAwardSolve(user, caseID, "", points, at)
	if err != nil {
		t.Fatalf("award %s %s: %v", user, caseID, err)
	}
	return ok
}

func setHandle(t *testing.T, user, handle string) {
	t.Helper()
	if err := saveArenaProfile(user, &handle, nil); err != nil {
		t.Fatalf("handle %s for %s: %v", handle, user, err)
	}
}

func withArenaClock(t *testing.T, now time.Time) {
	t.Helper()
	old := arenaNow
	arenaNow = func() time.Time { return now }
	t.Cleanup(func() { arenaNow = old })
}

func countRows(t *testing.T, table string) int {
	t.Helper()
	var n int
	if err := db.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

type playerRow struct {
	total, season, solved, streakNow, streakBest int
	lastDay                                      sql.NullString
	reachedSet                                   bool
	onLeaderboard                                bool
	handle                                       sql.NullString
}

func readPlayer(t *testing.T, id string) playerRow {
	t.Helper()
	var p playerRow
	var reached sql.NullString
	if err := db.QueryRow(`SELECT points_total, points_season, solved, streak_current, streak_best, last_active_day,
		points_reached_at, on_leaderboard, handle FROM arena_players WHERE user_id = ?`, id).
		Scan(&p.total, &p.season, &p.solved, &p.streakNow, &p.streakBest, &p.lastDay, &reached, &p.onLeaderboard, &p.handle); err != nil {
		t.Fatalf("player %s: %v", id, err)
	}
	p.reachedSet = reached.Valid
	return p
}

func readDay(t *testing.T, user, day string) (runs, solves int) {
	t.Helper()
	err := db.QueryRow("SELECT runs, solves FROM arena_daily WHERE user_id = ? AND day = ?", user, day).Scan(&runs, &solves)
	if err != nil && err != sql.ErrNoRows {
		t.Fatal(err)
	}
	return
}

// --- migration 20 ----------------------------------------------------------

func TestArenaPlayerMigration(t *testing.T) {
	withTestDB(t)
	if n := count(t, "SELECT COUNT(*) FROM schema_migrations WHERE version = 20"); n != 1 {
		t.Fatalf("migration 20 recorded %d times", n)
	}
	if _, err := db.Exec("INSERT INTO arena_players (user_id) VALUES ('u1')"); err != nil {
		t.Fatal(err)
	}
	p := readPlayer(t, "u1")
	if !p.onLeaderboard || p.total != 0 || p.season != 0 || p.solved != 0 || p.handle.Valid || p.reachedSet {
		t.Fatalf("defaults: %+v", p)
	}
	var season string
	if err := db.QueryRow("SELECT season FROM arena_players WHERE user_id = 'u1'").Scan(&season); err != nil || season != "s1" {
		t.Fatalf("season default %q %v", season, err)
	}

	// Players without a handle do not collide on the NULL key; a handle is
	// unique by its lowercase key.
	if _, err := db.Exec("INSERT INTO arena_players (user_id) VALUES ('u2')"); err != nil {
		t.Fatalf("two players without a handle: %v", err)
	}
	if _, err := db.Exec("UPDATE arena_players SET handle = 'Ann', handle_key = 'ann' WHERE user_id = 'u1'"); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec("UPDATE arena_players SET handle = 'ANN', handle_key = 'ann' WHERE user_id = 'u2'"); err == nil {
		t.Fatal("the same handle_key was accepted twice")
	}

	// A case can be solved once per player; other kinds are not held to that.
	ins := func(id, user, kase, kind string) error {
		_, err := db.Exec("INSERT INTO arena_points (id, user_id, case_id, kind, points, season) VALUES (?, ?, ?, ?, 10, 's1')", id, user, kase, kind)
		return err
	}
	if err := ins("p1", "u1", "c1", "solve"); err != nil {
		t.Fatal(err)
	}
	if err := ins("p2", "u1", "c1", "solve"); err == nil {
		t.Fatal("a second solve of one case was accepted")
	}
	for i, kind := range []string{"daily", "daily", "streak"} {
		if err := ins(fmt.Sprintf("q%d", i), "u1", "c1", kind); err != nil {
			t.Fatalf("%s row: %v", kind, err)
		}
	}
	if err := ins("p3", "u2", "c1", "solve"); err != nil {
		t.Fatalf("another player solving the same case: %v", err)
	}
	if err := ins("p4", "u1", "c2", "bonus"); err == nil {
		t.Fatal("an unknown kind was accepted")
	}

	if _, err := db.Exec("INSERT INTO arena_daily (user_id, day) VALUES ('u1', '2026-12-01')"); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec("INSERT INTO arena_daily (user_id, day) VALUES ('u1', '2026-12-01')"); err == nil {
		t.Fatal("a second daily row for one day was accepted")
	}
}

// --- the store -------------------------------------------------------------

func TestArenaAwardSolve(t *testing.T) {
	withTestDB(t)
	at := time.Date(2026, 12, 10, 23, 59, 59, 500_000_000, time.UTC)

	if !award(t, "u1", "case-a", 250, at) {
		t.Fatal("a first solve was not awarded")
	}
	p := readPlayer(t, "u1")
	if p.total != 250 || p.season != 250 || p.solved != 1 || p.lastDay.String != "2026-12-10" || !p.reachedSet || p.streakNow != 0 || p.streakBest != 0 {
		t.Fatalf("after one solve: %+v", p)
	}
	if runs, solves := readDay(t, "u1", "2026-12-10"); runs != 0 || solves != 1 {
		t.Fatalf("day after one solve: runs=%d solves=%d", runs, solves)
	}

	// The same case again changes nothing, whatever the points or time.
	if award(t, "u1", "case-a", 999, at.Add(time.Hour)) {
		t.Fatal("a second solve of the same case was awarded")
	}
	if p2 := readPlayer(t, "u1"); !reflect.DeepEqual(p, p2) {
		t.Fatalf("a no-op award changed the player: %+v -> %+v", p, p2)
	}
	if runs, solves := readDay(t, "u1", "2026-12-10"); runs != 0 || solves != 1 {
		t.Fatalf("day after a duplicate: runs=%d solves=%d", runs, solves)
	}
	if n := count(t, "SELECT COUNT(*) FROM arena_points WHERE user_id = 'u1'"); n != 1 {
		t.Fatalf("%d ledger rows after a duplicate", n)
	}

	// Another case, on the next UTC day, with an attempt id.
	next := at.Add(time.Minute)
	if ok, err := arenaAwardSolve("u1", "case-b", "att_1", 100, next); err != nil || !ok {
		t.Fatalf("second case: %v %v", ok, err)
	}
	p = readPlayer(t, "u1")
	if p.total != 350 || p.season != 350 || p.solved != 2 || p.lastDay.String != "2026-12-11" {
		t.Fatalf("after two solves: %+v", p)
	}
	if _, solves := readDay(t, "u1", "2026-12-11"); solves != 1 {
		t.Fatalf("solves on the second day = %d", solves)
	}
	var attempt sql.NullString
	if err := db.QueryRow("SELECT attempt_id FROM arena_points WHERE case_id = 'case-a'").Scan(&attempt); err != nil || attempt.Valid {
		t.Fatalf("a missing attempt id should be NULL: %v %v", attempt, err)
	}

	// Another player is unaffected and may solve the same case.
	if !award(t, "u2", "case-a", 250, at) {
		t.Fatal("the same case for another player was refused")
	}
	if readPlayer(t, "u1").total != 350 || readPlayer(t, "u2").total != 250 {
		t.Fatal("players share totals")
	}

	if _, err := arenaAwardSolve("u1", "case-c", "", -5, at); err == nil {
		t.Fatal("negative points were awarded")
	}
	if _, err := arenaAwardSolve("", "case-c", "", 5, at); err == nil {
		t.Fatal("an award without a user")
	}
	if n := count(t, "SELECT COUNT(*) FROM arena_points WHERE case_id = 'case-c'"); n != 0 {
		t.Fatalf("a refused award left %d rows", n)
	}
}

// A solve worth nothing is still a solve, but it does not move the player's place.
func TestArenaZeroPointSolveKeepsTheTiebreak(t *testing.T) {
	withTestDB(t)
	first := time.Date(2026, 12, 10, 8, 0, 0, 0, time.UTC)
	award(t, "u1", "case-a", 100, first)
	var before string
	if err := db.QueryRow("SELECT points_reached_at FROM arena_players WHERE user_id = 'u1'").Scan(&before); err != nil {
		t.Fatal(err)
	}
	award(t, "u1", "case-b", 0, first.Add(time.Hour))
	var after string
	if err := db.QueryRow("SELECT points_reached_at FROM arena_players WHERE user_id = 'u1'").Scan(&after); err != nil {
		t.Fatal(err)
	}
	if before != after {
		t.Fatalf("points_reached_at moved from %s to %s without new points", before, after)
	}
	if p := readPlayer(t, "u1"); p.total != 100 || p.solved != 2 {
		t.Fatalf("%+v", p)
	}
}

func TestArenaRecordRun(t *testing.T) {
	withTestDB(t)
	at := time.Date(2026, 12, 10, 9, 0, 0, 0, time.UTC)
	for i := 0; i < 3; i++ {
		if err := arenaRecordRun("u1", at.Add(time.Duration(i)*time.Minute)); err != nil {
			t.Fatal(err)
		}
	}
	if err := arenaRecordRun("u1", at.Add(24*time.Hour)); err != nil {
		t.Fatal(err)
	}
	if runs, solves := readDay(t, "u1", "2026-12-10"); runs != 3 || solves != 0 {
		t.Fatalf("day one: runs=%d solves=%d", runs, solves)
	}
	if runs, _ := readDay(t, "u1", "2026-12-11"); runs != 1 {
		t.Fatalf("day two: runs=%d", runs)
	}
	p := readPlayer(t, "u1")
	if p.lastDay.String != "2026-12-11" || p.total != 0 || p.solved != 0 || p.reachedSet {
		t.Fatalf("a run moved more than activity: %+v", p)
	}

	// A run and a solve on one day share its row.
	award(t, "u1", "case-a", 10, at.Add(2*24*time.Hour))
	if err := arenaRecordRun("u1", at.Add(2*24*time.Hour+time.Minute)); err != nil {
		t.Fatal(err)
	}
	if runs, solves := readDay(t, "u1", "2026-12-12"); runs != 1 || solves != 1 {
		t.Fatalf("shared day: runs=%d solves=%d", runs, solves)
	}
	if err := arenaRecordRun("", at); err == nil {
		t.Fatal("a run without a user")
	}
}

func TestArenaRecount(t *testing.T) {
	withTestDB(t)
	at := time.Date(2026, 12, 10, 9, 0, 0, 0, time.UTC)
	award(t, "u1", "case-a", 100, at)
	award(t, "u1", "case-b", 250, at.Add(2*time.Hour))
	if err := arenaRecordRun("u1", at.Add(time.Minute)); err != nil {
		t.Fatal(err)
	}
	award(t, "u2", "case-a", 100, at)
	setHandle(t, "u1", "Keeper")
	if _, err := db.Exec("UPDATE arena_players SET on_leaderboard = FALSE, streak_current = 4, streak_best = 9 WHERE user_id = 'u1'"); err != nil {
		t.Fatal(err)
	}
	// An older season's points count toward the total but not the season.
	if _, err := db.Exec(`INSERT INTO arena_points (id, user_id, case_id, kind, points, season, created_at)
		VALUES ('old', 'u1', 'case-old', 'solve', 40, 's0', '2026-01-01 00:00:00')`); err != nil {
		t.Fatal(err)
	}
	// Ledger rows for a player who has no row yet.
	if _, err := db.Exec(`INSERT INTO arena_points (id, user_id, case_id, kind, points, season, created_at)
		VALUES ('orphan', 'u3', 'case-a', 'solve', 70, 's1', '2026-12-05 10:00:00')`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec("INSERT INTO arena_daily (user_id, day, runs, solves) VALUES ('u4', '2026-12-06', 2, 0)"); err != nil {
		t.Fatal(err)
	}

	// The cache drifts.
	if _, err := db.Exec(`UPDATE arena_players SET points_total = 9999, points_season = 1, solved = 12,
		last_active_day = '1999-01-01', points_reached_at = NULL WHERE user_id = 'u1'`); err != nil {
		t.Fatal(err)
	}

	players, corrected, err := arenaRecount()
	if err != nil {
		t.Fatal(err)
	}
	// u1 drifted; u3 and u4 were missing (a fresh row is empty, so counts as
	// corrected); u2 was right.
	if players != 4 || corrected != 3 {
		t.Fatalf("players=%d corrected=%d, want 4 and 3", players, corrected)
	}
	p := readPlayer(t, "u1")
	if p.total != 390 || p.season != 350 || p.solved != 3 || p.lastDay.String != "2026-12-10" || !p.reachedSet {
		t.Fatalf("u1 after recount: %+v", p)
	}
	if p.handle.String != "Keeper" || p.onLeaderboard || p.streakNow != 4 || p.streakBest != 9 {
		t.Fatalf("recount touched what it must not: %+v", p)
	}
	if p := readPlayer(t, "u3"); p.total != 70 || p.season != 70 || p.solved != 1 || !p.onLeaderboard || p.handle.Valid {
		t.Fatalf("u3 after recount: %+v", p)
	}
	if p := readPlayer(t, "u4"); p.total != 0 || p.lastDay.String != "2026-12-06" || p.reachedSet {
		t.Fatalf("u4 after recount: %+v", p)
	}
	if p := readPlayer(t, "u2"); p.total != 100 || p.solved != 1 {
		t.Fatalf("u2 after recount: %+v", p)
	}

	// A second pass finds nothing to correct.
	if players, corrected, err := arenaRecount(); err != nil || players != 4 || corrected != 0 {
		t.Fatalf("second recount: %d %d %v", players, corrected, err)
	}

	var out bytes.Buffer
	if code := runArenaRecountCommand(nil, &out); code != 0 || !strings.Contains(out.String(), "recounted 4 players; 0 ") {
		t.Fatalf("command: %d %q", code, out.String())
	}
	out.Reset()
	if code := runArenaRecountCommand([]string{"extra"}, &out); code != 2 || !strings.Contains(out.String(), "usage") {
		t.Fatalf("command with args: %d %q", code, out.String())
	}
}

// --- the Archive reads the ledger ------------------------------------------

func TestArenaSolvesDriveUnlocks(t *testing.T) {
	withTestDB(t)
	seedCatalog(t)
	root := t.TempDir()
	writeCase(t, root, "third-live", 5, "Third", "live")
	importFolder(t, root)
	token := signedInPlayer(t, "usr_arena")
	other := signedInPlayer(t, "usr_other")
	at := time.Date(2026, 12, 10, 9, 0, 0, 0, time.UTC)

	statuses := func(token string) string {
		var s []string
		for _, c := range arenaList(t, token) {
			s = append(s, c.Slug+"="+c.Status)
		}
		return strings.Join(s, " ")
	}
	if got := statuses(token); got != "first-live=current second-live=locked third-live=locked" {
		t.Fatalf("before any solve: %s", got)
	}

	award(t, "usr_arena", caseID(t, "first-live"), 250, at)
	if got := statuses(token); got != "first-live=solved second-live=current third-live=locked" {
		t.Fatalf("after the first: %s", got)
	}
	// Someone else's solve changes nothing for this player.
	if got := statuses(other); got != "first-live=current second-live=locked third-live=locked" {
		t.Fatalf("another player: %s", got)
	}

	if w := arenaRequest(t, "/api/arena/cases/first-live", token); w.Code != http.StatusOK || !strings.Contains(w.Body.String(), `"status":"solved"`) {
		t.Fatalf("a solved case: %d %s", w.Code, w.Body.String())
	}
	if w := arenaRequest(t, "/api/arena/cases/second-live", token); w.Code != http.StatusOK || !strings.Contains(w.Body.String(), `"status":"current"`) {
		t.Fatalf("the current case: %d %s", w.Code, w.Body.String())
	}
	w := arenaRequest(t, "/api/arena/cases/third-live", token)
	body := expectError(t, w, http.StatusForbidden, "CASE_LOCKED", "This case is still locked.")
	details, _ := body["details"].(map[string]any)
	if !reflect.DeepEqual(details["unlocks_after"], map[string]any{"slug": "second-live", "num": float64(2), "title": "Second"}) {
		t.Fatalf("unlocks_after: %v", details)
	}

	// Solving a later case first leaves the earlier one open and the case after
	// it locked.
	award(t, "usr_other", caseID(t, "second-live"), 250, at)
	if got := statuses(other); got != "first-live=current second-live=solved third-live=locked" {
		t.Fatalf("a later case solved first: %s", got)
	}
	expectError(t, arenaRequest(t, "/api/arena/cases/third-live", other), http.StatusForbidden, "CASE_LOCKED", "This case is still locked.")
}

// --- GET /api/arena/me -----------------------------------------------------

func TestArenaProfileRequiresAuth(t *testing.T) {
	withTestDB(t)
	for _, method := range []string{http.MethodGet, http.MethodPatch} {
		body := ""
		if method == http.MethodPatch {
			body = `{"handle":"someone"}`
		}
		expectError(t, meRequest(t, method, body, ""), http.StatusUnauthorized, "AUTH_REQUIRED", "Unauthorized: Authorization token is required")
		if w := meRequest(t, method, body, "not-a-token"); w.Code != http.StatusUnauthorized {
			t.Fatalf("%s with a bad token: %d", method, w.Code)
		}
		if w := meRequest(t, method, body, expiredToken(t)); w.Code != http.StatusUnauthorized {
			t.Fatalf("%s with an expired token: %d", method, w.Code)
		}
	}
	if n := countRows(t, "arena_players"); n != 0 {
		t.Fatalf("refused requests wrote %d players", n)
	}
}

func TestArenaProfileDefaultsAndNeverWrites(t *testing.T) {
	withTestDB(t)
	now := time.Date(2026, 12, 17, 15, 30, 0, 0, time.UTC)
	withArenaClock(t, now)
	token := verifiedPlayer(t, "usr_new")

	w := meRequest(t, http.MethodGet, "", token)
	p := decodeProfile(t, w)
	if p.Handle != nil || !p.OnLeaderboard || p.LeaderboardEligible || !reflect.DeepEqual(p.LeaderboardBlockers, []string{"no_handle"}) ||
		p.Season != "s1" || p.Points.Season != 0 || p.Points.Total != 0 || p.Rank != nil || p.Percentile != nil ||
		p.Solved != 0 || p.Streak.Current != 0 || p.Streak.Best != 0 {
		t.Fatalf("defaults: %s", w.Body.String())
	}
	if w.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("a profile must not be cached: %q", w.Header().Get("Cache-Control"))
	}

	// The exact shape, with null and empty values spelled out.
	var raw map[string]json.RawMessage
	if err := json.Unmarshal(w.Body.Bytes(), &raw); err != nil {
		t.Fatal(err)
	}
	keys := make([]string, 0, len(raw))
	for k := range raw {
		keys = append(keys, k)
	}
	want := []string{"activity", "badges", "handle", "leaderboard_blockers", "leaderboard_eligible", "on_leaderboard",
		"percentile", "points", "rank", "season", "solved", "streak"}
	if len(keys) != len(want) {
		t.Fatalf("keys = %v, want %v", keys, want)
	}
	for _, k := range want {
		if _, ok := raw[k]; !ok {
			t.Fatalf("missing key %q in %s", k, w.Body.String())
		}
	}
	for k, v := range map[string]string{"handle": "null", "rank": "null", "percentile": "null", "badges": "[]",
		"points": `{"season":0,"total":0}`, "streak": `{"current":0,"best":0}`} {
		if string(raw[k]) != v {
			t.Fatalf("%s = %s, want %s", k, raw[k], v)
		}
	}

	// 84 days, oldest first, the last one today (UTC), all zero.
	if len(p.Activity) != 84 || p.Activity[0].Day != "2026-09-25" || p.Activity[83].Day != "2026-12-17" {
		t.Fatalf("activity runs %s to %s over %d days", p.Activity[0].Day, p.Activity[len(p.Activity)-1].Day, len(p.Activity))
	}
	for i, d := range p.Activity {
		if d.Runs != 0 || d.Solves != 0 {
			t.Fatalf("day %d is not empty: %+v", i, d)
		}
		if i > 0 {
			prev, _ := time.Parse("2006-01-02", p.Activity[i-1].Day)
			cur, _ := time.Parse("2006-01-02", d.Day)
			if cur.Sub(prev) != 24*time.Hour {
				t.Fatalf("days %s and %s are not consecutive", p.Activity[i-1].Day, d.Day)
			}
		}
	}

	// Reading never wrote anything, not even for a player who has no row.
	for _, table := range []string{"arena_players", "arena_points", "arena_daily"} {
		if n := countRows(t, table); n != 0 {
			t.Fatalf("GET /me wrote %d rows to %s", n, table)
		}
	}

	// Verification comes from the account, not from what the token claims
	// (signedInPlayer's token says verified; its row says not).
	p = decodeProfile(t, meRequest(t, http.MethodGet, "", signedInPlayer(t, "usr_unverified")))
	if !reflect.DeepEqual(p.LeaderboardBlockers, []string{"no_handle", "email_unverified"}) || p.LeaderboardEligible {
		t.Fatalf("an unverified account: %+v", p.LeaderboardBlockers)
	}
}

func TestArenaProfileActivityWindow(t *testing.T) {
	withTestDB(t)
	now := time.Date(2026, 12, 17, 0, 0, 5, 0, time.UTC)
	withArenaClock(t, now)
	token := verifiedPlayer(t, "usr_act")
	first := now.AddDate(0, 0, -83)

	for _, row := range []struct {
		day         string
		runs, solve int
	}{
		{arenaDay(first.AddDate(0, 0, -1)), 9, 9}, // one day too old
		{arenaDay(first), 2, 1},
		{arenaDay(now.AddDate(0, 0, -1)), 5, 0},
		{arenaDay(now), 1, 1},
		{arenaDay(now.AddDate(0, 0, 1)), 7, 7}, // not yet
	} {
		if _, err := db.Exec("INSERT INTO arena_daily (user_id, day, runs, solves) VALUES ('usr_act', ?, ?, ?)", row.day, row.runs, row.solve); err != nil {
			t.Fatal(err)
		}
	}
	// Someone else's days are not mine.
	if _, err := db.Exec("INSERT INTO arena_daily (user_id, day, runs, solves) VALUES ('usr_else', ?, 4, 4)", arenaDay(now)); err != nil {
		t.Fatal(err)
	}

	p := decodeProfile(t, meRequest(t, http.MethodGet, "", token))
	if len(p.Activity) != 84 || p.Activity[0].Day != arenaDay(first) || p.Activity[83].Day != "2026-12-17" {
		t.Fatalf("window %s to %s (%d)", p.Activity[0].Day, p.Activity[len(p.Activity)-1].Day, len(p.Activity))
	}
	if p.Activity[0] != (arenaActivityDay{Day: arenaDay(first), Runs: 2, Solves: 1}) ||
		p.Activity[82] != (arenaActivityDay{Day: "2026-12-16", Runs: 5}) ||
		p.Activity[83] != (arenaActivityDay{Day: "2026-12-17", Runs: 1, Solves: 1}) {
		t.Fatalf("counts: first %+v, yesterday %+v, today %+v", p.Activity[0], p.Activity[82], p.Activity[83])
	}
	total := 0
	for _, d := range p.Activity {
		total += d.Runs + d.Solves
	}
	if total != 2+1+5+1+1 {
		t.Fatalf("days outside the window or other players leaked in: total %d", total)
	}
}

// --- ranking ---------------------------------------------------------------

func rankedPlayer(t *testing.T, id, handle string, points int, at time.Time) string {
	t.Helper()
	token := verifiedPlayer(t, id)
	setHandle(t, id, handle)
	if points > 0 {
		award(t, id, "case-"+id, points, at)
	}
	return token
}

func rankOf(t *testing.T, token string) (rank, percentile string) {
	t.Helper()
	p := decodeProfile(t, meRequest(t, http.MethodGet, "", token))
	show := func(n *int) string {
		if n == nil {
			return "null"
		}
		return fmt.Sprint(*n)
	}
	return show(p.Rank), show(p.Percentile)
}

// arenaRankingScenario runs on whichever database is current, so SQLite and
// Postgres are held to the same ranking, tie-break and handle rules.
func arenaRankingScenario(t *testing.T) {
	base := time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC)
	withArenaClock(t, base.Add(48*time.Hour))

	a := rankedPlayer(t, "usr_a", "Alpha", 300, base)
	// b and c reach 200 within a millisecond of each other: c got there first.
	b := rankedPlayer(t, "usr_b", "Bravo", 200, base.Add(time.Second+time.Millisecond))
	c := rankedPlayer(t, "usr_c", "Charlie", 200, base.Add(time.Second))
	d := rankedPlayer(t, "usr_d", "Delta", 100, base)
	// e and f reach the same total at the same instant: the lower user id leads.
	e := rankedPlayer(t, "usr_e", "Echo", 50, base)
	f := rankedPlayer(t, "usr_f", "Foxtrot", 50, base)

	// Players who are not ranked, whatever their points: no handle, opted out,
	// email not verified, and no points at all.
	noHandle := verifiedPlayer(t, "usr_nohandle")
	award(t, "usr_nohandle", "case-x", 900, base)
	out := rankedPlayer(t, "usr_out", "Hotel", 900, base)
	if err := saveArenaProfile("usr_out", nil, ptr(false)); err != nil {
		t.Fatal(err)
	}
	unverified := signedInPlayer(t, "usr_unver")
	setHandle(t, "usr_unver", "India")
	award(t, "usr_unver", "case-y", 900, base)
	zero := rankedPlayer(t, "usr_zero", "Juliet", 0, base)

	for _, tc := range []struct {
		name, token, rank, percentile string
	}{
		{"alpha", a, "1", "100"},
		{"charlie", c, "2", "83"}, // 100 * (6 - 2 + 1) / 6, rounded down
		{"bravo", b, "3", "66"},
		{"delta", d, "4", "50"},
		{"echo", e, "5", "33"},
		{"foxtrot", f, "6", "16"},
		{"no handle", noHandle, "null", "null"},
		{"opted out", out, "null", "null"},
		{"unverified", unverified, "null", "null"},
		{"no points", zero, "null", "null"},
	} {
		if rank, percentile := rankOf(t, tc.token); rank != tc.rank || percentile != tc.percentile {
			t.Errorf("%s: rank %s percentile %s, want %s and %s", tc.name, rank, percentile, tc.rank, tc.percentile)
		}
	}

	// Who is blocked, and why.
	blockers := func(token string) []string {
		return decodeProfile(t, meRequest(t, http.MethodGet, "", token)).LeaderboardBlockers
	}
	if got := blockers(out); !reflect.DeepEqual(got, []string{"opted_out"}) {
		t.Errorf("opted out: %v", got)
	}
	if got := blockers(unverified); !reflect.DeepEqual(got, []string{"email_unverified"}) {
		t.Errorf("unverified: %v", got)
	}
	if p := decodeProfile(t, meRequest(t, http.MethodGet, "", a)); !p.LeaderboardEligible || len(p.LeaderboardBlockers) != 0 ||
		p.Points.Total != 300 || p.Points.Season != 300 || p.Solved != 1 {
		t.Errorf("alpha: %+v", p)
	}
	if zeroProfile := decodeProfile(t, meRequest(t, http.MethodGet, "", zero)); !zeroProfile.LeaderboardEligible {
		t.Errorf("a player with a handle and no points is eligible, just unranked: %+v", zeroProfile)
	}

	// Opting back in puts a 900-point player first; verifying does the same.
	w := meRequest(t, http.MethodPatch, `{"on_leaderboard":true}`, out)
	if p := decodeProfile(t, w); p.Rank == nil || *p.Rank != 1 {
		t.Errorf("opted back in: %s", w.Body.String())
	}
	if rank, _ := rankOf(t, a); rank != "2" {
		t.Errorf("alpha with one player above: rank %s", rank)
	}
	// usr_unver has the same 900 at the same instant as usr_out: the lower id leads.
	verifyEmail(t, "usr_unver")
	if rank, _ := rankOf(t, unverified); rank != "2" {
		t.Errorf("unverified, now verified: rank %s", rank)
	}
	if rank, _ := rankOf(t, a); rank != "3" {
		t.Errorf("alpha with two players above: rank %s", rank)
	}

	// Handles are unique ignoring case, and a player may change the case of their own.
	for _, taken := range []string{"alpha", "ALPHA", "aLpHa"} {
		w := meRequest(t, http.MethodPatch, fmt.Sprintf(`{"handle":%q}`, taken), b)
		expectError(t, w, http.StatusConflict, "HANDLE_TAKEN", "That handle is already taken.")
	}
	if p := decodeProfile(t, meRequest(t, http.MethodPatch, `{"handle":"bravo"}`, b)); p.Handle == nil || *p.Handle != "bravo" {
		t.Errorf("changing the case of an own handle: %+v", p.Handle)
	}
	// The old spelling is now unused; the handle belongs to the player, not the case.
	if h := readPlayer(t, "usr_b").handle.String; h != "bravo" {
		t.Errorf("stored handle %q", h)
	}
	var key string
	if err := db.QueryRow("SELECT handle_key FROM arena_players WHERE user_id = 'usr_b'").Scan(&key); err != nil || key != "bravo" {
		t.Errorf("handle_key %q %v", key, err)
	}
}

func ptr[T any](v T) *T { return &v }

func TestArenaRanking(t *testing.T) {
	withTestDB(t)
	arenaRankingScenario(t)
}

// --- PATCH /api/arena/me ---------------------------------------------------

func TestArenaPatchProfile(t *testing.T) {
	withTestDB(t)
	token := verifiedPlayer(t, "usr_p")

	// No row until a change is made; an empty object changes nothing.
	if p := decodeProfile(t, meRequest(t, http.MethodPatch, `{}`, token)); p.Handle != nil || !p.OnLeaderboard {
		t.Fatalf("empty patch: %+v", p)
	}
	if n := countRows(t, "arena_players"); n != 0 {
		t.Fatalf("an empty patch wrote %d players", n)
	}

	w := meRequest(t, http.MethodPatch, `{"handle":"Pat_9"}`, token)
	p := decodeProfile(t, w)
	if p.Handle == nil || *p.Handle != "Pat_9" || !p.OnLeaderboard || !p.LeaderboardEligible {
		t.Fatalf("set a handle: %s", w.Body.String())
	}
	if row := readPlayer(t, "usr_p"); row.handle.String != "Pat_9" || !row.onLeaderboard {
		t.Fatalf("stored: %+v", row)
	}
	var key string
	if err := db.QueryRow("SELECT handle_key FROM arena_players WHERE user_id = 'usr_p'").Scan(&key); err != nil || key != "pat_9" {
		t.Fatalf("handle_key = %q %v", key, err)
	}
	// The response is what GET gives.
	if got := meRequest(t, http.MethodGet, "", token); got.Body.String() != w.Body.String() {
		t.Fatalf("PATCH and GET disagree:\n%s\n%s", w.Body.String(), got.Body.String())
	}

	// Change it; setting the same one again is fine.
	for _, h := range []string{"Patricia", "Patricia", "patricia"} {
		if p := decodeProfile(t, meRequest(t, http.MethodPatch, fmt.Sprintf(`{"handle":%q}`, h), token)); p.Handle == nil || *p.Handle != h {
			t.Fatalf("setting %q: %+v", h, p.Handle)
		}
	}
	if n := countRows(t, "arena_players"); n != 1 {
		t.Fatalf("%d player rows", n)
	}

	// Leaderboard choice alone leaves the handle; both at once work.
	p = decodeProfile(t, meRequest(t, http.MethodPatch, `{"on_leaderboard":false}`, token))
	if p.OnLeaderboard || p.Handle == nil || *p.Handle != "patricia" || p.LeaderboardEligible || !reflect.DeepEqual(p.LeaderboardBlockers, []string{"opted_out"}) {
		t.Fatalf("opt out: %+v", p)
	}
	p = decodeProfile(t, meRequest(t, http.MethodPatch, `{"on_leaderboard":true,"handle":"Pat_Two"}`, token))
	if !p.OnLeaderboard || *p.Handle != "Pat_Two" || !p.LeaderboardEligible {
		t.Fatalf("both: %+v", p)
	}

	// Changing a profile does not touch points.
	award(t, "usr_p", "case-1", 120, time.Date(2026, 12, 10, 9, 0, 0, 0, time.UTC))
	decodeProfile(t, meRequest(t, http.MethodPatch, `{"handle":"Pat_Three"}`, token))
	if row := readPlayer(t, "usr_p"); row.total != 120 || row.solved != 1 {
		t.Fatalf("a patch changed points: %+v", row)
	}
}

func TestArenaPatchRejectsBadHandles(t *testing.T) {
	withTestDB(t)
	token := verifiedPlayer(t, "usr_p")
	long := strings.Repeat("a", 21)

	invalid := []string{
		`""`, `"ab"`, `"` + long + `"`, `"1abc"`, `"_abc"`, `"has space"`, `" padded"`, `"padded "`, `"dash-ed"`,
		`"dot.ted"`, `"émile"`, `"a😀bc"`, `"abc\n"`, `null`, `5`, `true`, `["abc"]`, `{"a":1}`,
	}
	for _, h := range invalid {
		w := meRequest(t, http.MethodPatch, `{"handle":`+h+`}`, token)
		body := expectError(t, w, http.StatusBadRequest, "HANDLE_INVALID", arenaHandleRule)
		if body["code"] != "HANDLE_INVALID" {
			t.Fatalf("%s: %v", h, body)
		}
	}
	// The limits themselves are fine.
	for _, h := range []string{"abc", "Abc", strings.Repeat("a", 20), "a_1", "a__"} {
		if p := decodeProfile(t, meRequest(t, http.MethodPatch, fmt.Sprintf(`{"handle":%q}`, h), token)); *p.Handle != h {
			t.Fatalf("%q was not accepted", h)
		}
	}

	// A handle can be changed, not cleared.
	for _, clear := range []string{`{"handle":null}`, `{"handle":""}`} {
		expectError(t, meRequest(t, http.MethodPatch, clear, token), http.StatusBadRequest, "HANDLE_INVALID", arenaHandleRule)
	}
	if h := readPlayer(t, "usr_p").handle.String; h != "a__" {
		t.Fatalf("a refused change altered the handle: %q", h)
	}

	for _, h := range []string{"admin", "Admin", "ADMINISTRATOR", "ad_min", "whiparc", "WhipArc", "support", "Moderator", "root", "null", "arena", "team"} {
		w := meRequest(t, http.MethodPatch, fmt.Sprintf(`{"handle":%q}`, h), token)
		expectError(t, w, http.StatusBadRequest, "HANDLE_INVALID", "That handle is reserved.")
	}
	// Close to reserved is not reserved.
	if p := decodeProfile(t, meRequest(t, http.MethodPatch, `{"handle":"admin2"}`, token)); *p.Handle != "admin2" {
		t.Fatal("admin2 was refused")
	}
}

func TestArenaPatchRejectsBadBodies(t *testing.T) {
	withTestDB(t)
	token := verifiedPlayer(t, "usr_p")

	for name, body := range map[string]string{
		"unknown field":        `{"name":"Someone"}`,
		"unknown beside known": `{"handle":"fine_name","points_total":99999}`,
		"unknown case":         `{"Handle2":"x"}`,
		"not json":             `handle=abc`,
		"truncated":            `{"handle":"abc"`,
		"an array":             `["handle"]`,
		"a string":             `"handle"`,
		"trailing data":        `{"handle":"fine_name"} {"handle":"other_nm"}`,
		"on_leaderboard text":  `{"on_leaderboard":"yes"}`,
		"on_leaderboard null":  `{"on_leaderboard":null}`,
		"on_leaderboard 1":     `{"on_leaderboard":1}`,
	} {
		w := meRequest(t, http.MethodPatch, body, token)
		if w.Code != http.StatusBadRequest {
			t.Errorf("%s: %d %s", name, w.Code, w.Body.String())
			continue
		}
		if decoded := decodeErrorBody(t, w); decoded["code"] != "BAD_REQUEST" {
			t.Errorf("%s: code %v", name, decoded["code"])
		}
	}
	// Nothing was saved by any of them, including the ones with a valid handle.
	if n := countRows(t, "arena_players"); n != 0 {
		t.Fatalf("refused bodies wrote %d players", n)
	}

	// An empty body is not an object either.
	r := httptest.NewRequest(http.MethodPatch, "/api/arena/me", nil)
	if w := serveMe(r, token); w.Code != http.StatusBadRequest {
		t.Fatalf("no body: %d %s", w.Code, w.Body.String())
	}
}

func TestArenaPatchBodyIsCappedAtOneKilobyte(t *testing.T) {
	withTestDB(t)
	token := verifiedPlayer(t, "usr_p")

	// Just under the cap is read; over it is refused, whether or not the
	// request says how long it is.
	padding := strings.Repeat(" ", 1000)
	if w := meRequest(t, http.MethodPatch, `{"handle":"fits_here"}`+padding, token); w.Code != http.StatusOK {
		t.Fatalf("a body under 1 KB: %d %s", w.Code, w.Body.String())
	}
	huge := `{"handle":"` + strings.Repeat("a", 2000) + `"}`
	expectError(t, meRequest(t, http.MethodPatch, huge, token), http.StatusRequestEntityTooLarge, "PAYLOAD_TOO_LARGE", "Request body is too large")

	r := httptest.NewRequest(http.MethodPatch, "/api/arena/me", io.NopCloser(strings.NewReader(huge)))
	r.ContentLength = -1
	expectError(t, serveMe(r, token), http.StatusRequestEntityTooLarge, "PAYLOAD_TOO_LARGE", "Request body is too large")

	// A small object followed by a lot of padding is refused too.
	r = httptest.NewRequest(http.MethodPatch, "/api/arena/me", io.NopCloser(strings.NewReader(`{"handle":"fits_here"}`+strings.Repeat(" ", 4000))))
	r.ContentLength = -1
	if w := serveMe(r, token); w.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("padding past the cap: %d %s", w.Code, w.Body.String())
	}
	if h := readPlayer(t, "usr_p").handle.String; h != "fits_here" {
		t.Fatalf("handle %q", h)
	}
}

func TestArenaPatchIsRateLimited(t *testing.T) {
	withTestDB(t)
	arenaProfileLimiter = NewRateLimiter(10, 15*time.Minute, 10) // as in main()
	token := verifiedPlayer(t, "usr_p")
	other := verifiedPlayer(t, "usr_q")

	// Refused attempts count, so the endpoint cannot be used to probe for
	// handles that are taken.
	for i := 0; i < 10; i++ {
		if w := meRequest(t, http.MethodPatch, `{"handle":"x"}`, token); w.Code != http.StatusBadRequest {
			t.Fatalf("attempt %d: %d", i+1, w.Code)
		}
	}
	w := meRequest(t, http.MethodPatch, `{"handle":"a_fine_one"}`, token)
	expectError(t, w, http.StatusTooManyRequests, "RATE_LIMITED", "Too many profile changes. Please wait a few minutes and try again.")
	if n := countRows(t, "arena_players"); n != 0 {
		t.Fatalf("a limited request wrote %d players", n)
	}

	// The limit is per player, and reading is not limited.
	if w := meRequest(t, http.MethodPatch, `{"handle":"a_fine_one"}`, other); w.Code != http.StatusOK {
		t.Fatalf("another player: %d %s", w.Code, w.Body.String())
	}
	for i := 0; i < 15; i++ {
		if w := meRequest(t, http.MethodGet, "", token); w.Code != http.StatusOK {
			t.Fatalf("GET %d: %d", i+1, w.Code)
		}
	}
}

// What a browser does: a preflight for PATCH, then the PATCH itself.
func TestArenaProfileBrowserPreflightAndPatch(t *testing.T) {
	withTestDB(t)
	t.Setenv("FRONTEND_URL", "https://app.example.test")
	token := verifiedPlayer(t, "usr_p")
	mux := http.NewServeMux()
	registerArenaRoutes(mux)
	h := apiHandler(mux)

	pre := httptest.NewRequest(http.MethodOptions, "/api/arena/me", nil)
	pre.Header.Set("Origin", "https://app.example.test")
	pre.Header.Set("Access-Control-Request-Method", "PATCH")
	pre.Header.Set("Access-Control-Request-Headers", "authorization,content-type,x-whiparc-errors")
	w := httptest.NewRecorder()
	h.ServeHTTP(w, pre)
	if w.Code != http.StatusOK {
		t.Fatalf("preflight: %d", w.Code)
	}
	if got := w.Header().Get("Access-Control-Allow-Origin"); got != "https://app.example.test" {
		t.Fatalf("allow-origin %q", got)
	}
	methods := w.Header().Get("Access-Control-Allow-Methods")
	if !strings.Contains(methods, "PATCH") || !strings.Contains(methods, "GET") {
		t.Fatalf("allow-methods %q", methods)
	}
	allowed := strings.ToLower(w.Header().Get("Access-Control-Allow-Headers"))
	for _, header := range []string{"authorization", "content-type", "x-whiparc-errors"} {
		if !strings.Contains(allowed, header) {
			t.Fatalf("allow-headers %q lacks %s", allowed, header)
		}
	}

	r := httptest.NewRequest(http.MethodPatch, "/api/arena/me", strings.NewReader(`{"handle":"browser_user"}`))
	r.Header.Set("Origin", "https://app.example.test")
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("Authorization", "Bearer "+token)
	w = httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if p := decodeProfile(t, w); p.Handle == nil || *p.Handle != "browser_user" {
		t.Fatalf("patch: %s", w.Body.String())
	}
	if got := w.Header().Get("Access-Control-Allow-Origin"); got != "https://app.example.test" {
		t.Fatalf("the PATCH response is not readable cross-origin: %q", got)
	}
	// A route no preflight was asked about is not widened: the case routes still
	// answer for their own methods only.
	w = httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest(http.MethodPatch, "/api/arena/cases", nil))
	if w.Code != http.StatusMethodNotAllowed {
		t.Fatalf("PATCH /api/arena/cases: %d", w.Code)
	}
}

// --- privacy ---------------------------------------------------------------

func TestArenaNeverReturnsNameOrEmail(t *testing.T) {
	withTestDB(t)
	seedCatalog(t)
	const name, email = "Zedediah Realname", "zed.realname@private.example"
	if _, err := db.Exec("INSERT INTO users (id, email, password_hash, name, email_verified) VALUES ('usr_zed', ?, 'hash', ?, TRUE)", email, name); err != nil {
		t.Fatal(err)
	}
	token, err := GenerateToken("usr_zed", email, name, true)
	if err != nil {
		t.Fatal(err)
	}
	// A second player holds a handle, so the "taken" answer is exercised too.
	rankedPlayer(t, "usr_other", "Taken_Handle", 10, time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC))
	award(t, "usr_zed", caseID(t, "first-live"), 250, time.Date(2026, 12, 2, 0, 0, 0, 0, time.UTC))

	responses := map[string]*httptest.ResponseRecorder{
		"GET me before":       meRequest(t, http.MethodGet, "", token),
		"PATCH handle":        meRequest(t, http.MethodPatch, `{"handle":"Zed_Handle"}`, token),
		"PATCH invalid":       meRequest(t, http.MethodPatch, `{"handle":"x"}`, token),
		"PATCH taken":         meRequest(t, http.MethodPatch, `{"handle":"taken_handle"}`, token),
		"PATCH reserved":      meRequest(t, http.MethodPatch, `{"handle":"admin"}`, token),
		"PATCH unknown field": meRequest(t, http.MethodPatch, `{"name":"x"}`, token),
		"PATCH toggle":        meRequest(t, http.MethodPatch, `{"on_leaderboard":false}`, token),
		"GET me after":        meRequest(t, http.MethodGet, "", token),
		"GET me signed out":   meRequest(t, http.MethodGet, "", ""),
		"list signed in":      arenaRequest(t, "/api/arena/cases", token),
		"list signed out":     arenaRequest(t, "/api/arena/cases", ""),
		"case solved":         arenaRequest(t, "/api/arena/cases/first-live", token),
		"case current":        arenaRequest(t, "/api/arena/cases/second-live", token),
		"case preview":        arenaRequest(t, "/api/arena/cases/second-live", ""),
		"case missing":        arenaRequest(t, "/api/arena/cases/nope", token),
	}
	for what, w := range responses {
		body := strings.ToLower(w.Body.String())
		for _, private := range []string{"realname", "zedediah", "private.example", "zed.realname", "@"} {
			if strings.Contains(body, private) {
				t.Errorf("%s leaks %q: %s", what, private, w.Body.String())
			}
		}
		for _, field := range []string{`"name"`, `"email"`} {
			if strings.Contains(body, field) {
				t.Errorf("%s has a %s field: %s", what, field, w.Body.String())
			}
		}
	}
	if responses["PATCH handle"].Code != http.StatusOK || responses["GET me after"].Code != http.StatusOK {
		t.Fatalf("the requests did not all succeed: %d %d", responses["PATCH handle"].Code, responses["GET me after"].Code)
	}
}

// --- accounts --------------------------------------------------------------

func TestDeleteAccountRemovesArenaData(t *testing.T) {
	withTestDB(t)
	seedUser(t, "u_del", "del@test.com")
	seedUser(t, "u_keep", "keep@test.com")
	at := time.Date(2026, 12, 10, 9, 0, 0, 0, time.UTC)
	for _, u := range []string{"u_del", "u_keep"} {
		setHandle(t, u, "Name_"+u)
		award(t, u, "case-a", 100, at)
		if err := arenaRecordRun(u, at); err != nil {
			t.Fatal(err)
		}
	}

	w := httptest.NewRecorder()
	handleDeleteAccount(w, deleteReq("u_del", "correct-horse", "del@test.com"))
	if w.Code != http.StatusOK {
		t.Fatalf("delete: %d %s", w.Code, w.Body.String())
	}
	for _, table := range []string{"arena_players", "arena_points", "arena_daily"} {
		if n := count(t, "SELECT COUNT(*) FROM "+table+" WHERE user_id = 'u_del'"); n != 0 {
			t.Errorf("%s still has %d rows for the deleted account", table, n)
		}
		if n := count(t, "SELECT COUNT(*) FROM "+table+" WHERE user_id = 'u_keep'"); n == 0 {
			t.Errorf("%s lost the other player's rows", table)
		}
	}
	// The handle is free again.
	if err := saveArenaProfile("u_keep", ptr("Name_u_del"), nil); err != nil {
		t.Fatalf("the deleted player's handle was not freed: %v", err)
	}
}

func TestExportAccountIncludesArenaData(t *testing.T) {
	withTestDB(t)
	seedCatalog(t)
	seedUser(t, "u_me", "me@test.com")
	seedUser(t, "u_other", "other@test.com")
	at := time.Date(2026, 12, 10, 9, 0, 0, 0, time.UTC)
	setHandle(t, "u_me", "Exporter")
	award(t, "u_me", caseID(t, "first-live"), 250, at)
	if err := arenaRecordRun("u_me", at); err != nil {
		t.Fatal(err)
	}
	setHandle(t, "u_other", "Someone_Else")
	award(t, "u_other", caseID(t, "first-live"), 250, at)

	w := httptest.NewRecorder()
	handleExportAccount(w, exportReq("u_me"))
	if w.Code != http.StatusOK {
		t.Fatalf("export: %d %s", w.Code, w.Body.String())
	}
	var got accountExport
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	pl := got.Arena.Player
	if pl == nil || pl.Handle == nil || *pl.Handle != "Exporter" || !pl.OnLeaderboard || pl.PointsTotal != 250 || pl.PointsSeason != 250 ||
		pl.Solved != 1 || pl.Season != "s1" || pl.LastActiveDay == nil || *pl.LastActiveDay != "2026-12-10" || pl.CreatedAt == "" {
		t.Fatalf("player: %+v", pl)
	}
	if len(got.Arena.Points) != 1 || got.Arena.Points[0].CaseSlug == nil || *got.Arena.Points[0].CaseSlug != "first-live" ||
		got.Arena.Points[0].Kind != "solve" || got.Arena.Points[0].Points != 250 || got.Arena.Points[0].Season != "s1" {
		t.Fatalf("points: %+v", got.Arena.Points)
	}
	if !reflect.DeepEqual(got.Arena.Daily, []exportArenaDay{{Day: "2026-12-10", Runs: 1, Solves: 1}}) {
		t.Fatalf("daily: %+v", got.Arena.Daily)
	}
	if strings.Contains(w.Body.String(), "Someone_Else") {
		t.Fatal("the export has another player's data")
	}

	// A player who never opened the Arena gets empty, not null, collections.
	seedUser(t, "u_new", "new@test.com")
	w = httptest.NewRecorder()
	handleExportAccount(w, exportReq("u_new"))
	if !strings.Contains(w.Body.String(), `"player": null`) || !strings.Contains(w.Body.String(), `"points": []`) || !strings.Contains(w.Body.String(), `"daily": []`) {
		t.Fatalf("an empty Arena section: %s", w.Body.String())
	}
}

// --- Postgres --------------------------------------------------------------

// TestArenaPlayersOnPostgres runs migration 20 through pgSchema and the same
// ranking, award and handle checks as SQLite, plus the ledger and recount SQL,
// on a Postgres. Skipped unless TEST_DATABASE_URL is set; it works in its own
// throwaway schema.
func TestArenaPlayersOnPostgres(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping Postgres integration test")
	}
	withTestDB(t) // limiters; its SQLite database is swapped out below
	sqliteDB := db

	schema := fmt.Sprintf("arenap_%d", time.Now().UnixNano())
	admin, err := sql.Open("pgx", dsn)
	if err != nil {
		t.Fatalf("sql.Open: %v", err)
	}
	defer admin.Close()
	if _, err := admin.Exec("CREATE SCHEMA " + schema); err != nil {
		t.Fatalf("create schema: %v", err)
	}
	defer admin.Exec("DROP SCHEMA " + schema + " CASCADE")

	sep := "?"
	if strings.Contains(dsn, "?") {
		sep = "&"
	}
	rawDB, err := sql.Open("pgx", dsn+sep+"search_path="+schema)
	if err != nil {
		t.Fatalf("sql.Open scoped: %v", err)
	}
	defer rawDB.Close()
	pg := &dbHandle{DB: rawDB, backend: "postgres"}
	if _, err := pg.Exec(pgSchema(sqliteSchemaSQL)); err != nil {
		t.Fatalf("base schema: %v", err)
	}
	if err := runMigrations(pg); err != nil {
		t.Fatalf("migrations on Postgres: %v", err)
	}
	db = pg
	defer func() { db = sqliteDB }()

	seedCatalog(t)
	arenaRankingScenario(t)

	// The ledger: a duplicate solve is a no-op, and the index refuses one written
	// around the helper.
	at := time.Date(2026, 12, 10, 9, 0, 0, 0, time.UTC)
	if !award(t, "usr_a", "case-new", 10, at) || award(t, "usr_a", "case-new", 10, at) {
		t.Fatal("award then duplicate on Postgres")
	}
	if _, err := db.Exec("INSERT INTO arena_points (id, user_id, case_id, kind, points, season) VALUES ('dup', 'usr_a', 'case-new', 'solve', 1, 's1')"); err == nil {
		t.Fatal("Postgres accepted a second solve of one case")
	}
	if err := arenaRecordRun("usr_a", at); err != nil {
		t.Fatal(err)
	}
	if runs, solves := readDay(t, "usr_a", "2026-12-10"); runs != 1 || solves != 1 {
		t.Fatalf("day on Postgres: runs=%d solves=%d", runs, solves)
	}

	// Recount agrees with what the helpers kept, and repairs a drifted cache.
	if _, corrected, err := arenaRecount(); err != nil || corrected != 0 {
		t.Fatalf("recount of a consistent cache: corrected=%d %v", corrected, err)
	}
	if _, err := db.Exec("UPDATE arena_players SET points_total = 1, solved = 0 WHERE user_id = 'usr_a'"); err != nil {
		t.Fatal(err)
	}
	if _, corrected, err := arenaRecount(); err != nil || corrected != 1 {
		t.Fatalf("recount of a drifted cache: corrected=%d %v", corrected, err)
	}
	if p := readPlayer(t, "usr_a"); p.total != 310 || p.solved != 2 {
		t.Fatalf("after recount: %+v", p)
	}

	// Solves feed the Archive's unlock order.
	token := signedInPlayer(t, "usr_pg")
	award(t, "usr_pg", caseID(t, "first-live"), 250, at)
	if got := arenaList(t, token); got[0].Status != "solved" || got[1].Status != "current" {
		t.Fatalf("progress on Postgres: %+v", got)
	}

	// Account data goes with the account's rows.
	if _, err := db.Exec("DELETE FROM arena_points WHERE user_id = 'usr_pg'"); err != nil {
		t.Fatal(err)
	}
	if got := arenaList(t, token); got[0].Status != "current" {
		t.Fatalf("progress after the ledger is cleared: %+v", got)
	}
	var export exportArena
	if export, err = exportArenaData("usr_a"); err != nil || export.Player == nil || len(export.Points) != 2 || len(export.Daily) == 0 {
		t.Fatalf("export on Postgres: %+v %v", export, err)
	}
}
