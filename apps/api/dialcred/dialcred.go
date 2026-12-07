// Package dialcred mints and verifies the run credential that
// `whiparc sandbox proxy` presents to the Agent Gateway's /runner/dial.
//
// The deployment-wide GATEWAY_RUNNER_SECRET must never reach a process that
// executes client-supplied content (Ansible runs the client's playbook, and the
// proxy is started underneath it). A run credential is the narrow replacement:
// it names one project, one agent and one run, expires, and is accepted by
// /runner/dial only. It is signed with a key derived from the secret, so it
// reveals nothing about the secret and cannot be presented as the secret.
//
// The Gateway (whiparc/cloud, agent-gateway/internal/runcred) carries its own
// copy of Verify. Both repositories pin the format with the same golden vector
// in their tests; change one and the other must change with it.
package dialcred

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"
	"time"
)

const (
	// Prefix identifies the format version.
	Prefix = "wrc1"
	// HeaderName carries the credential on /runner/dial. It is deliberately not
	// X-Gateway-Runner-Secret, which every other endpoint compares verbatim.
	HeaderName = "X-Gateway-Run-Credential"
	// EnvVar is how the runner hands the credential to ansible-playbook and,
	// through it, to `whiparc sandbox proxy`.
	EnvVar = "WHIPARC_RUN_CREDENTIAL"

	// DefaultTTL covers the longest Ansible phase: the runner has no run
	// deadline and Ansible opens new SSH connections throughout a run.
	DefaultTTL = 2 * time.Hour
	// MaxTTL is the longest lifetime a verifier accepts, even if signed.
	MaxTTL = 6 * time.Hour
	// MaxTokenLen bounds what a verifier will parse.
	MaxTokenLen = 1024
	// ClockSkew is how far in the future iat may be, for unsynchronised clocks.
	ClockSkew = time.Minute

	keyContext = "whiparc/run-dial-credential/v1"
)

var (
	ErrMalformed = errors.New("dialcred: malformed credential")
	ErrSignature = errors.New("dialcred: bad signature")
	ErrExpired   = errors.New("dialcred: credential expired")
	ErrNotYet    = errors.New("dialcred: credential issued in the future")
	ErrLifetime  = errors.New("dialcred: credential lifetime too long")
)

// Claims is what a credential authorizes: dialing one agent of one project.
// RunID is carried for audit; the Gateway cannot tell when a run ends, so the
// expiry is what bounds it.
type Claims struct {
	ProjectID string `json:"pid"`
	AgentID   string `json:"aid"`
	RunID     string `json:"rid"`
	IssuedAt  int64  `json:"iat"`
	ExpiresAt int64  `json:"exp"`
}

// signingKey derives the credential key from the deployment secret, so the
// secret itself is never used as, or recoverable from, a credential.
func signingKey(secret string) []byte {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(keyContext))
	return mac.Sum(nil)
}

func sign(secret, payloadB64 string) []byte {
	mac := hmac.New(sha256.New, signingKey(secret))
	mac.Write([]byte(Prefix + "." + payloadB64))
	return mac.Sum(nil)
}

// Mint returns a credential for c, signed with a key derived from secret.
func Mint(secret string, c Claims) (string, error) {
	if secret == "" {
		return "", errors.New("dialcred: empty signing secret")
	}
	if c.ProjectID == "" || c.AgentID == "" || c.RunID == "" {
		return "", errors.New("dialcred: project, agent and run IDs are required")
	}
	if c.ExpiresAt <= c.IssuedAt {
		return "", errors.New("dialcred: expiry must be after issue time")
	}
	if time.Duration(c.ExpiresAt-c.IssuedAt)*time.Second > MaxTTL {
		return "", ErrLifetime
	}
	payload, err := json.Marshal(c)
	if err != nil {
		return "", err
	}
	payloadB64 := base64.RawURLEncoding.EncodeToString(payload)
	token := Prefix + "." + payloadB64 + "." + base64.RawURLEncoding.EncodeToString(sign(secret, payloadB64))
	if len(token) > MaxTokenLen {
		return "", errors.New("dialcred: credential too long")
	}
	return token, nil
}

// Verify checks signature, lifetime and expiry and returns the claims. The
// caller must still compare the claims with the request (project and agent).
func Verify(secret, token string, now time.Time) (Claims, error) {
	if secret == "" || len(token) > MaxTokenLen {
		return Claims{}, ErrMalformed
	}
	parts := strings.Split(token, ".")
	if len(parts) != 3 || parts[0] != Prefix {
		return Claims{}, ErrMalformed
	}
	got, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil {
		return Claims{}, ErrMalformed
	}
	if !hmac.Equal(got, sign(secret, parts[1])) {
		return Claims{}, ErrSignature
	}
	payload, err := base64.RawURLEncoding.DecodeString(parts[1])
	var c Claims
	if err != nil || json.Unmarshal(payload, &c) != nil {
		return Claims{}, ErrMalformed
	}
	if c.ProjectID == "" || c.AgentID == "" || c.RunID == "" {
		return Claims{}, ErrMalformed
	}
	if c.ExpiresAt <= c.IssuedAt || time.Duration(c.ExpiresAt-c.IssuedAt)*time.Second > MaxTTL {
		return Claims{}, ErrLifetime
	}
	if time.Unix(c.IssuedAt, 0).After(now.Add(ClockSkew)) {
		return Claims{}, ErrNotYet
	}
	if !now.Before(time.Unix(c.ExpiresAt, 0)) {
		return Claims{}, ErrExpired
	}
	return c, nil
}
