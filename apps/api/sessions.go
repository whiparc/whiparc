package main

import (
	"database/sql"
	"errors"
	"log"
	"net/http"
	"strings"
	"sync"
	"time"
)

// Signed-in devices. Every token carries a session id. A device is listed once
// it has made a signed-in request, and signing it out refuses its token within
// sessionCheckFor, the time a check is remembered.
//
//	GET    /api/auth/sessions
//	DELETE /api/auth/sessions/{id}
//	POST   /api/auth/sessions/sign-out-others

const (
	sessionCheckFor = time.Minute
	sessionSeenFor  = 5 * time.Minute
)

type sessionCheck struct {
	ok bool
	at time.Time
}

var (
	sessionMu     sync.Mutex
	sessionChecks = map[string]sessionCheck{}
	sessionSeen   = map[string]time.Time{}
)

func forgetSessionChecks() {
	sessionMu.Lock()
	defer sessionMu.Unlock()
	sessionChecks, sessionSeen = map[string]sessionCheck{}, map[string]time.Time{}
}

// sessionAllowed reports whether the token's session has not been signed out. A
// database error allows it: a blip must not sign everyone out.
func sessionAllowed(c *TokenClaims) bool {
	if db == nil {
		return true
	}
	key := c.ID + "/" + c.Sid
	sessionMu.Lock()
	check, ok := sessionChecks[key]
	sessionMu.Unlock()
	if ok && c.Sid != "" && time.Since(check.at) < sessionCheckFor {
		return check.ok
	}

	allowed := true
	var revoked sql.NullTime
	err := db.QueryRow("SELECT revoked_at FROM auth_sessions WHERE id = ? AND user_id = ?", c.Sid, c.ID).Scan(&revoked)
	switch {
	case err == nil:
		allowed = !revoked.Valid
	case !errors.Is(err, sql.ErrNoRows):
		return true
	}
	// "Sign out everywhere else" also covers tokens never seen.
	var notBefore int64
	var keep string
	err = db.QueryRow("SELECT not_before, keep_sid FROM auth_cutoffs WHERE user_id = ?", c.ID).Scan(&notBefore, &keep)
	if err == nil && c.Sid != keep && c.Iat < notBefore {
		allowed = false
	}

	sessionMu.Lock()
	if len(sessionChecks) > 10000 {
		sessionChecks = map[string]sessionCheck{}
	}
	sessionChecks[key] = sessionCheck{allowed, time.Now()}
	sessionMu.Unlock()
	return allowed
}

// noteSession lists the device, and keeps when it was last seen.
func noteSession(c *TokenClaims, userAgent string) {
	if db == nil || c.Sid == "" {
		return
	}
	sessionMu.Lock()
	last, ok := sessionSeen[c.Sid]
	if ok && time.Since(last) < sessionSeenFor {
		sessionMu.Unlock()
		return
	}
	if len(sessionSeen) > 10000 {
		sessionSeen = map[string]time.Time{}
	}
	sessionSeen[c.Sid] = time.Now()
	sessionMu.Unlock()

	now := arenaStamp(time.Now())
	if _, err := db.Exec(`INSERT INTO auth_sessions (id, user_id, user_agent, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)
		ON CONFLICT (id) DO UPDATE SET last_seen_at = excluded.last_seen_at`,
		c.Sid, c.ID, truncateRunes(userAgent, 200), now, now, c.Exp); err != nil {
		log.Printf("[AUTH] note session: %v", err)
	}
}

// deviceName says what a User-Agent is, roughly: enough to tell devices apart.
func deviceName(userAgent string) (name, kind string) {
	ua := strings.ToLower(userAgent)
	system := "UNKNOWN SYSTEM"
	for _, s := range [][2]string{{"iphone", "IPHONE"}, {"ipad", "IPAD"}, {"android", "ANDROID"}, {"windows", "WINDOWS"},
		{"mac os", "MACOS"}, {"darwin", "MACOS"}, {"linux", "LINUX"}} {
		if strings.Contains(ua, s[0]) {
			system = s[1]
			break
		}
	}
	if strings.HasPrefix(ua, "whiparc-cli") {
		return "WHIPARC CLI ON " + system, "cli"
	}
	browser := "BROWSER"
	for _, b := range [][2]string{{"edg/", "EDGE"}, {"firefox", "FIREFOX"}, {"chrome", "CHROME"}, {"safari", "SAFARI"}} {
		if strings.Contains(ua, b[0]) {
			browser = b[1]
			break
		}
	}
	kind = "computer"
	if system == "IPHONE" || system == "ANDROID" {
		kind = "phone"
	}
	return browser + " ON " + system, kind
}

type deviceSession struct {
	ID       string    `json:"id"`
	Name     string    `json:"name"`
	Kind     string    `json:"kind"`
	LastSeen time.Time `json:"last_seen"`
	Current  bool      `json:"current,omitempty"`
}

func registerSessionRoutes(mux *http.ServeMux) {
	handle := func(pattern string, h http.HandlerFunc) { mux.Handle(pattern, AuthMiddleware(h)) }
	handle("GET /api/auth/sessions", handleListSessions)
	handle("DELETE /api/auth/sessions/{id}", handleRevokeSession)
	handle("POST /api/auth/sessions/sign-out-others", handleSignOutOthers)
}

func handleListSessions(w http.ResponseWriter, r *http.Request) {
	user, _ := GetUserFromContext(r)
	rows, err := db.Query(`SELECT id, user_agent, last_seen_at, created_at FROM auth_sessions
		WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY last_seen_at DESC LIMIT 50`, user.ID, time.Now().Unix())
	if err != nil {
		writeArenaAttemptError(w, "list sessions", err)
		return
	}
	defer rows.Close()
	var cutoff int64
	var keep string
	_ = db.QueryRow("SELECT not_before, keep_sid FROM auth_cutoffs WHERE user_id = ?", user.ID).Scan(&cutoff, &keep)
	out := []deviceSession{}
	for rows.Next() {
		var s deviceSession
		var ua string
		var created time.Time
		if err := rows.Scan(&s.ID, &ua, &s.LastSeen, &created); err != nil {
			writeArenaAttemptError(w, "read sessions", err)
			return
		}
		s.Name, s.Kind = deviceName(ua)
		s.Current = s.ID == user.Sid
		out = append(out, s)
	}
	writeArenaJSON(w, r, http.StatusOK, map[string]any{"sessions": out})
}

func handleRevokeSession(w http.ResponseWriter, r *http.Request) {
	user, _ := GetUserFromContext(r)
	res, err := db.Exec("UPDATE auth_sessions SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL",
		arenaStamp(time.Now()), r.PathValue("id"), user.ID)
	if err != nil {
		writeArenaAttemptError(w, "revoke session", err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, http.StatusNotFound, "", "That device is not signed in.", nil)
		return
	}
	forgetSessionChecks()
	w.WriteHeader(http.StatusNoContent)
}

func handleSignOutOthers(w http.ResponseWriter, r *http.Request) {
	user, _ := GetUserFromContext(r)
	now := time.Now()
	_, err := db.Exec("UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND id <> ? AND revoked_at IS NULL",
		arenaStamp(now), user.ID, user.Sid)
	if err == nil {
		_, err = db.Exec(`INSERT INTO auth_cutoffs (user_id, not_before, keep_sid) VALUES (?, ?, ?)
			ON CONFLICT (user_id) DO UPDATE SET not_before = excluded.not_before, keep_sid = excluded.keep_sid`,
			user.ID, now.UnixMilli(), user.Sid)
	}
	if err != nil {
		writeArenaAttemptError(w, "sign out others", err)
		return
	}
	forgetSessionChecks()
	w.WriteHeader(http.StatusNoContent)
}
