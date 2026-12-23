package main

import (
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"slices"
	"strconv"
	"strings"
	"time"

	"gopkg.in/yaml.v3"

	pb "api/checkspb"
)

// Community cases. A submission, with its private files, lives in the database
// and is readable by its author and by reviewers, who are the verified emails in
// ARENA_REVIEWER_EMAILS.
//
//	GET    /api/arena/community/cases?cursor=
//	GET    /api/arena/community/cases/{slug}
//	POST   /api/arena/community/submissions
//	GET    /api/arena/community/submissions/mine
//	GET    /api/arena/community/submissions/review
//	GET    /api/arena/community/submissions/{id}
//	PATCH  /api/arena/community/submissions/{id}
//	POST   /api/arena/community/submissions/{id}/test
//	POST   /api/arena/community/submissions/{id}/send      {}
//	POST   /api/arena/community/submissions/{id}/withdraw  {}
//	POST   /api/arena/community/submissions/{id}/decide    {action, note}

const (
	submissionDraft     = "draft"
	submissionReview    = "review"
	submissionChanges   = "changes"
	submissionAccepted  = "accepted"
	submissionPublished = "published"

	submissionBody  = 512 << 10
	submissionFile  = 64 << 10
	submissionsOpen = 10
)

type communityFiles struct {
	Checks   string `json:"checks,omitempty"`
	Solution string `json:"solution,omitempty"`
	Hints    string `json:"hints,omitempty"`
}

type communityDraft struct {
	Title      string          `json:"title"`
	Hook       string          `json:"hook"`
	Story      string          `json:"story"`
	Category   string          `json:"category"`
	Difficulty string          `json:"difficulty"`
	SeedCanvas json.RawMessage `json:"seed_canvas,omitempty"`
	Files      communityFiles  `json:"files"`
}

type submissionTest struct {
	OK      bool            `json:"ok"`
	Rows    []submissionRow `json:"rows"`
	Summary string          `json:"summary,omitempty"`
}

type submissionRow struct {
	OK     bool   `json:"ok"`
	Title  string `json:"title"`
	Detail string `json:"detail"`
}

type submission struct {
	ID        string          `json:"id"`
	Slug      string          `json:"slug,omitempty"`
	Status    string          `json:"status"`
	Draft     *communityDraft `json:"draft,omitempty"`
	Title     string          `json:"title"`
	Category  string          `json:"category"`
	Level     string          `json:"difficulty"`
	Author    string          `json:"author,omitempty"`
	Note      string          `json:"reviewer_note,omitempty"`
	Test      *submissionTest `json:"test,omitempty"`
	UpdatedAt time.Time       `json:"updated_at"`
	SentAt    *time.Time      `json:"sent_at,omitempty"`

	userID string
}

func registerArenaCommunityRoutes(mux *http.ServeMux) {
	handle := func(pattern string, h http.HandlerFunc) { mux.Handle(pattern, AuthMiddleware(h)) }
	mux.HandleFunc("GET /api/arena/community/cases", enableCORS(handleCommunityList))
	mux.HandleFunc("GET /api/arena/community/cases/{slug}", enableCORS(handleCommunityCase))
	const s = "/api/arena/community/submissions"
	handle("POST "+s, handleSubmissionCreate)
	handle("GET "+s+"/mine", handleSubmissionsMine)
	handle("GET "+s+"/review", handleSubmissionsReview)
	handle("GET "+s+"/{id}", handleSubmissionGet)
	handle("PATCH "+s+"/{id}", handleSubmissionSave)
	handle("POST "+s+"/{id}/test", handleSubmissionTest)
	handle("POST "+s+"/{id}/send", handleSubmissionSend)
	handle("POST "+s+"/{id}/withdraw", handleSubmissionWithdraw)
	handle("POST "+s+"/{id}/decide", handleSubmissionDecide)
}

func isArenaReviewer(userID string) bool {
	var email string
	var verified bool
	if err := db.QueryRow("SELECT email, email_verified FROM users WHERE id = ?", userID).Scan(&email, &verified); err != nil || !verified {
		return false
	}
	for _, allowed := range strings.Split(os.Getenv("ARENA_REVIEWER_EMAILS"), ",") {
		if a := strings.TrimSpace(allowed); a != "" && strings.EqualFold(a, email) {
			return true
		}
	}
	return false
}

func (d *communityDraft) check() string {
	d.Title, d.Hook = cleanSingleLine(d.Title, 80), cleanSingleLine(d.Hook, 140)
	d.Story = cleanFreeText(d.Story, 4000)
	switch {
	case d.Title == "":
		return "Give the case a title."
	case !slices.Contains([]string{"CI/CD", "IAC", "NETWORK", "K8S", "SECURITY"}, d.Category):
		return "Pick a category."
	case !slices.Contains([]string{"EASY", "MEDIUM", "HARD"}, d.Difficulty):
		return "Pick a difficulty."
	case len(d.Files.Checks) > submissionFile || len(d.Files.Solution) > submissionFile || len(d.Files.Hints) > submissionFile:
		return "Each file may be at most 64 KB."
	}
	return ""
}

const submissionColumns = `s.id, COALESCE(s.slug, ''), s.user_id, s.status, s.draft_json, s.title, s.category, s.difficulty,
	COALESCE(p.handle, ''), s.reviewer_note, s.test_json, s.updated_at, s.sent_at`
const submissionFrom = " FROM arena_submissions s LEFT JOIN arena_players p ON p.user_id = s.user_id "

func scanSubmission(row interface{ Scan(...any) error }) (submission, string, error) {
	var s submission
	var draft, test string
	var sent sql.NullTime
	err := row.Scan(&s.ID, &s.Slug, &s.userID, &s.Status, &draft, &s.Title, &s.Category, &s.Level, &s.Author, &s.Note, &test, &s.UpdatedAt, &sent)
	if sent.Valid {
		s.SentAt = &sent.Time
	}
	if err == nil && test != "" {
		err = json.Unmarshal([]byte(test), &s.Test)
	}
	return s, draft, err
}

// loadSubmission reads one the caller may see, with its private files.
func loadSubmission(w http.ResponseWriter, r *http.Request) (submission, bool) {
	user, _ := GetUserFromContext(r)
	s, draft, err := scanSubmission(db.QueryRow("SELECT "+submissionColumns+submissionFrom+"WHERE s.id = ?", r.PathValue("id")))
	if err == nil && s.userID != user.ID && (s.Status == submissionDraft || !isArenaReviewer(user.ID)) {
		err = sql.ErrNoRows
	}
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "", "Submission not found", nil)
		return s, false
	}
	if err == nil {
		err = json.Unmarshal([]byte(draft), &s.Draft)
	}
	if err != nil {
		writeArenaAttemptError(w, "load submission", err)
		return s, false
	}
	return s, true
}

func handleSubmissionCreate(w http.ResponseWriter, r *http.Request) {
	user, _ := GetUserFromContext(r)
	var d communityDraft
	if !decodeArenaBody(w, r, submissionBody, &d) {
		return
	}
	if msg := d.check(); msg != "" {
		writeError(w, http.StatusBadRequest, "", msg, nil)
		return
	}
	var open int
	if err := db.QueryRow("SELECT COUNT(*) FROM arena_submissions WHERE user_id = ? AND status <> ?", user.ID, submissionPublished).Scan(&open); err != nil {
		writeArenaAttemptError(w, "count submissions", err)
		return
	}
	if !user.EmailVerified || open >= submissionsOpen {
		writeError(w, http.StatusForbidden, "", "Verify your email, and keep at most 10 unpublished cases.", nil)
		return
	}
	raw, err := json.Marshal(d)
	if err != nil {
		writeArenaAttemptError(w, "encode submission", err)
		return
	}
	id := "sub_" + generateRandomHex(12)
	now := arenaStamp(arenaNow())
	if _, err := db.Exec(`INSERT INTO arena_submissions (id, user_id, status, draft_json, title, category, difficulty, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, user.ID, submissionDraft, string(raw), d.Title, d.Category, d.Difficulty, now, now); err != nil {
		writeArenaAttemptError(w, "save submission", err)
		return
	}
	writeArenaJSON(w, r, http.StatusCreated, map[string]any{"id": id})
}

func handleSubmissionSave(w http.ResponseWriter, r *http.Request) {
	user, _ := GetUserFromContext(r)
	s, ok := loadSubmission(w, r)
	var d communityDraft
	if !ok || !decodeArenaBody(w, r, submissionBody, &d) {
		return
	}
	if s.userID != user.ID || (s.Status != submissionDraft && s.Status != submissionChanges) {
		writeError(w, http.StatusConflict, "", "Withdraw it before changing it.", nil)
		return
	}
	if msg := d.check(); msg != "" {
		writeError(w, http.StatusBadRequest, "", msg, nil)
		return
	}
	raw, err := json.Marshal(d)
	if err == nil {
		// A change makes the last test stale.
		_, err = db.Exec(`UPDATE arena_submissions SET draft_json = ?, title = ?, category = ?, difficulty = ?, test_json = '', updated_at = ? WHERE id = ?`,
			string(raw), d.Title, d.Category, d.Difficulty, arenaStamp(arenaNow()), s.ID)
	}
	if err != nil {
		writeArenaAttemptError(w, "save submission", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// testSubmission runs the checks against the seed, which must fail at least one,
// and the solution, which must pass all. Only the graph and policy checks are
// run: live checks need a sandbox, which is the reviewer's step.
func testSubmission(r *http.Request, d communityDraft) (submissionTest, error) {
	fail := func(title, detail string) (submissionTest, error) {
		return submissionTest{Rows: []submissionRow{{Title: title, Detail: detail}}}, nil
	}
	var file struct {
		Checks []arenaCheck `yaml:"checks"`
	}
	if err := yaml.Unmarshal([]byte(d.Files.Checks), &file); err != nil || len(file.Checks) == 0 {
		return fail("The checks file cannot be read", "Upload a checks.yaml with at least one check.")
	}
	if err := loadArenaChecks("community", file.Checks); err != nil {
		return fail("The checks file is not accepted", err.Error())
	}
	grade := func(raw []byte) (arenaCheckReport, error) {
		canvas, err := parseArenaCanvas(raw)
		if err != nil {
			return arenaCheckReport{}, err
		}
		compiled, err := compileArenaCanvas(canvas)
		if err != nil {
			return arenaCheckReport{}, err
		}
		pc := arenaPlayCase{checks: file.Checks}
		pc.Slug, pc.Version = "community", 1
		return gradeArenaCanvas(r, arenaLoadTimeout, pb.Mode_MODE_VALIDATE, pc, compiled, nil)
	}
	var out submissionTest
	var reports [2]arenaCheckReport
	for i, raw := range [][]byte{d.SeedCanvas, []byte(d.Files.Solution)} {
		name := []string{"seed", "solution"}[i]
		if len(raw) == 0 {
			return fail("The "+name+" is missing", "Add both a seed canvas and a reference solution.")
		}
		report, err := grade(raw)
		var bad arenaCanvasError
		if errors.As(err, &bad) {
			return fail("The "+name+" is not a canvas the Arena takes", bad.Error())
		}
		if err != nil {
			return out, err
		}
		reports[i] = report
	}
	// Live checks are not evaluated without a sandbox, so they count neither way.
	count := func(report arenaCheckReport) (passed, failed int) {
		for _, result := range report.Results {
			switch result.Status {
			case arenaCheckPass:
				passed++
			case arenaCheckFail:
				failed++
			}
		}
		return passed, failed
	}
	seedPassed, seedFailed := count(reports[0])
	passed, failed := count(reports[1])
	out.Rows = []submissionRow{
		{OK: seedFailed > 0, Title: fmt.Sprintf("Seed fails %d of %d checks", seedFailed, seedPassed+seedFailed),
			Detail: "Something has to be broken for players to fix."},
		{OK: failed == 0 && passed > 0, Title: fmt.Sprintf("Solution passes %d of %d checks", passed, passed+failed),
			Detail: "Live checks are not run here; a reviewer runs them."},
	}
	out.OK = out.Rows[0].OK && out.Rows[1].OK
	return out, nil
}

var arenaTestLimiter = NewRateLimiter(6, time.Minute, 6)

func handleSubmissionTest(w http.ResponseWriter, r *http.Request) {
	user, _ := GetUserFromContext(r)
	s, ok := loadSubmission(w, r)
	if !ok {
		return
	}
	if !arenaTestLimiter.Allow(user.ID) {
		writeError(w, http.StatusTooManyRequests, "", "Too many tests. Wait a minute.", nil)
		return
	}
	out, err := testSubmission(r, *s.Draft)
	if err != nil {
		writeArenaAttemptError(w, "test submission", err)
		return
	}
	raw, err := json.Marshal(out)
	if err == nil && s.userID == user.ID {
		_, err = db.Exec("UPDATE arena_submissions SET test_json = ? WHERE id = ?", string(raw), s.ID)
	}
	if err != nil {
		writeArenaAttemptError(w, "save test", err)
		return
	}
	writeArenaJSON(w, r, http.StatusOK, out)
}

// moveSubmission changes the status, only from one of the allowed ones.
func moveSubmission(w http.ResponseWriter, s submission, to string, set string, args []any, from ...string) {
	if !slices.Contains(from, s.Status) {
		writeError(w, http.StatusConflict, "", "Not possible while it is "+s.Status+".", nil)
		return
	}
	all := append([]any{to, arenaStamp(arenaNow())}, args...)
	res, err := db.Exec("UPDATE arena_submissions SET status = ?, updated_at = ?"+set+" WHERE id = ? AND status = ?",
		append(all, s.ID, s.Status)...)
	if err != nil {
		writeArenaAttemptError(w, "move submission", err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, http.StatusConflict, "", "It changed meanwhile. Reload.", nil)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func handleSubmissionSend(w http.ResponseWriter, r *http.Request) {
	user, _ := GetUserFromContext(r)
	s, ok := loadSubmission(w, r)
	if !ok {
		return
	}
	if s.userID != user.ID || s.Test == nil || !s.Test.OK {
		writeError(w, http.StatusConflict, "", "Run the checks test and get it to pass first.", nil)
		return
	}
	moveSubmission(w, s, submissionReview, ", sent_at = ?", []any{arenaStamp(arenaNow())}, submissionDraft, submissionChanges)
}

func handleSubmissionWithdraw(w http.ResponseWriter, r *http.Request) {
	user, _ := GetUserFromContext(r)
	s, ok := loadSubmission(w, r)
	if !ok {
		return
	}
	if s.userID != user.ID {
		writeError(w, http.StatusForbidden, "", "Only the author can withdraw it.", nil)
		return
	}
	moveSubmission(w, s, submissionDraft, "", nil, submissionReview)
}

func handleSubmissionDecide(w http.ResponseWriter, r *http.Request) {
	user, _ := GetUserFromContext(r)
	s, ok := loadSubmission(w, r)
	var in struct {
		Action string `json:"action"`
		Note   string `json:"note"`
	}
	if !ok || !decodeArenaBody(w, r, 8<<10, &in) {
		return
	}
	if !isArenaReviewer(user.ID) || s.userID == user.ID {
		writeError(w, http.StatusForbidden, "", "Only a reviewer who is not the author can decide.", nil)
		return
	}
	note := cleanFreeText(in.Note, 1000)
	switch in.Action {
	case "accept":
		moveSubmission(w, s, submissionAccepted, ", reviewer_note = ?", []any{note}, submissionReview)
	case "changes":
		if note == "" {
			writeError(w, http.StatusBadRequest, "", "Say what needs changing.", nil)
			return
		}
		moveSubmission(w, s, submissionChanges, ", reviewer_note = ?", []any{note}, submissionReview)
	case "publish":
		slug := arenaSlugFrom(s.Title) + "-" + s.ID[len(s.ID)-6:]
		moveSubmission(w, s, submissionPublished, ", slug = ?", []any{slug}, submissionAccepted)
	default:
		writeError(w, http.StatusBadRequest, "", "action must be accept, changes or publish.", nil)
	}
}

func arenaSlugFrom(title string) string {
	var b strings.Builder
	for _, c := range strings.ToLower(title) {
		switch {
		case c >= 'a' && c <= 'z' || c >= '0' && c <= '9':
			b.WriteRune(c)
		case b.Len() > 0 && !strings.HasSuffix(b.String(), "-"):
			b.WriteByte('-')
		}
	}
	return strings.Trim(b.String(), "-")
}

func listSubmissions(where string, limit int, args ...any) ([]submission, error) {
	rows, err := db.Query("SELECT "+submissionColumns+submissionFrom+where+" LIMIT "+strconv.Itoa(limit), args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []submission{}
	for rows.Next() {
		s, _, err := scanSubmission(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

func handleSubmissionsMine(w http.ResponseWriter, r *http.Request) {
	user, _ := GetUserFromContext(r)
	out, err := listSubmissions("WHERE s.user_id = ? ORDER BY s.updated_at DESC", 100, user.ID)
	if err != nil {
		writeArenaAttemptError(w, "list submissions", err)
		return
	}
	writeArenaJSON(w, r, http.StatusOK, map[string]any{"submissions": out, "reviewer": isArenaReviewer(user.ID)})
}

func handleSubmissionsReview(w http.ResponseWriter, r *http.Request) {
	user, _ := GetUserFromContext(r)
	if !isArenaReviewer(user.ID) {
		writeError(w, http.StatusForbidden, "", "Only reviewers see the queue.", nil)
		return
	}
	out, err := listSubmissions("WHERE s.status IN (?, ?) ORDER BY s.sent_at", 100, submissionReview, submissionAccepted)
	if err != nil {
		writeArenaAttemptError(w, "review queue", err)
		return
	}
	writeArenaJSON(w, r, http.StatusOK, map[string]any{"submissions": out})
}

func handleSubmissionGet(w http.ResponseWriter, r *http.Request) {
	if s, ok := loadSubmission(w, r); ok {
		writeArenaJSON(w, r, http.StatusOK, s)
	}
}

// communityCase is a published case as anyone sees it: no files.
type communityCase struct {
	Slug       string `json:"slug"`
	Title      string `json:"title"`
	Category   string `json:"category"`
	Difficulty string `json:"difficulty"`
	Author     string `json:"author,omitempty"`
	Hook       string `json:"hook,omitempty"`
	Story      string `json:"story,omitempty"`
}

func handleCommunityList(w http.ResponseWriter, r *http.Request) {
	after, ok := arenaCursor(r)
	if !ok {
		writeError(w, http.StatusBadRequest, "", "Unknown cursor.", nil)
		return
	}
	where, args := "WHERE s.status = ?", []any{submissionPublished}
	if after != "" {
		where, args = where+" AND s.slug > ?", append(args, after)
	}
	rows, err := listSubmissions(where+" ORDER BY s.slug", arenaPageSize+1, args...)
	if err != nil {
		writeArenaAttemptError(w, "community list", err)
		return
	}
	next := ""
	if len(rows) > arenaPageSize {
		rows = rows[:arenaPageSize]
		next = base64.RawURLEncoding.EncodeToString([]byte(rows[arenaPageSize-1].Slug))
	}
	cases := []communityCase{}
	for _, s := range rows {
		cases = append(cases, communityCase{Slug: s.Slug, Title: s.Title, Category: s.Category, Difficulty: s.Level, Author: s.Author})
	}
	writeArenaCached(w, r, map[string]any{"cases": cases, "next_cursor": next}, time.Minute)
}

func handleCommunityCase(w http.ResponseWriter, r *http.Request) {
	s, draft, err := scanSubmission(db.QueryRow("SELECT "+submissionColumns+submissionFrom+"WHERE s.slug = ? AND s.status = ?",
		r.PathValue("slug"), submissionPublished))
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, codeCaseNotFound, "Case not found", nil)
		return
	}
	var d communityDraft
	if err == nil {
		err = json.Unmarshal([]byte(draft), &d)
	}
	if err != nil {
		writeArenaAttemptError(w, "community case", err)
		return
	}
	writeArenaCached(w, r, communityCase{Slug: s.Slug, Title: s.Title, Category: s.Category, Difficulty: s.Level,
		Author: s.Author, Hook: d.Hook, Story: d.Story}, time.Minute)
}
