package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"regexp"
	"strings"
	"time"

	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/credentials/insecure"
	healthpb "google.golang.org/grpc/health/grpc_health_v1"
	"google.golang.org/grpc/status"

	pb "api/checkspb"
)

// The Go side of the case check engine (apps/checkd). The engine is the only
// grader: when it cannot be reached there is no result, and no points.

const (
	arenaCheckGraph  = "graph"
	arenaCheckPolicy = "policy"
	arenaCheckLive   = "live"

	arenaValidateTimeout = 2 * time.Second
	arenaLoadTimeout     = 10 * time.Second
)

var arenaCheckIDPattern = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)

// arenaCheck is one acceptance check of a case, as checks.yaml writes it. Rules
// are the engine's business: only it reads them, and no response carries them.
type arenaCheck struct {
	ID    string           `json:"id" yaml:"id"`
	Label string           `json:"label" yaml:"label"`
	Kind  string           `json:"kind" yaml:"kind"`
	Rules []map[string]any `json:"rules" yaml:"rules"`
}

// arenaCheckInfo is a check as a player sees it.
type arenaCheckInfo struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Kind  string `json:"kind"`
}

type arenaEngine interface {
	Evaluate(ctx context.Context, req *pb.EvaluateRequest) (*pb.EvaluateResponse, error)
}

// arenaChecker is the engine in use. Nil when CHECKD_ADDR is not set, which
// reads to a player as the checks being busy.
var arenaChecker arenaEngine

var errArenaEngineOff = errors.New("the check engine is not configured (set CHECKD_ADDR)")

type grpcArenaEngine struct{ client pb.CheckEngineClient }

func (e grpcArenaEngine) Evaluate(ctx context.Context, req *pb.EvaluateRequest) (*pb.EvaluateResponse, error) {
	return e.client.Evaluate(ctx, req)
}

// arenaCheckConn is kept for the health check.
var arenaCheckConn *grpc.ClientConn

// initArenaChecker connects to CHECKD_ADDR. The connection is lazy, so the
// engine may start after the API. It is plain text: the port is on the internal
// network only and is never published.
func initArenaChecker() error {
	addr := strings.TrimSpace(os.Getenv("CHECKD_ADDR"))
	if addr == "" {
		return nil
	}
	conn, err := grpc.NewClient(addr, grpc.WithTransportCredentials(insecure.NewCredentials()))
	if err != nil {
		return fmt.Errorf("check engine at %q: %w", addr, err)
	}
	arenaCheckConn = conn
	arenaChecker = grpcArenaEngine{pb.NewCheckEngineClient(conn)}
	return nil
}

// arenaCheckerState is "ok", "unreachable", or "off" when none is configured.
func arenaCheckerState(ctx context.Context) string {
	if arenaCheckConn == nil {
		return "off"
	}
	ctx, cancel := context.WithTimeout(ctx, time.Second)
	defer cancel()
	res, err := healthpb.NewHealthClient(arenaCheckConn).Check(ctx, &healthpb.HealthCheckRequest{})
	if err != nil || res.Status != healthpb.HealthCheckResponse_SERVING {
		return "unreachable"
	}
	return "ok"
}

// arenaEvaluate calls the engine once, within timeout.
func arenaEvaluate(ctx context.Context, timeout time.Duration, req *pb.EvaluateRequest) (*pb.EvaluateResponse, error) {
	if arenaChecker == nil {
		return nil, errArenaEngineOff
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	return arenaChecker.Evaluate(ctx, req)
}

// loadArenaChecks asks the engine to read a case's checks, so a broken one stops
// the import instead of going live.
func loadArenaChecks(slug string, checks []arenaCheck) error {
	seen := map[string]bool{}
	for i, c := range checks {
		switch {
		case !arenaCheckIDPattern.MatchString(c.ID):
			return fmt.Errorf("check %d: the id must be lower-case letters, digits and single hyphens", i+1)
		case seen[c.ID]:
			return fmt.Errorf("check %q: the id is used twice", c.ID)
		case strings.TrimSpace(c.Label) == "":
			return fmt.Errorf("check %q: label is required", c.ID)
		case c.Kind != arenaCheckGraph && c.Kind != arenaCheckPolicy && c.Kind != arenaCheckLive:
			return fmt.Errorf("check %q: kind must be graph, policy or live", c.ID)
		}
		seen[c.ID] = true
	}
	raw, err := json.Marshal(checks)
	if err != nil {
		return err
	}
	_, err = arenaEvaluate(context.Background(), arenaLoadTimeout,
		&pb.EvaluateRequest{CaseSlug: slug, Mode: pb.Mode_MODE_LOAD, ChecksJson: string(raw)})
	if err != nil {
		if s, ok := status.FromError(err); ok && s.Code() == codes.InvalidArgument {
			return errors.New(s.Message())
		}
		return fmt.Errorf("could not ask the check engine to read the checks: %w", err)
	}
	return nil
}

func arenaCheckInfos(checks []arenaCheck) []arenaCheckInfo {
	out := make([]arenaCheckInfo, len(checks))
	for i, c := range checks {
		out[i] = arenaCheckInfo{ID: c.ID, Label: c.Label, Kind: c.Kind}
	}
	return out
}
