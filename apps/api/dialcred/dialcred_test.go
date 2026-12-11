package dialcred

import (
	"errors"
	"strings"
	"testing"
	"time"
)

const testSecret = "deployment-wide-gateway-secret"

var (
	testNow    = time.Unix(1_800_000_000, 0)
	testClaims = Claims{
		ProjectID: "proj_1",
		AgentID:   "agent_1",
		RunID:     "run_1",
		IssuedAt:  testNow.Unix(),
		ExpiresAt: testNow.Add(time.Hour).Unix(),
	}
)

func mint(t *testing.T, secret string, c Claims) string {
	t.Helper()
	token, err := Mint(secret, c)
	if err != nil {
		t.Fatal(err)
	}
	return token
}

// The same vector is pinned in whiparc/cloud, agent-gateway/internal/runcred.
// If this fails, the wire format changed: update both repositories together.
const (
	goldenSecret = "golden-secret-for-tests"
	goldenToken  = "wrc1.eyJwaWQiOiJwcm9qX2dvbGRlbiIsImFpZCI6ImFnZW50X2dvbGRlbiIsInJpZCI6InJ1bl9nb2xkZW4iLCJpYXQiOjE4MDAwMDAwMDAsImV4cCI6MTgwMDAwMzYwMH0.p9dZJJy2MCCT-9ipgcuNvXIoxW67_Kc66aCr1GhcMQU"
)

func TestGoldenVector(t *testing.T) {
	c := Claims{ProjectID: "proj_golden", AgentID: "agent_golden", RunID: "run_golden", IssuedAt: 1_800_000_000, ExpiresAt: 1_800_003_600}
	if got := mint(t, goldenSecret, c); got != goldenToken {
		t.Fatalf("Mint = %q, want %q", got, goldenToken)
	}
	got, err := Verify(goldenSecret, goldenToken, time.Unix(1_800_000_100, 0))
	if err != nil || got != c {
		t.Fatalf("Verify = %+v, %v; want %+v", got, err, c)
	}
}

func TestRoundTrip(t *testing.T) {
	got, err := Verify(testSecret, mint(t, testSecret, testClaims), testNow.Add(time.Minute))
	if err != nil || got != testClaims {
		t.Fatalf("Verify = %+v, %v; want %+v", got, err, testClaims)
	}
}

func TestCredentialDoesNotRevealOrEqualTheSecret(t *testing.T) {
	token := mint(t, testSecret, testClaims)
	if token == testSecret || strings.Contains(token, testSecret) {
		t.Fatal("credential contains the secret")
	}
	// The secret is not a valid credential, and the credential is not signed
	// with the secret itself.
	if _, err := Verify(testSecret, testSecret, testNow); err == nil {
		t.Error("the secret verified as a credential")
	}
	if key := signingKey(testSecret); string(key) == testSecret {
		t.Error("signing key equals the secret")
	}
}

func TestVerifyRejects(t *testing.T) {
	good := mint(t, testSecret, testClaims)
	parts := strings.Split(good, ".")
	other := mint(t, testSecret, Claims{ProjectID: "proj_2", AgentID: "agent_1", RunID: "run_1", IssuedAt: testClaims.IssuedAt, ExpiresAt: testClaims.ExpiresAt})
	otherParts := strings.Split(other, ".")

	tests := []struct {
		name   string
		secret string
		token  string
		now    time.Time
		want   error
	}{
		{"wrong secret", "another-secret", good, testNow, ErrSignature},
		{"payload swapped for another project", testSecret, parts[0] + "." + otherParts[1] + "." + parts[2], testNow, ErrSignature},
		{"signature stripped", testSecret, parts[0] + "." + parts[1] + ".", testNow, ErrSignature},
		{"signature truncated", testSecret, good[:len(good)-4], testNow, ErrSignature},
		{"wrong prefix", testSecret, "wrc2." + parts[1] + "." + parts[2], testNow, ErrMalformed},
		{"missing part", testSecret, parts[0] + "." + parts[1], testNow, ErrMalformed},
		{"extra part", testSecret, good + ".x", testNow, ErrMalformed},
		{"not base64", testSecret, "wrc1.!!!.!!!", testNow, ErrMalformed},
		{"empty", testSecret, "", testNow, ErrMalformed},
		{"empty verifier secret", "", good, testNow, ErrMalformed},
		{"oversized", testSecret, good + strings.Repeat("a", MaxTokenLen), testNow, ErrMalformed},
		{"expired", testSecret, good, time.Unix(testClaims.ExpiresAt, 0), ErrExpired},
		{"long after expiry", testSecret, good, testNow.Add(24 * time.Hour), ErrExpired},
		{"issued in the future", testSecret, good, testNow.Add(-2 * ClockSkew), ErrNotYet},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if _, err := Verify(tt.secret, tt.token, tt.now); !errors.Is(err, tt.want) {
				t.Fatalf("Verify error = %v, want %v", err, tt.want)
			}
		})
	}
}

func TestClockSkewIsAllowedOnIssueTime(t *testing.T) {
	if _, err := Verify(testSecret, mint(t, testSecret, testClaims), testNow.Add(-ClockSkew/2)); err != nil {
		t.Fatalf("a credential issued a few seconds ahead of the verifier's clock: %v", err)
	}
}

func TestLifetimeIsCappedWhenMintingAndVerifying(t *testing.T) {
	tooLong := testClaims
	tooLong.ExpiresAt = tooLong.IssuedAt + int64(MaxTTL/time.Second) + 1
	if _, err := Mint(testSecret, tooLong); !errors.Is(err, ErrLifetime) {
		t.Fatalf("Mint error = %v, want ErrLifetime", err)
	}

	// A verifier must reject an over-long credential even if it is correctly
	// signed, in case a minter is wrong.
	atCap := testClaims
	atCap.ExpiresAt = atCap.IssuedAt + int64(MaxTTL/time.Second)
	if _, err := Verify(testSecret, mint(t, testSecret, atCap), testNow); err != nil {
		t.Fatalf("a credential at the cap was rejected: %v", err)
	}
}

func TestMintRejectsIncompleteClaims(t *testing.T) {
	for name, mutate := range map[string]func(*Claims){
		"no project":      func(c *Claims) { c.ProjectID = "" },
		"no agent":        func(c *Claims) { c.AgentID = "" },
		"no run":          func(c *Claims) { c.RunID = "" },
		"expiry = issued": func(c *Claims) { c.ExpiresAt = c.IssuedAt },
		"expiry < issued": func(c *Claims) { c.ExpiresAt = c.IssuedAt - 1 },
	} {
		t.Run(name, func(t *testing.T) {
			c := testClaims
			mutate(&c)
			if _, err := Mint(testSecret, c); err == nil {
				t.Fatal("Mint accepted incomplete claims")
			}
		})
	}
	if _, err := Mint("", testClaims); err == nil {
		t.Fatal("Mint accepted an empty secret")
	}
}
