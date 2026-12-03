package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"api/dialcred"
	"api/vault"
)

const runCredentialTestSecret = "deployment-wide-gateway-secret-for-tests"

func setRunCredentialEnv(t *testing.T, gatewayURL string) {
	t.Helper()
	t.Setenv("GATEWAY_RUNNER_SECRET", runCredentialTestSecret)
	t.Setenv("GATEWAY_URL", gatewayURL)
	t.Setenv("RUNNER_DIAL_CREDENTIAL_TTL", "")
	resetGatewayCapabilityCache()
	t.Cleanup(resetGatewayCapabilityCache)
}

func TestMintRunCredentialIsBoundToProjectAgentAndRun(t *testing.T) {
	setRunCredentialEnv(t, "http://gateway.invalid")

	before := time.Now()
	token, err := mintRunCredential("proj_1", "agent_1")("run_1")
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(token, runCredentialTestSecret) || token == runCredentialTestSecret {
		t.Fatal("the credential contains the deployment-wide secret")
	}
	claims, err := dialcred.Verify(runCredentialTestSecret, token, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if claims.ProjectID != "proj_1" || claims.AgentID != "agent_1" || claims.RunID != "run_1" {
		t.Errorf("claims = %+v", claims)
	}
	if got := time.Unix(claims.ExpiresAt, 0).Sub(before); got < dialcred.DefaultTTL-time.Minute || got > dialcred.DefaultTTL+time.Minute {
		t.Errorf("lifetime = %v, want about %v", got, dialcred.DefaultTTL)
	}
}

func TestMintRunCredentialFailsWithoutSecret(t *testing.T) {
	setRunCredentialEnv(t, "http://gateway.invalid")
	t.Setenv("GATEWAY_RUNNER_SECRET", "")
	if _, err := mintRunCredential("proj_1", "agent_1")("run_1"); err == nil {
		t.Fatal("minted a credential with no secret configured")
	}
}

func TestRunCredentialTTLConfiguration(t *testing.T) {
	for _, tt := range []struct {
		env  string
		want time.Duration
	}{
		{"", dialcred.DefaultTTL},
		{"30m", 30 * time.Minute},
		{"100h", dialcred.MaxTTL},
		{"garbage", dialcred.DefaultTTL},
		{"-5m", dialcred.DefaultTTL},
		{"0s", dialcred.DefaultTTL},
	} {
		t.Setenv("RUNNER_DIAL_CREDENTIAL_TTL", tt.env)
		if got := runCredentialTTL(); got != tt.want {
			t.Errorf("RUNNER_DIAL_CREDENTIAL_TTL=%q: %v, want %v", tt.env, got, tt.want)
		}
	}
}

func fakeGateway(t *testing.T, status int, body string) (*httptest.Server, *atomic.Int32) {
	t.Helper()
	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/runner/capabilities" {
			http.NotFound(w, r)
			return
		}
		hits.Add(1)
		// The preflight is unauthenticated and must not send the secret.
		for name, values := range r.Header {
			for _, v := range values {
				if strings.Contains(v, runCredentialTestSecret) {
					t.Errorf("capability probe sent the secret in header %s", name)
				}
			}
		}
		w.WriteHeader(status)
		_, _ = w.Write([]byte(body))
	}))
	t.Cleanup(srv.Close)
	return srv, &hits
}

func TestCheckGatewayAcceptsRunCredentials(t *testing.T) {
	tests := []struct {
		name    string
		status  int
		body    string
		wantErr string // empty means success
	}{
		{"supported", 200, `{"dial_credential_versions":[1]}`, ""},
		{"supported among others", 200, `{"dial_credential_versions":[1,2]}`, ""},
		{"gateway without the endpoint", 404, "404 page not found", "too old"},
		{"version missing", 200, `{"dial_credential_versions":[2]}`, "version 1"},
		{"empty list", 200, `{"dial_credential_versions":[]}`, "version 1"},
		{"no field", 200, `{}`, "version 1"},
		{"not json", 200, `<html>`, "unreadable"},
		{"server error", 500, "", "status 500"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			srv, _ := fakeGateway(t, tt.status, tt.body)
			setRunCredentialEnv(t, srv.URL)
			err := checkGatewayAcceptsRunCredentials()
			switch {
			case tt.wantErr == "" && err != nil:
				t.Fatalf("unexpected error: %v", err)
			case tt.wantErr != "" && (err == nil || !strings.Contains(err.Error(), tt.wantErr)):
				t.Fatalf("error = %v, want one containing %q", err, tt.wantErr)
			}
		})
	}
}

func TestCheckGatewayFailsWhenUnreachableOrUnconfigured(t *testing.T) {
	srv, _ := fakeGateway(t, 200, `{"dial_credential_versions":[1]}`)
	setRunCredentialEnv(t, srv.URL)
	srv.Close()
	if err := checkGatewayAcceptsRunCredentials(); err == nil || !strings.Contains(err.Error(), "could not reach") {
		t.Errorf("error = %v, want an unreachable-gateway error", err)
	}

	srv2, _ := fakeGateway(t, 200, `{"dial_credential_versions":[1]}`)
	setRunCredentialEnv(t, srv2.URL)
	t.Setenv("GATEWAY_RUNNER_SECRET", "")
	if err := checkGatewayAcceptsRunCredentials(); err == nil || !strings.Contains(err.Error(), "GATEWAY_RUNNER_SECRET") {
		t.Errorf("error = %v, want a missing-secret error", err)
	}
}

func TestCheckGatewayCachesOnlySuccess(t *testing.T) {
	srv, hits := fakeGateway(t, 200, `{"dial_credential_versions":[1]}`)
	setRunCredentialEnv(t, srv.URL)
	for range 3 {
		if err := checkGatewayAcceptsRunCredentials(); err != nil {
			t.Fatal(err)
		}
	}
	if got := hits.Load(); got != 1 {
		t.Errorf("capability requests = %d, want 1 (cached)", got)
	}

	// A different Gateway URL is not served from the cache.
	other, otherHits := fakeGateway(t, 200, `{"dial_credential_versions":[1]}`)
	t.Setenv("GATEWAY_URL", other.URL)
	if err := checkGatewayAcceptsRunCredentials(); err != nil {
		t.Fatal(err)
	}
	if otherHits.Load() != 1 {
		t.Errorf("the second Gateway was not asked")
	}

	// A failure is not cached: once the Gateway is upgraded the next run works.
	var upgraded atomic.Bool
	flaky := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !upgraded.Load() {
			http.NotFound(w, r)
			return
		}
		_, _ = w.Write([]byte(`{"dial_credential_versions":[1]}`))
	}))
	defer flaky.Close()
	t.Setenv("GATEWAY_URL", flaky.URL)
	if err := checkGatewayAcceptsRunCredentials(); err == nil {
		t.Fatal("old Gateway accepted")
	}
	upgraded.Store(true)
	if err := checkGatewayAcceptsRunCredentials(); err != nil {
		t.Fatalf("after the Gateway was upgraded: %v", err)
	}
}

// A run credential must not open any of the API's internal endpoints, which
// authenticate with the deployment-wide secret. The handlers check the secret
// before touching the database, so none is needed here. The control case
// proves each handler is reached with the real secret.
func TestRunCredentialCannotCallInternalEndpoints(t *testing.T) {
	setRunCredentialEnv(t, "http://gateway.invalid")
	credential, err := mintRunCredential("proj_1", "agent_1")("run_1")
	if err != nil {
		t.Fatal(err)
	}
	// A credential for another project and agent, to be sure the project
	// binding is irrelevant: none of these endpoints take one.
	otherCredential, _ := mintRunCredential("proj_other", "agent_other")("run_2")

	endpoints := []struct {
		name    string
		handler http.HandlerFunc
		path    string
	}{
		{"agent status callback", handleAgentStatusCallback, "/api/internal/agents/agent_1/callback"},
		{"agent token registration", handleRegisterAgentToken, "/api/internal/agent-tokens"},
		{"agent token validation", handleValidateAgentToken, "/api/internal/agent-tokens/validate"},
	}
	for _, ep := range endpoints {
		call := func(headers map[string]string) int {
			req := httptest.NewRequest(http.MethodPost, ep.path, strings.NewReader("not json"))
			req.SetPathValue("agentId", "agent_1")
			for k, v := range headers {
				req.Header.Set(k, v)
			}
			w := httptest.NewRecorder()
			ep.handler(w, req)
			return w.Code
		}

		if got := call(map[string]string{"X-Gateway-Runner-Secret": runCredentialTestSecret}); got != http.StatusBadRequest {
			t.Errorf("%s with the real secret: status %d, want 400 (past authentication)", ep.name, got)
		}
		for name, headers := range map[string]map[string]string{
			"credential as the secret":       {"X-Gateway-Runner-Secret": credential},
			"other credential as the secret": {"X-Gateway-Runner-Secret": otherCredential},
			"credential in its own header":   {dialcred.HeaderName: credential},
			"credential in both headers":     {"X-Gateway-Runner-Secret": credential, dialcred.HeaderName: credential},
			"no authentication":              {},
		} {
			if got := call(headers); got != http.StatusUnauthorized {
				t.Errorf("%s, %s: status %d, want 401", ep.name, name, got)
			}
		}
	}
}

func TestResolvePairedAgentCarriesCredentialHooksNotTheSecret(t *testing.T) {
	setRunCredentialEnv(t, "http://gateway.invalid")
	t.Setenv("SANDBOX_AGENT_BETA", "true")

	oldDB := db
	testDB := setupAuthTestDB(t)
	defer testDB.Close()
	db = testDB
	defer func() { db = oldDB }()

	cipher, nonce, tag, err := vault.Encrypt([]byte("agent-private-key"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO paired_agents
		(id, project_id, agent_id, name, public_key, encrypted_private_key, nonce, auth_tag, key_fingerprint, status, created_by)
		VALUES ('rec_1', 'proj_1', 'agent_1', 'laptop', 'pub', ?, ?, ?, 'fp', 'ACTIVE', 'user_1')`, cipher, nonce, tag); err != nil {
		t.Fatal(err)
	}

	agent := resolvePairedAgent("proj_1")
	if agent == nil {
		t.Fatal("no agent resolved")
	}
	if agent.CheckRunCredentials == nil || agent.MintRunCredential == nil {
		t.Fatal("the agent context has no run credential hooks")
	}
	token, err := agent.MintRunCredential("run_9")
	if err != nil {
		t.Fatal(err)
	}
	claims, err := dialcred.Verify(runCredentialTestSecret, token, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if claims.ProjectID != "proj_1" || claims.AgentID != "agent_1" || claims.RunID != "run_9" {
		t.Errorf("claims = %+v", claims)
	}
}
