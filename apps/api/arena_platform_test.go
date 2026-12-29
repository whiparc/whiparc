package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func platformDo(t *testing.T, method, path, token, body string) *httptest.ResponseRecorder {
	t.Helper()
	mux := http.NewServeMux()
	registerArenaRoutes(mux)
	registerSessionRoutes(mux)
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	r.Header.Set("User-Agent", "Mozilla/5.0 (Windows NT 10.0) Chrome/130")
	if token != "" {
		r.Header.Set("Authorization", "Bearer "+token)
	}
	w := httptest.NewRecorder()
	mux.ServeHTTP(w, r)
	return w
}

// playCaseWithHints imports one playable case that has hints.
func playCaseWithHints(t *testing.T) {
	t.Helper()
	root := t.TempDir()
	dir := writePlayCase(t, root, "hinted", 1, "Hinted")
	writeFile(t, dir+"/hints.yaml", "nudge: Look around.\npointer: Look at the VPC.\nwalkthrough: A subnet is missing.\n")
	importFolder(t, root)
}

func startHinted(t *testing.T, token string) string {
	t.Helper()
	w := platformDo(t, "POST", "/api/arena/cases/hinted/attempts", token, "")
	if w.Code != http.StatusOK && w.Code != http.StatusCreated {
		t.Fatalf("start: %d %s", w.Code, w.Body.String())
	}
	var out struct {
		Attempt struct {
			ID string `json:"id"`
		} `json:"attempt"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil || out.Attempt.ID == "" {
		t.Fatalf("start: %v %s", err, w.Body.String())
	}
	return "/api/arena/attempts/" + out.Attempt.ID
}

func TestArenaHintsAndCLIPlay(t *testing.T) {
	withTestDB(t)
	withFakeArenaEngine(t)
	forgetSessionChecks()
	t.Setenv("ARENA_HINT_COSTS", "10,20,30")
	t.Setenv("PLAN_ENFORCEMENT", "false")
	playCaseWithHints(t)
	token := verifiedPlayer(t, "usr_cli")
	decodeArena[map[string]any](t, platformDo(t, "PATCH", "/api/arena/me", token, `{"handle":"cli_player"}`), http.StatusOK)
	base := startHinted(t, token)

	hints := decodeArena[arenaHintState](t, platformDo(t, "POST", base+"/hints", token, `{"level":"pointer"}`), http.StatusOK)
	if len(hints.Taken) != 1 || hints.Taken[0].Cost != 20 || hints.Taken[0].Text != "Look at the VPC." {
		t.Fatalf("hints: %+v", hints)
	}
	platformDo(t, "POST", base+"/hints", token, `{"level":"pointer"}`)
	if n := countRows(t, "arena_hints"); n != 1 {
		t.Fatalf("a repeated hint was charged: %d", n)
	}

	// Pair the CLI.
	code := decodeArena[struct {
		Device string `json:"device_code"`
		User   string `json:"user_code"`
	}](t, platformDo(t, "POST", "/api/arena/cli/device-code", "", `{"machine":"box","os":"linux"}`), http.StatusOK)
	wait := `{"device_code":"` + code.Device + `"}`
	decodeArena[map[string]any](t, platformDo(t, "POST", "/api/arena/cli/token", "", wait), http.StatusAccepted)
	expectArenaError(t, platformDo(t, "POST", "/api/arena/cli/approve", token, `{"code":"`+strings.ToLower(code.User)+`"}`), http.StatusNoContent, "")
	cli := decodeArena[struct {
		Token  string `json:"token"`
		Handle string `json:"handle"`
	}](t, platformDo(t, "POST", "/api/arena/cli/token", "", wait), http.StatusOK)
	if cli.Handle != "cli_player" || cli.Token == "" {
		t.Fatalf("pairing: %+v", cli)
	}
	expectArenaError(t, platformDo(t, "POST", "/api/arena/cli/token", "", wait), http.StatusNotFound, "")
	// The CLI's token is good for CLI play and nothing else.
	expectArenaError(t, platformDo(t, "GET", "/api/arena/me", cli.Token, ""), http.StatusUnauthorized, "")

	saved := decodeArena[map[string]any](t, platformDo(t, "PUT", base+"/canvas", token, saveBody(testSolvedCanvas, 1)), http.StatusOK)
	bundle := platformDo(t, "GET", "/api/arena/cases/hinted/bundle", cli.Token, "")
	if bundle.Code != http.StatusOK || !strings.Contains(bundle.Body.String(), "aws_subnet") || strings.Contains(bundle.Body.String(), "secret-answer") {
		t.Fatalf("bundle: %d %s", bundle.Code, bundle.Body.String())
	}
	version := int(saved["canvas_version"].(float64))
	body, err := json.Marshal(map[string]any{"canvas_version": version, "state": map[string]any{"values": map[string]any{"root_module": map[string]any{}}}})
	if err != nil {
		t.Fatal(err)
	}
	result := platformDo(t, "POST", base+"/local-results", cli.Token, string(body))
	if result.Code != http.StatusOK || !strings.Contains(result.Body.String(), `"points_gained":130`) || !strings.Contains(result.Body.String(), `"type":"check"`) {
		t.Fatalf("local results: %d %s", result.Code, result.Body.String())
	}
	// The local run is not one of the day's website Runs.
	me := decodeArena[struct {
		Handle string `json:"handle"`
		Runs   struct {
			Used int `json:"used"`
		} `json:"runs"`
		Cases []struct {
			Slug   string `json:"slug"`
			Status string `json:"status"`
		} `json:"cases"`
		WebURL string `json:"web_url"`
	}](t, platformDo(t, "GET", "/api/arena/cli/me", cli.Token, ""), http.StatusOK)
	if me.Handle != "cli_player" || me.Runs.Used != 0 || len(me.Cases) != 1 || me.Cases[0].Status != arenaProgressSolved || me.WebURL == "" {
		t.Fatalf("cli me: %+v", me)
	}
	if n := countRows(t, "arena_runs"); n != 1 {
		t.Fatalf("the CLI run was not recorded: %d", n)
	}
	expectArenaError(t, platformDo(t, "GET", "/api/arena/cli/me", "", ""), http.StatusUnauthorized, codeAuthRequired)
	board := decodeArena[arenaBoard](t, platformDo(t, "GET", "/api/arena/leaderboard", token, ""), http.StatusOK)
	if len(board.Rows) != 1 || board.Rows[0].CLI != 1 || board.Rows[0].Points != 130 || board.You == nil || board.You.Rank != 1 {
		t.Fatalf("board: %+v", board)
	}
	log := decodeArena[struct {
		Entries []arenaPointsEntry `json:"entries"`
	}](t, platformDo(t, "GET", "/api/arena/me/points", token, ""), http.StatusOK)
	if len(log.Entries) == 0 {
		t.Fatal("no points logged")
	}

	// Signing out of the CLI ends its token, and leaves the website signed in.
	expectArenaError(t, platformDo(t, "DELETE", "/api/arena/cli/session", token, ""), http.StatusForbidden, "")
	expectArenaError(t, platformDo(t, "DELETE", "/api/arena/cli/session", cli.Token, ""), http.StatusNoContent, "")
	expectArenaError(t, platformDo(t, "GET", "/api/arena/cli/me", cli.Token, ""), http.StatusUnauthorized, codeAuthRequired)
	decodeArena[map[string]any](t, platformDo(t, "GET", "/api/arena/me", token, ""), http.StatusOK)
}

func TestSignedInDevices(t *testing.T) {
	withTestDB(t)
	forgetSessionChecks()
	first := verifiedPlayer(t, "usr_dev")
	second, err := GenerateToken("usr_dev", "usr_dev@example.test", "Player", true)
	if err != nil {
		t.Fatal(err)
	}
	type list struct {
		Sessions []deviceSession `json:"sessions"`
	}
	platformDo(t, "GET", "/api/auth/sessions", second, "")
	got := decodeArena[list](t, platformDo(t, "GET", "/api/auth/sessions", first, ""), http.StatusOK)
	if len(got.Sessions) != 2 || got.Sessions[0].Name != "CHROME ON WINDOWS" {
		t.Fatalf("sessions: %+v", got)
	}
	for _, s := range got.Sessions {
		if !s.Current {
			expectArenaError(t, platformDo(t, "DELETE", "/api/auth/sessions/"+s.ID, first, ""), http.StatusNoContent, "")
		}
	}
	expectArenaError(t, platformDo(t, "GET", "/api/auth/sessions", second, ""), http.StatusUnauthorized, "")

	// A token that has not been used yet is covered too.
	unseen, err := GenerateToken("usr_dev", "usr_dev@example.test", "Player", true)
	if err != nil {
		t.Fatal(err)
	}
	time.Sleep(5 * time.Millisecond)
	expectArenaError(t, platformDo(t, "POST", "/api/auth/sessions/sign-out-others", first, ""), http.StatusNoContent, "")
	expectArenaError(t, platformDo(t, "GET", "/api/auth/sessions", unseen, ""), http.StatusUnauthorized, "")
	decodeArena[list](t, platformDo(t, "GET", "/api/auth/sessions", first, ""), http.StatusOK)
}

func TestArenaCommunity(t *testing.T) {
	withTestDB(t)
	withFakeArenaEngine(t)
	forgetSessionChecks()
	author, reviewer := verifiedPlayer(t, "usr_author"), verifiedPlayer(t, "usr_reviewer")
	stranger := verifiedPlayer(t, "usr_stranger")
	t.Setenv("ARENA_REVIEWER_EMAILS", "usr_reviewer@example.test")

	draft, err := json.Marshal(communityDraft{Title: "The Cache!", Category: "NETWORK", Difficulty: "EASY", Story: "A story.",
		SeedCanvas: json.RawMessage(testPlayCanvas), Files: communityFiles{Checks: testPlayChecks, Solution: testSolvedCanvas}})
	if err != nil {
		t.Fatal(err)
	}
	const all = "/api/arena/community/submissions"
	id := decodeArena[map[string]string](t, platformDo(t, "POST", all, author, string(draft)), http.StatusCreated)["id"]
	one := all + "/" + id
	expectArenaError(t, platformDo(t, "GET", one, reviewer, ""), http.StatusNotFound, "")
	expectArenaError(t, platformDo(t, "POST", one+"/send", author, ""), http.StatusConflict, "")
	test := decodeArena[submissionTest](t, platformDo(t, "POST", one+"/test", author, ""), http.StatusOK)
	if !test.OK {
		t.Fatalf("test: %+v", test)
	}
	expectArenaError(t, platformDo(t, "POST", one+"/send", author, ""), http.StatusNoContent, "")
	expectArenaError(t, platformDo(t, "GET", one, stranger, ""), http.StatusNotFound, "")
	expectArenaError(t, platformDo(t, "GET", all+"/review", stranger, ""), http.StatusForbidden, "")
	expectArenaError(t, platformDo(t, "POST", one+"/decide", author, `{"action":"accept"}`), http.StatusForbidden, "")
	expectArenaError(t, platformDo(t, "POST", one+"/decide", reviewer, `{"action":"accept"}`), http.StatusNoContent, "")
	expectArenaError(t, platformDo(t, "POST", one+"/decide", reviewer, `{"action":"publish"}`), http.StatusNoContent, "")
	listed := platformDo(t, "GET", "/api/arena/community/cases", "", "")
	if listed.Code != http.StatusOK || !strings.Contains(listed.Body.String(), "the-cache-") ||
		strings.Contains(listed.Body.String(), "secret-answer") {
		t.Fatalf("list: %d %s", listed.Code, listed.Body.String())
	}
}

type recordedArenaMail struct {
	ConsoleMailer
	sent []string
}

func (m *recordedArenaMail) SendArenaEmail(to, subject string, _ brandedEmail, _, unsubscribe string) error {
	m.sent = append(m.sent, to+"|"+subject+"|"+unsubscribe)
	return nil
}

func TestArenaEmailsAndWaitlist(t *testing.T) {
	withTestDB(t)
	forgetSessionChecks()
	now := time.Date(2026, 12, 17, 18, 0, 0, 0, time.UTC)
	withArenaClock(t, now)
	token := verifiedPlayer(t, "usr_mail")
	mail := &recordedArenaMail{}
	old := emailSender
	emailSender = mail
	t.Cleanup(func() { emailSender = old })
	if _, err := db.Exec(`INSERT INTO arena_players (user_id, streak_current, last_pass_day) VALUES ('usr_mail', 4, ?)`,
		arenaDay(now.AddDate(0, 0, -1))); err != nil {
		t.Fatal(err)
	}

	runArenaJobs(now)
	if len(mail.sent) != 0 {
		t.Fatalf("sent while email is off: %v", mail.sent)
	}
	t.Setenv("ARENA_EMAILS", "on")
	runArenaJobs(now)
	runArenaJobs(now.Add(time.Minute))
	if len(mail.sent) != 1 || !strings.Contains(mail.sent[0], "streak is waiting") {
		t.Fatalf("sent: %v", mail.sent)
	}
	link := mail.sent[0][strings.Index(mail.sent[0], "token=")+len("token="):]
	platformDo(t, "POST", "/api/arena/unsubscribe", "", `{"token":"`+link+`"}`)
	prefs := decodeArena[arenaEmailPrefs](t, platformDo(t, "GET", "/api/arena/me/email-prefs", token, ""), http.StatusOK)
	if prefs.StreakReminder || !prefs.WeeklySummary {
		t.Fatalf("prefs: %+v", prefs)
	}
	expectArenaError(t, platformDo(t, "POST", "/api/arena/unsubscribe", "", `{"token":"x.y"}`), http.StatusBadRequest, "")

	join := `{"email":"Team@Example.test","team_size":"2 to 5","uses":["Team training"]}`
	for _, already := range []bool{false, true} {
		got := decodeArena[map[string]bool](t, platformDo(t, "POST", "/api/arena/waitlist", "", join), http.StatusOK)
		if got["already_joined"] != already {
			t.Fatalf("waitlist: %v", got)
		}
	}
	decodeArena[map[string]any](t, platformDo(t, "GET", "/api/arena/plans", "", ""), http.StatusOK)
}
