package main

import (
	"compress/gzip"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"slices"
	"strings"
	"time"
)

// The Arena case catalog's read side. Cases are written only by the
// arena-import subcommand (arena_import.go). Only live cases are served, and
// the acceptance checks (checks_json) are never selected here; attempts
// (arena_attempts.go) read them and serve only their ids and labels.

const (
	arenaStatusDraft   = "draft"
	arenaStatusLive    = "live"
	arenaStatusRetired = "retired"
)

// A player's progress on a case. The Archive unlocks cases in order: every
// solved case, then the first unsolved one.
const (
	arenaProgressSolved  = "solved"
	arenaProgressCurrent = "current"
	arenaProgressLocked  = "locked"
)

// arenaIntro is the case file's story screen.
type arenaIntro struct {
	Branch       string `json:"branch" yaml:"branch"`
	Cycle        string `json:"cycle" yaml:"cycle"`
	Status       string `json:"status" yaml:"status"`
	Transmission string `json:"transmission" yaml:"transmission"`
	Brief        string `json:"brief" yaml:"brief"`
}

type arenaCriterion struct {
	Label string `json:"label" yaml:"label"`
}

type arenaLogLine struct {
	Text  string `json:"text" yaml:"text"`
	Error bool   `json:"error,omitempty" yaml:"error"`
}

// arenaWorkspace is what the console shows before anything has run. Pass and
// fail states, resources and validator output come from an attempt, not from
// the case.
type arenaWorkspace struct {
	Scenario    string           `json:"scenario" yaml:"scenario"`
	Criteria    []arenaCriterion `json:"criteria" yaml:"criteria"`
	IncidentLog []arenaLogLine   `json:"incident_log" yaml:"incident_log"`
}

// arenaRules limits what a player may change on the seeded canvas.
type arenaRules struct {
	LockedNodes      []string `json:"locked_nodes" yaml:"locked_nodes"`
	AllowedNodeTypes []string `json:"allowed_node_types" yaml:"allowed_node_types"`
}

type arenaCaseSummary struct {
	Slug       string `json:"slug"`
	Num        int    `json:"num"`
	Title      string `json:"title"`
	Category   string `json:"category"`
	Difficulty string `json:"difficulty"`
	Points     int    `json:"points"`
	Version    int    `json:"version"`
	HostedFree bool   `json:"hosted_free"`
	// PassRate is the share of players who tried the case and closed it.
	PassRate *int `json:"pass_rate,omitempty"`
	// Status is the player's progress, on the case routes that know them.
	Status string `json:"status,omitempty"`

	id string
}

// arenaIntroPreview is the intro as a signed-out visitor sees it. It has no
// brief field, so a preview cannot carry one.
type arenaIntroPreview struct {
	Branch       string `json:"branch"`
	Cycle        string `json:"cycle"`
	Status       string `json:"status"`
	Transmission string `json:"transmission"`
}

type arenaCasePreview struct {
	arenaCaseSummary
	Preview bool              `json:"preview"` // always true; a full case has no such field
	Intro   arenaIntroPreview `json:"intro"`
}

// arenaCaseRef names another case, as in a locked case's unlocks_after.
type arenaCaseRef struct {
	Slug  string `json:"slug"`
	Num   int    `json:"num"`
	Title string `json:"title"`
}

type arenaCaseDetail struct {
	arenaCaseSummary
	SandboxNeeds []string        `json:"sandbox_needs"`
	Intro        arenaIntro      `json:"intro"`
	Workspace    arenaWorkspace  `json:"workspace"`
	SeedCanvas   json.RawMessage `json:"seed_canvas"`
	Rules        arenaRules      `json:"rules"`
}

// registerArenaRoutes adds the Arena endpoints. The case routes are public: a
// session adds progress to the list, and turns a case's preview into the case
// itself. /me is the signed-in player's profile (arena_profile.go). Its
// preflight is answered by CORSWrapper, which allows PATCH; AuthMiddleware's own
// method list does not, but only a response to OPTIONS is checked against it.
func registerArenaRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/arena/cases", enableCORS(handleListArenaCases))
	mux.HandleFunc("GET /api/arena/cases/{slug}", enableCORS(handleGetArenaCase))
	mux.Handle("GET /api/arena/me", AuthMiddleware(http.HandlerFunc(handleGetArenaMe)))
	mux.Handle("PATCH /api/arena/me", AuthMiddleware(http.HandlerFunc(handlePatchArenaMe)))
	registerArenaAttemptRoutes(mux)
	registerArenaRunRoutes(mux)
	registerArenaBoardRoutes(mux)
	registerArenaCLIRoutes(mux)
	registerArenaCommunityRoutes(mux)
	registerArenaEmailRoutes(mux)
	registerArenaPlanRoutes(mux)
	registerArcieRoutes(mux)
}

// optionalUser reads the session on a public route. A missing, invalid or
// orphaned token (its account was deleted) is treated as signed out rather
// than refused, so a stale token never hides the public catalog.
func optionalUser(r *http.Request) (*TokenClaims, bool) {
	token := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	if token == "" {
		return nil, false
	}
	claims, err := VerifyToken(token)
	if err != nil {
		return nil, false
	}
	var one int
	if err := db.QueryRow("SELECT 1 FROM users WHERE id = ?", claims.ID).Scan(&one); errors.Is(err, sql.ErrNoRows) {
		return nil, false
	}
	return claims, true
}

// arenaUnlocksAfter returns the case that has to be solved before the locked
// cases[i] opens: the nearest unsolved one before it. cases must have been
// through markArenaProgress, which only locks a case that has one.
func arenaUnlocksAfter(cases []arenaCaseSummary, i int) arenaCaseRef {
	for j := i - 1; j >= 0; j-- {
		if cases[j].Status != arenaProgressSolved {
			return arenaCaseRef{Slug: cases[j].Slug, Num: cases[j].Num, Title: cases[j].Title}
		}
	}
	return arenaCaseRef{}
}

// markArenaProgress sets each case's Status. cases must be in play order.
func markArenaProgress(cases []arenaCaseSummary, solved map[string]bool) {
	currentTaken := false
	for i := range cases {
		switch {
		case solved[cases[i].id]:
			cases[i].Status = arenaProgressSolved
		case !currentTaken:
			cases[i].Status = arenaProgressCurrent
			currentTaken = true
		default:
			cases[i].Status = arenaProgressLocked
		}
	}
}

func listLiveArenaCases() ([]arenaCaseSummary, error) {
	rows, err := db.Query(
		`SELECT id, slug, num, title, category, difficulty, points, version, hosted_free
		 FROM arena_cases WHERE status = ? ORDER BY num, slug`, arenaStatusLive)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	cases := []arenaCaseSummary{}
	for rows.Next() {
		var c arenaCaseSummary
		if err := rows.Scan(&c.id, &c.Slug, &c.Num, &c.Title, &c.Category, &c.Difficulty, &c.Points, &c.Version, &c.HostedFree); err != nil {
			return nil, err
		}
		cases = append(cases, c)
	}
	return cases, rows.Err()
}

// handleListArenaCases is the same for everyone, so it can be cached: a
// player's progress is in GET /api/arena/me.
func handleListArenaCases(w http.ResponseWriter, r *http.Request) {
	cases, err := listLiveArenaCases()
	if err != nil {
		log.Printf("[ARENA] list cases: %v", err)
		writeError(w, http.StatusInternalServerError, codeInternal, "Failed to load cases", nil)
		return
	}
	body := map[string]any{"cases": cases}
	if err := addArenaPassRates(cases); err != nil {
		log.Printf("[ARENA] pass rates: %v", err)
	}
	now := arenaNow()
	if c, ok := arenaDailyCase(cases, now); ok {
		body["daily"] = map[string]any{"slug": c.Slug, "bonus": arenaDailyBonus(), "resets_at": arenaDayStart(now).AddDate(0, 0, 1)}
	}
	writeArenaCached(w, r, body, 5*time.Minute)
}

// arenaPassRateFrom is how many players must have tried a case before its pass
// rate is shown: below it the number says more about them than the case.
const arenaPassRateFrom = 20

func addArenaPassRates(cases []arenaCaseSummary) error {
	rows, err := db.Query(`SELECT a.case_id, COUNT(DISTINCT a.user_id),
		COUNT(DISTINCT CASE WHEN s.user_id IS NOT NULL THEN a.user_id END)
		FROM arena_attempts a LEFT JOIN arena_points s
		ON s.user_id = a.user_id AND s.case_id = a.case_id AND s.kind = 'solve'
		GROUP BY a.case_id`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		var tried, solved int
		if err := rows.Scan(&id, &tried, &solved); err != nil {
			return err
		}
		i := slices.IndexFunc(cases, func(c arenaCaseSummary) bool { return c.id == id })
		if i >= 0 && tried >= arenaPassRateFrom {
			rate := (solved*100 + tried/2) / tried
			cases[i].PassRate = &rate
		}
	}
	return rows.Err()
}

// writeArenaCached answers a public read with an ETag, so a client that already
// has this body is told so instead of sent it again.
func writeArenaCached(w http.ResponseWriter, r *http.Request, body any, maxAge time.Duration) {
	raw, err := json.Marshal(body)
	if err != nil {
		writeError(w, http.StatusInternalServerError, codeInternal, "Failed to load", nil)
		return
	}
	etag := fmt.Sprintf(`W/"%x"`, sha256.Sum256(raw))
	w.Header().Set("ETag", etag)
	w.Header().Set("Cache-Control", fmt.Sprintf("public, max-age=%d", int(maxAge.Seconds())))
	if r.Header.Get("If-None-Match") == etag {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	writeArenaBody(w, r, http.StatusOK, raw)
}

// arenaGzipFrom is the size a JSON answer is compressed from.
const arenaGzipFrom = 1 << 10

func writeArenaBody(w http.ResponseWriter, r *http.Request, status int, raw []byte) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Add("Vary", "Accept-Encoding")
	if len(raw) < arenaGzipFrom || !strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
		w.WriteHeader(status)
		_, _ = w.Write(raw)
		return
	}
	w.Header().Set("Content-Encoding", "gzip")
	w.WriteHeader(status)
	z := gzip.NewWriter(w)
	_, _ = z.Write(raw)
	_ = z.Close()
}

// writeArenaJSON answers with a player's own data: never cached, compressed
// when it is worth it.
func writeArenaJSON(w http.ResponseWriter, r *http.Request, status int, body any) {
	raw, err := json.Marshal(body)
	if err != nil {
		log.Printf("[ARENA] encode %s: %v", r.URL.Path, err)
		writeError(w, http.StatusInternalServerError, codeInternal, "Something went wrong. Please try again.", nil)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeArenaBody(w, r, status, raw)
}

func loadLiveArenaCase(slug string) (arenaCaseDetail, error) {
	var c arenaCaseDetail
	var needs, intro, workspace, canvas, rules string
	err := db.QueryRow(
		`SELECT slug, num, title, category, difficulty, points, version, hosted_free,
		        sandbox_needs, intro_json, workspace_json, seed_canvas_json, rules_json
		 FROM arena_cases WHERE slug = ? AND status = ?`, slug, arenaStatusLive,
	).Scan(&c.Slug, &c.Num, &c.Title, &c.Category, &c.Difficulty, &c.Points, &c.Version, &c.HostedFree,
		&needs, &intro, &workspace, &canvas, &rules)
	if err != nil {
		return c, err
	}
	for _, col := range []struct {
		raw string
		dst any
	}{
		{needs, &c.SandboxNeeds},
		{intro, &c.Intro},
		{workspace, &c.Workspace},
		{canvas, &c.SeedCanvas},
		{rules, &c.Rules},
	} {
		if err := json.Unmarshal([]byte(col.raw), col.dst); err != nil {
			return c, err
		}
	}
	return c, nil
}

// handleGetArenaCase serves a preview to a caller with no token and the case to
// a signed-in player. A token that is present but bad or expired is refused as
// it is everywhere else, so the screen can ask the player to sign in again
// instead of quietly showing the preview.
func handleGetArenaCase(w http.ResponseWriter, r *http.Request) {
	if requestToken(r) == "" {
		serveArenaCasePreview(w, r)
		return
	}
	AuthMiddleware(http.HandlerFunc(serveArenaCase)).ServeHTTP(w, r)
}

func serveArenaCasePreview(w http.ResponseWriter, r *http.Request) {
	c, err := loadLiveArenaCase(r.PathValue("slug"))
	if err != nil {
		writeArenaCaseError(w, r, err)
		return
	}
	writeJSONStatus(w, http.StatusOK, arenaCasePreview{
		arenaCaseSummary: c.arenaCaseSummary,
		Preview:          true,
		Intro: arenaIntroPreview{
			Branch:       c.Intro.Branch,
			Cycle:        c.Intro.Cycle,
			Status:       c.Intro.Status,
			Transmission: c.Intro.Transmission,
		},
	})
}

// serveArenaCase sends a case that is open to the player: solved, or the one
// they are on. It runs behind AuthMiddleware.
func serveArenaCase(w http.ResponseWriter, r *http.Request) {
	user, _ := GetUserFromContext(r)
	slug := r.PathValue("slug")

	cases, err := listLiveArenaCases()
	if err != nil {
		writeArenaCaseError(w, r, err)
		return
	}
	solved, err := solvedArenaCases(user.ID)
	if err != nil {
		writeArenaCaseError(w, r, err)
		return
	}
	markArenaProgress(cases, solved)
	i := slices.IndexFunc(cases, func(c arenaCaseSummary) bool { return c.Slug == slug })
	if i < 0 {
		writeArenaCaseError(w, r, sql.ErrNoRows)
		return
	}
	if cases[i].Status == arenaProgressLocked {
		writeError(w, http.StatusForbidden, codeCaseLocked, "This case is still locked.",
			map[string]any{"unlocks_after": arenaUnlocksAfter(cases, i)})
		return
	}

	c, err := loadLiveArenaCase(slug)
	if err != nil {
		writeArenaCaseError(w, r, err)
		return
	}
	c.Status = cases[i].Status
	writeJSONStatus(w, http.StatusOK, c)
}

// writeArenaCaseError reports a failed case lookup.
func writeArenaCaseError(w http.ResponseWriter, r *http.Request, err error) {
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, codeCaseNotFound, "Case not found", nil)
		return
	}
	log.Printf("[ARENA] load case %q: %v", r.PathValue("slug"), err)
	writeError(w, http.StatusInternalServerError, codeInternal, "Failed to load case", nil)
}
