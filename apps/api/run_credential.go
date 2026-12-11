package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"slices"
	"sync"
	"time"

	"api/dialcred"
)

// Run credentials for local_agent runs. The runner starts ansible-playbook on a
// client-supplied playbook, and `whiparc sandbox proxy` runs underneath it, so
// whatever the proxy authenticates with is readable by client content. It must
// not be GATEWAY_RUNNER_SECRET, which also authorizes this API's internal agent
// endpoints and the Gateway's server-to-server endpoints. Instead the API mints
// a credential for one project, one agent and one run, accepted only by the
// Gateway's /runner/dial (see package dialcred). The secret itself stays in this
// process and is never put in a child's environment.

// gatewayCapabilitiesCacheTTL bounds how often the preflight asks the Gateway.
const gatewayCapabilitiesCacheTTL = 60 * time.Second

// gatewayCapabilities is the Gateway's GET /runner/capabilities response.
type gatewayCapabilities struct {
	DialCredentialVersions []int `json:"dial_credential_versions"`
}

var gatewayCapabilityCache struct {
	sync.Mutex
	url       string
	checkedAt time.Time
}

// resetGatewayCapabilityCache is for tests.
func resetGatewayCapabilityCache() {
	gatewayCapabilityCache.Lock()
	defer gatewayCapabilityCache.Unlock()
	gatewayCapabilityCache.url = ""
	gatewayCapabilityCache.checkedAt = time.Time{}
}

// runCredentialTTL is RUNNER_DIAL_CREDENTIAL_TTL (a Go duration), capped at
// dialcred.MaxTTL. An unset or invalid value gives dialcred.DefaultTTL.
func runCredentialTTL() time.Duration {
	raw := os.Getenv("RUNNER_DIAL_CREDENTIAL_TTL")
	if raw == "" {
		return dialcred.DefaultTTL
	}
	d, err := time.ParseDuration(raw)
	if err != nil || d <= 0 {
		return dialcred.DefaultTTL
	}
	return min(d, dialcred.MaxTTL)
}

// checkGatewayAcceptsRunCredentials fails unless the Gateway says it accepts
// version 1 run credentials. Only a success is cached, so a Gateway deployed
// after the API is noticed within the cache window.
func checkGatewayAcceptsRunCredentials() error {
	if gatewayRunnerSecret() == "" {
		return errors.New("GATEWAY_RUNNER_SECRET is not set on the API, so no Gateway credential can be created")
	}
	base := gatewayBaseURL()

	gatewayCapabilityCache.Lock()
	cached := gatewayCapabilityCache.url == base && time.Since(gatewayCapabilityCache.checkedAt) < gatewayCapabilitiesCacheTTL
	gatewayCapabilityCache.Unlock()
	if cached {
		return nil
	}

	client := &http.Client{Timeout: 5 * time.Second}
	resp, err := client.Get(base + "/runner/capabilities")
	if err != nil {
		return fmt.Errorf("could not reach the Agent Gateway: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusNotFound {
		return errors.New("the Agent Gateway is too old to accept run credentials; deploy the Gateway release that adds them before this API")
	}
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("the Agent Gateway returned status %d for its capabilities", resp.StatusCode)
	}
	var caps gatewayCapabilities
	if err := json.NewDecoder(io.LimitReader(resp.Body, 4096)).Decode(&caps); err != nil {
		return fmt.Errorf("unreadable Agent Gateway capabilities: %w", err)
	}
	if !slices.Contains(caps.DialCredentialVersions, 1) {
		return errors.New("the Agent Gateway does not accept version 1 run credentials; deploy the Gateway release that adds them before this API")
	}

	gatewayCapabilityCache.Lock()
	gatewayCapabilityCache.url = base
	gatewayCapabilityCache.checkedAt = time.Now()
	gatewayCapabilityCache.Unlock()
	return nil
}

// mintRunCredential returns the credential for one run of one agent. The caller
// (the runner) never sees the signing secret, only this closure.
func mintRunCredential(projectID, agentID string) func(runID string) (string, error) {
	return func(runID string) (string, error) {
		now := time.Now()
		return dialcred.Mint(gatewayRunnerSecret(), dialcred.Claims{
			ProjectID: projectID,
			AgentID:   agentID,
			RunID:     runID,
			IssuedAt:  now.Unix(),
			ExpiresAt: now.Add(runCredentialTTL()).Unix(),
		})
	}
}
