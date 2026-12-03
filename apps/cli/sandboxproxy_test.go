package main

// Tests for how `whiparc sandbox proxy` authenticates to the Gateway's
// /runner/dial: with the per-run credential the runner provides, never with the
// deployment-wide secret when a credential is present.

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gorilla/websocket"
)

func envOf(vars map[string]string) func(string) string {
	return func(k string) string { return vars[k] }
}

func TestProxyDialHeaderPrefersRunCredential(t *testing.T) {
	h, err := proxyDialHeader(envOf(map[string]string{
		"WHIPARC_RUN_CREDENTIAL": "wrc1.credential",
		"WHIPARC_GATEWAY_SECRET": "deployment-wide-secret",
	}))
	if err != nil {
		t.Fatal(err)
	}
	if got := h.Get("X-Gateway-Run-Credential"); got != "wrc1.credential" {
		t.Errorf("credential header = %q", got)
	}
	if len(h) != 1 {
		t.Errorf("headers = %v, want only the credential: the secret must not be sent alongside it", h)
	}
}

func TestProxyDialHeaderFallsBackToLegacySecretForAnOlderRunner(t *testing.T) {
	h, err := proxyDialHeader(envOf(map[string]string{"WHIPARC_GATEWAY_SECRET": "deployment-wide-secret"}))
	if err != nil {
		t.Fatal(err)
	}
	if got := h.Get("X-Gateway-Runner-Secret"); got != "deployment-wide-secret" || len(h) != 1 {
		t.Errorf("headers = %v", h)
	}
}

func TestProxyDialHeaderRequiresSomething(t *testing.T) {
	if _, err := proxyDialHeader(envOf(nil)); err == nil || !strings.Contains(err.Error(), "WHIPARC_RUN_CREDENTIAL") {
		t.Errorf("error = %v, want one naming WHIPARC_RUN_CREDENTIAL", err)
	}
}

func TestProxyDialURL(t *testing.T) {
	for in, want := range map[string]string{
		"http://gateway.example:9090":   "ws://gateway.example:9090/runner/dial?agent_id=a+1&project_id=p&service=ssh%3A2222",
		"https://gateway.example/base/": "wss://gateway.example/runner/dial?agent_id=a+1&project_id=p&service=ssh%3A2222",
	} {
		got, err := proxyDialURL(in, "a 1", "ssh:2222", "p")
		if err != nil || got != want {
			t.Errorf("proxyDialURL(%q) = %q, %v; want %q", in, got, err, want)
		}
	}
}

// The proxy dials the real URL with the real header: a fake Gateway records
// what it received.
func TestProxyPresentsCredentialToGateway(t *testing.T) {
	var gotHeader http.Header
	var gotQuery map[string]string
	upgrader := websocket.Upgrader{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotHeader = r.Header.Clone()
		gotQuery = map[string]string{
			"agent_id": r.URL.Query().Get("agent_id"), "service": r.URL.Query().Get("service"), "project_id": r.URL.Query().Get("project_id"),
		}
		if r.URL.Path != "/runner/dial" {
			http.NotFound(w, r)
			return
		}
		ws, err := upgrader.Upgrade(w, r, nil)
		if err == nil {
			ws.Close()
		}
	}))
	defer srv.Close()

	header, err := proxyDialHeader(envOf(map[string]string{
		"WHIPARC_RUN_CREDENTIAL": "wrc1.credential",
		"WHIPARC_GATEWAY_SECRET": "deployment-wide-secret",
	}))
	if err != nil {
		t.Fatal(err)
	}
	dialURL, err := proxyDialURL(srv.URL, "agent_1", "ssh:2222", "proj_1")
	if err != nil {
		t.Fatal(err)
	}
	ws, _, err := websocket.DefaultDialer.Dial(dialURL, header)
	if err != nil {
		t.Fatal(err)
	}
	ws.Close()

	if got := gotHeader.Get("X-Gateway-Run-Credential"); got != "wrc1.credential" {
		t.Errorf("gateway saw credential %q", got)
	}
	if got := gotHeader.Get("X-Gateway-Runner-Secret"); got != "" {
		t.Errorf("gateway saw the deployment-wide secret %q", got)
	}
	if gotQuery["agent_id"] != "agent_1" || gotQuery["service"] != "ssh:2222" || gotQuery["project_id"] != "proj_1" {
		t.Errorf("query = %v", gotQuery)
	}
}
