package main

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
	"time"
)

// expireState makes the sign-in state outlive its 10 minutes.
func expireState(t *testing.T, state string) {
	t.Helper()
	oauthStatesMutex.Lock()
	defer oauthStatesMutex.Unlock()
	entry, ok := oauthStates[state]
	if !ok {
		t.Fatalf("state %q was not stored", state)
	}
	entry.expiry = time.Now().Add(-time.Minute)
	oauthStates[state] = entry
}

// callbackWith answers the provider's callback for a state and returns the status and Location.
func callbackWith(provider, state string) (int, string, string) {
	r := httptest.NewRequest(http.MethodGet, "/api/auth/"+provider+"/callback?code=c&state="+url.QueryEscape(state), nil)
	r.SetPathValue("provider", provider)
	w := httptest.NewRecorder()
	handleOAuthCallback(w, r)
	return w.Code, w.Header().Get("Location"), w.Body.String()
}

func TestOAuthCallbackSendsAnExpiredSignInToTheTimeoutScreen(t *testing.T) {
	t.Setenv("FRONTEND_URL", "http://app.test")

	for _, provider := range []string{"google", "github"} {
		state := generateOAuthState("/arena/challenges", "")
		expireState(t, state)

		code, location, _ := callbackWith(provider, state)
		want := "http://app.test/error?code=OAUTH_TIMEOUT&provider=" + provider
		if code != http.StatusFound || location != want {
			t.Errorf("%s: got %d %q, want 302 %q", provider, code, location, want)
		}
	}
}

func TestOAuthCallbackKeepsThePlainErrorOutsideTheTimeout(t *testing.T) {
	t.Setenv("FRONTEND_URL", "http://app.test")

	// A state that was never issued, and one that is used a second time.
	used := generateOAuthState("", "")
	consumeOAuthState(used)
	for name, state := range map[string]string{"unknown": "not-a-state", "already used": used, "empty": ""} {
		code, location, body := callbackWith("google", state)
		if code != http.StatusBadRequest || location != "" {
			t.Errorf("%s: got %d %q, want the plain 400", name, code, location)
		}
		if body == "" {
			t.Errorf("%s: the plain error has no message", name)
		}
	}

	// A Connect round-trip that timed out is not a sign-in: it keeps the plain
	// error rather than offering to sign in again as someone else.
	linking := generateOAuthState("/account", "user-1")
	expireState(t, linking)
	if code, location, _ := callbackWith("github", linking); code != http.StatusBadRequest || location != "" {
		t.Errorf("expired connect: got %d %q, want the plain 400", code, location)
	}
}

func TestOAuthCallbackTimeoutNeedsAKnownProvider(t *testing.T) {
	t.Setenv("FRONTEND_URL", "http://app.test")
	state := generateOAuthState("", "")
	expireState(t, state)
	if code, _, _ := callbackWith("myspace", state); code != http.StatusNotFound {
		t.Errorf("unknown provider: got %d, want 404", code)
	}
}

func TestConsumeOAuthStateTellsExpiredFromUnknown(t *testing.T) {
	live := generateOAuthState("/x", "")
	if entry, ok := consumeOAuthState(live); !ok || entry.redirect != "/x" {
		t.Errorf("a live state should be accepted with its redirect, got %+v %v", entry, ok)
	}

	old := generateOAuthState("", "")
	expireState(t, old)
	if entry, ok := consumeOAuthState(old); ok || entry.expiry.IsZero() {
		t.Errorf("an expired state should be refused with its entry, got %+v %v", entry, ok)
	}
	if entry, ok := consumeOAuthState("never-issued"); ok || !entry.expiry.IsZero() {
		t.Errorf("an unknown state should be refused with a zero entry, got %+v %v", entry, ok)
	}
}
