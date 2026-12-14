package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	_ "modernc.org/sqlite"
)

type fakeProvider struct{}

// RoundTrip answers GitHub's token and user calls without leaving the process.
func (fakeProvider) RoundTrip(r *http.Request) (*http.Response, error) {
	body := `{"id":42,"login":"octo","email":"octo@test.com"}`
	if strings.Contains(r.URL.Path, "access_token") {
		body = `{"access_token":"tok"}`
	}
	return &http.Response{StatusCode: http.StatusOK, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(body))}, nil
}

// linkRoundTrip runs a signed-in "Connect GitHub" from the login redirect to the
// callback and returns where the browser is sent at the end.
func linkRoundTrip(t *testing.T, userID, redirect string) string {
	t.Helper()
	query := url.Values{"link_ticket": {generateLinkTicket(userID)}}
	if redirect != "" {
		query.Set("redirect", redirect)
	}
	login := httptest.NewRequest(http.MethodGet, "/api/auth/github/login?"+query.Encode(), nil)
	login.SetPathValue("provider", "github")
	w := httptest.NewRecorder()
	handleOAuthLogin(w, login)
	toProvider, err := url.Parse(w.Header().Get("Location"))
	if err != nil || toProvider.Query().Get("state") == "" {
		t.Fatalf("login did not redirect with a state: %d %s", w.Code, w.Body.String())
	}

	callback := httptest.NewRequest(http.MethodGet, "/api/auth/github/callback?code=c&state="+toProvider.Query().Get("state"), nil)
	callback.SetPathValue("provider", "github")
	w = httptest.NewRecorder()
	handleOAuthCallback(w, callback)
	return w.Header().Get("Location")
}

func TestOAuthLinkReturnsToStartingPage(t *testing.T) {
	oldDB := db
	testDB := setupAuthTestDB(t)
	defer testDB.Close()
	db = testDB
	defer func() { db = oldDB }()

	oldTransport := http.DefaultClient.Transport
	http.DefaultClient.Transport = fakeProvider{}
	defer func() { http.DefaultClient.Transport = oldTransport }()

	t.Setenv("GITHUB_CLIENT_ID", "test-client")
	t.Setenv("FRONTEND_URL", "http://app.test")

	for _, id := range []string{"u_first", "u_second"} {
		if _, err := testDB.Exec("INSERT INTO users (id, email, password_hash, name, email_verified) VALUES (?, ?, 'hash', 'User', TRUE)", id, id+"@test.com"); err != nil {
			t.Fatalf("insert %s: %v", id, err)
		}
	}

	cases := []struct {
		name, userID, redirect, want string
	}{
		{"arena page", "u_first", "/arena/challenges", "http://app.test/arena/challenges?linked=github"},
		{"home page", "u_first", "/", "http://app.test/?linked=github"},
		{"no page given", "u_first", "", "http://app.test/account?linked=github"},
		{"another site is ignored", "u_first", "//evil.test/x", "http://app.test/account?linked=github"},
		{"identity taken", "u_second", "/arena/archive", "http://app.test/arena/archive?linkError=already_linked"},
	}
	for _, c := range cases {
		if got := linkRoundTrip(t, c.userID, c.redirect); got != c.want {
			t.Errorf("%s: redirected to %q, want %q", c.name, got, c.want)
		}
	}
}

// refusedRoundTrip starts a sign-in or a Connect (userID set) and answers the
// callback the way a provider does when it sends no code.
func refusedRoundTrip(t *testing.T, userID, redirect, query string) (int, string) {
	t.Helper()
	start := url.Values{}
	if userID != "" {
		start.Set("link_ticket", generateLinkTicket(userID))
	}
	if redirect != "" {
		start.Set("redirect", redirect)
	}
	login := httptest.NewRequest(http.MethodGet, "/api/auth/github/login?"+start.Encode(), nil)
	login.SetPathValue("provider", "github")
	w := httptest.NewRecorder()
	handleOAuthLogin(w, login)
	toProvider, err := url.Parse(w.Header().Get("Location"))
	if err != nil || toProvider.Query().Get("state") == "" {
		t.Fatalf("login did not redirect with a state: %d %s", w.Code, w.Body.String())
	}

	callback := httptest.NewRequest(http.MethodGet, "/api/auth/github/callback?state="+toProvider.Query().Get("state")+query, nil)
	callback.SetPathValue("provider", "github")
	w = httptest.NewRecorder()
	handleOAuthCallback(w, callback)
	return w.Code, w.Header().Get("Location")
}

func TestOAuthCancelReturnsToStartingPage(t *testing.T) {
	t.Setenv("GITHUB_CLIENT_ID", "test-client")
	t.Setenv("FRONTEND_URL", "http://app.test")

	cancel := "&error=access_denied"
	cases := []struct {
		name, userID, redirect, query, want string
	}{
		{"connect from the arena", "u_first", "/arena/archive", cancel, "http://app.test/arena/archive?linkError=cancelled"},
		{"connect from /account", "u_first", "", cancel, "http://app.test/account?linkError=cancelled"},
		{"connect refused", "u_first", "/", "&error=application_suspended", "http://app.test/?linkError=link_failed"},
		{"sign-in", "", "", cancel, "http://app.test/login?notice=oauth_cancelled"},
		{"sign-in keeps its destination", "", "/arena/challenges", cancel, "http://app.test/login?notice=oauth_cancelled&redirect=%2Farena%2Fchallenges"},
		{"sign-in refused", "", "", "&error=redirect_uri_mismatch", "http://app.test/login?notice=oauth_failed"},
	}
	for _, c := range cases {
		code, got := refusedRoundTrip(t, c.userID, c.redirect, c.query)
		if code != http.StatusTemporaryRedirect || got != c.want {
			t.Errorf("%s: got %d %q, want a redirect to %q", c.name, code, got, c.want)
		}
	}

	if code, _ := refusedRoundTrip(t, "", "", ""); code != http.StatusBadRequest {
		t.Errorf("no code and no reason: got %d, want 400", code)
	}
}
