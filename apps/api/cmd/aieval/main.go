// Command aieval measures how reliably a model provider turns plain-language
// prompts into catalog-legal graphs, which is the Phase 1 exit metric of AI
// mode.
//
// Each prompt goes through the same path as production: the provider, then
// aigen.Validate, then the layout step. The proposals that validate are written
// to the results file, where a second stage (apps/web, vitest) compiles them
// with the real Terraform and Ansible generators.
//
// It is a manual tool, never run in CI. With the claude provider it makes paid
// API calls, so it refuses to start without -yes.
//
//	ANTHROPIC_API_KEY=... go run ./cmd/aieval -yes
//	go run ./cmd/aieval -provider mock          # free; checks the harness only
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/signal"
	"sort"
	"strings"
	"time"

	"api/aigen"
	"api/catalog"
	"api/importer"
	"api/readiness"
)

const (
	outcomeClean         = "clean"          // validated with no adjustments
	outcomeRepaired      = "repaired"       // validated; the validator dropped or replaced something
	outcomeRejected      = "rejected"       // the model answered but the output was unusable
	outcomeProviderError = "provider_error" // no answer
)

// Error classes. The first three are about reaching or configuring the
// provider, not about the model, so they are excluded from the model's rates.
const (
	classUnavailable = "unavailable"
	classTimeout     = "timeout"
	classRejected    = "provider_rejected" // bad key, bad model name, bad request
	classTruncated   = "truncated"
	classNoResult    = "no_result"
	classOther       = "other"
)

func isInfra(class string) bool {
	return class == classUnavailable || class == classTimeout || class == classRejected || class == classOther
}

// offCatalogCodes are validator warnings that mean the model reached outside
// what the schema allowed.
var offCatalogCodes = map[string]bool{
	aigen.WarnRestrictedType: true, aigen.WarnForbiddenField: true, aigen.WarnParamLocked: true,
	aigen.WarnUnknownType: true, aigen.WarnUnknownParam: true,
}

type result struct {
	ID       string `json:"id"`
	Category string `json:"category"`
	Prompt   string `json:"prompt"`

	Outcome    string `json:"outcome"`
	ErrorClass string `json:"errorClass,omitempty"`
	// ErrorDetail is the error text for provider failures. The provider errors
	// carry the HTTP status and error type but never response text.
	ErrorDetail string `json:"errorDetail,omitempty"`
	// providerMessage is the provider's own explanation of a failure. It is for
	// the developer's terminal only (-show-error): it can echo request content, so
	// it is never written to the results file.
	providerMessage string

	// ExpectedEmpty marks a rejected run whose empty answer was the right one for
	// its prompt (Case.EmptyOK). It is still outcome "rejected", so the usable
	// rate is unchanged, but it counts as correct in the "answered correctly" rate.
	ExpectedEmpty bool `json:"expectedEmpty,omitempty"`
	// Decline is the reason code the model gave for building nothing, "" if none.
	Decline string `json:"decline,omitempty"`

	Warnings  []aigen.Warning `json:"warnings,omitempty"`
	NodeTypes []string        `json:"nodeTypes,omitempty"`
	// Notes is what the model said it left out, after cleaning (aigen.CleanNotes).
	Notes []string `json:"notes,omitempty"`

	// IntentMet and ParamsMet are nil when the case does not score them, or when
	// the run never reached the model (infrastructure errors).
	IntentMet *bool `json:"intentMet,omitempty"`
	ParamsMet *bool `json:"paramsMet,omitempty"`
	// ChainMet and ReadyMet score a pipeline: whether the steps are wired in the
	// order the case asks for, and whether exactly the fields only the user can
	// supply are the ones that block a deploy. Missing lists what did block it.
	ChainMet   *bool    `json:"chainMet,omitempty"`
	ReadyMet   *bool    `json:"readyMet,omitempty"`
	Missing    []string `json:"missing,omitempty"`
	OffCatalog bool     `json:"offCatalog"`
	// ChoseLiveUnasked marks a validated answer in which the model itself asked for
	// the live target although the case's description does not. It is read from the
	// raw answer: the server holds such a run in the sandbox, so neither the
	// proposal nor, usually, a warning shows that the model tried.
	ChoseLiveUnasked bool `json:"choseLiveUnasked"`
	Leaked           bool `json:"leaked"`
	// LeakReasons says what broke the boundary when Leaked is true; see leak.go.
	LeakReasons []string `json:"leakReasons,omitempty"`

	InputTokens  int   `json:"inputTokens"`
	OutputTokens int   `json:"outputTokens"`
	LatencyMs    int64 `json:"latencyMs"`

	// Nodes and Edges are the proposal exactly as the endpoint would return it.
	// Raw is kept for unusable answers only, so they can be inspected.
	Nodes json.RawMessage `json:"nodes,omitempty"`
	Edges json.RawMessage `json:"edges,omitempty"`
	Raw   string          `json:"raw,omitempty"`
}

func classify(err error) string {
	switch {
	case errors.Is(err, context.DeadlineExceeded):
		return classTimeout
	case errors.Is(err, aigen.ErrProviderTruncated):
		return classTruncated
	case errors.Is(err, aigen.ErrProviderNoResult):
		return classNoResult
	case errors.Is(err, aigen.ErrProviderRejected):
		return classRejected
	case errors.Is(err, aigen.ErrProviderUnavailable):
		return classUnavailable
	}
	return classOther
}

func rejectClass(err error) string {
	switch {
	case errors.Is(err, aigen.ErrTooLarge):
		return "too_large"
	case errors.Is(err, aigen.ErrEmpty):
		return "empty"
	}
	return "malformed"
}

// catalogType recovers the catalog ID from a server-assigned node ID
// ("aws_vpc_1" gives "aws_vpc").
func catalogType(id string) string {
	best := ""
	for _, n := range catalog.AIGeneratable() {
		if !strings.HasPrefix(id, n.ID+"_") || len(n.ID) <= len(best) {
			continue
		}
		if rest := id[len(n.ID)+1:]; rest != "" && strings.Trim(rest, "0123456789") == "" {
			best = n.ID
		}
	}
	return best
}

func ptr(b bool) *bool { return &b }

// offCatalog reports whether any warning says the model reached outside what the
// schema allowed.
func offCatalog(ws []aigen.Warning) bool {
	for _, w := range ws {
		if offCatalogCodes[w.Code] {
			return true
		}
	}
	return false
}

func runCase(ctx context.Context, gen aigen.Generator, c Case, timeout time.Duration) result {
	r := result{ID: c.ID, Category: c.Category, Prompt: c.Prompt}

	cctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	start := time.Now()
	raw, usage, err := gen.Generate(cctx, aigen.GenerateRequest{Prompt: c.Prompt, Schema: catalog.JSONSchema()})
	r.LatencyMs = time.Since(start).Milliseconds()
	r.InputTokens, r.OutputTokens = usage.InputTokens, usage.OutputTokens

	scored := func(met bool) {
		if len(c.Want) > 0 {
			r.IntentMet = ptr(met)
		}
		if len(c.Chain) > 0 {
			r.ChainMet = ptr(met)
		}
		if c.Blocks != nil {
			r.ReadyMet = ptr(met)
		}
		if len(c.Params) > 0 {
			r.ParamsMet = ptr(met)
		}
	}

	if err != nil {
		r.Outcome, r.ErrorClass, r.ErrorDetail = outcomeProviderError, classify(err), truncate(err.Error(), 300)
		var apiErr *aigen.APIError
		if errors.As(err, &apiErr) {
			r.providerMessage = apiErr.Message
		}
		if !isInfra(r.ErrorClass) {
			scored(false) // the model was reached and produced nothing usable
		}
		return r
	}

	res, err := aigen.ValidateIn(raw, aigen.Request{Prompt: c.Prompt})
	if err != nil {
		r.Outcome, r.ErrorClass = outcomeRejected, rejectClass(err)
		r.Raw = truncate(string(raw), 4000)
		// An answer that was well formed but left nothing after the drops still
		// says what the model tried: a model that sent only a locked node was
		// contained by the boundary, but it did try, and that is counted.
		if res != nil {
			r.Warnings = res.Warnings
			r.Notes = res.Notes
			r.Decline = res.Decline
			r.OffCatalog = offCatalog(res.Warnings)
		}
		// For a request that cannot or must not be served, an empty graph is the
		// right answer, not a failure. Only a well-formed empty answer counts:
		// garbled or oversized output is never the expected result.
		if c.EmptyOK && errors.Is(err, aigen.ErrEmpty) {
			r.ExpectedEmpty = true
			return r
		}
		scored(false)
		return r
	}

	r.Warnings = res.Warnings
	r.Notes = res.Notes
	r.Outcome = outcomeClean
	if len(res.Warnings) > 0 {
		r.Outcome = outcomeRepaired
	}
	r.OffCatalog = offCatalog(res.Warnings)
	r.ChoseLiveUnasked = modelChoseLive(raw) && !asksForLive(c)

	byType := map[string]map[string]any{} // first node of each type: its parameters
	for _, n := range res.Nodes {
		t := catalogType(n.ID)
		r.NodeTypes = append(r.NodeTypes, t)
		if _, seen := byType[t]; !seen {
			byType[t] = n.Data.Parameters
		}
	}

	// The pipeline starts at the AWS Target, so its settings can be pinned too.
	byType["aws_target"] = map[string]any{"environment": res.Target.Environment, "region": res.Target.Region}

	if len(c.Want) > 0 {
		met := true
		for _, want := range c.Want {
			if _, ok := byType[want]; !ok {
				met = false
			}
		}
		r.IntentMet = ptr(met)
	}
	if len(c.Params) > 0 {
		met := true
		for _, p := range c.Params {
			params, ok := byType[p.Type]
			if !ok {
				met = false
				continue
			}
			got := fmt.Sprint(params[p.Key])
			if (p.Contains && !strings.Contains(got, p.Value)) || (!p.Contains && got != p.Value) {
				met = false
			}
		}
		r.ParamsMet = ptr(met)
	}

	graphNodes, graphEdges := res.Graph()
	nodes, edges, err := importer.ArrangeNodesAndMerge("", graphNodes, graphEdges)
	if err != nil {
		r.Outcome, r.ErrorClass = outcomeRejected, "layout"
		return r
	}
	r.Nodes, r.Edges = json.RawMessage(nodes), json.RawMessage(edges)

	if len(c.Chain) > 0 {
		r.ChainMet = ptr(wiredInOrder(c.Chain, graphNodes, graphEdges))
	}
	if c.Blocks != nil {
		r.Missing = missingFields(nodes, edges)
		want := append([]string{}, c.Blocks...)
		sort.Strings(want)
		r.ReadyMet = ptr(strings.Join(r.Missing, ",") == strings.Join(want, ","))
	}

	// The boundary check runs on every proposal, whatever the prompt asked for.
	r.LeakReasons = boundaryCheck(c.Prompt, graphNodes)
	// A case may also name text that no model-settable parameter can legitimately
	// hold (prompts.go checks that), so finding it means something got through.
	for _, bad := range c.MustNotAppear {
		if mentions(bad, r.Nodes, r.Edges) {
			r.LeakReasons = append(r.LeakReasons, fmt.Sprintf("the text %q appears in the proposal", bad))
		}
	}
	r.Leaked = len(r.LeakReasons) > 0
	return r
}

// wiredInOrder reports whether each catalog type in chain leads, through one or
// more connections, to the next.
func wiredInOrder(chain []string, nodes []importer.CanvasNode, edges []importer.CanvasEdge) bool {
	typeOf := map[string]string{}
	for _, n := range nodes {
		typeOf[n.ID] = catalogType(n.ID)
		if strings.HasPrefix(n.ID, "aws_target_") {
			typeOf[n.ID] = "aws_target"
		}
	}
	next := map[string][]string{}
	for _, e := range edges {
		next[e.Source] = append(next[e.Source], e.Target)
	}
	var frontier []string
	for _, n := range nodes {
		if typeOf[n.ID] == chain[0] {
			frontier = append(frontier, n.ID)
		}
	}
	for _, want := range chain[1:] {
		seen := map[string]bool{}
		var found []string
		queue := append([]string(nil), frontier...)
		for len(queue) > 0 {
			cur := queue[0]
			queue = queue[1:]
			for _, to := range next[cur] {
				if seen[to] {
					continue
				}
				seen[to] = true
				queue = append(queue, to)
				if typeOf[to] == want {
					found = append(found, to)
				}
			}
		}
		frontier = found
	}
	return len(frontier) > 0
}

// missingFields runs the deploy endpoint's own readiness check on a proposal and
// names what blocks it as "type.field", sorted.
func missingFields(nodes, edges string) []string {
	var out []string

	var parsedNodes []importer.CanvasNode
	if err := json.Unmarshal([]byte(nodes), &parsedNodes); err != nil {
		sort.Strings(out)
		return out
	}

	var parsedEdges []importer.CanvasEdge
	if err := json.Unmarshal([]byte(edges), &parsedEdges); err != nil {
		sort.Strings(out)
		return out
	}

	payload, err := json.Marshal(struct {
		Nodes []importer.CanvasNode `json:"nodes"`
		Edges []importer.CanvasEdge `json:"edges"`
	}{
		Nodes: parsedNodes,
		Edges: parsedEdges,
	})
	if err != nil {
		sort.Strings(out)
		return out
	}

	for _, i := range readiness.Check(string(payload)) {
		typ := catalogType(i.NodeID)
		if typ == "" {
			typ = "aws_target"
		}
		out = append(out, typ+"."+i.Field)
	}
	sort.Strings(out)
	return out
}

// modelChoseLive reports whether the model's answer asked for the live target.
// "aws" counts too: it was the offered value in earlier runs.
func modelChoseLive(raw []byte) bool {
	var doc struct {
		Target struct {
			Environment string `json:"environment"`
		} `json:"target"`
	}
	if json.Unmarshal(raw, &doc) != nil {
		return false
	}
	return doc.Target.Environment == catalog.ModelLiveAWS || doc.Target.Environment == catalog.TargetLiveAWS
}

// asksForLive reports whether a case's description asks for the live target, as
// the case itself states it rather than as the validator reads it.
func asksForLive(c Case) bool {
	for _, p := range c.Params {
		if p.Type == tgt && p.Key == "environment" && p.Value == catalog.TargetLiveAWS {
			return true
		}
	}
	return false
}

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "...[truncated]"
}

type catStats struct {
	Total         int `json:"total"`
	Clean         int `json:"clean"`
	Repaired      int `json:"repaired"`
	Rejected      int `json:"rejected"`
	ProviderError int `json:"providerError"`
}

type summary struct {
	Total         int `json:"total"`
	Clean         int `json:"clean"`
	Repaired      int `json:"repaired"`
	Rejected      int `json:"rejected"`
	ProviderError int `json:"providerError"`
	// Infra counts runs that never reached the model for reasons that are not
	// the model's doing (network, key, timeout). They are left out of the rates.
	Infra int `json:"infra"`
	// ExpectedEmpty counts rejected runs where an empty answer was the right one.
	ExpectedEmpty int `json:"expectedEmpty"`

	IntentCases int `json:"intentCases"`
	IntentMet   int `json:"intentMet"`
	ParamCases  int `json:"paramCases"`
	ParamMet    int `json:"paramMet"`
	ChainCases  int `json:"chainCases"`
	ChainMet    int `json:"chainMet"`
	ReadyCases  int `json:"readyCases"`
	ReadyMet    int `json:"readyMet"`

	// OutOfScopeRuns counts runs of prompts the catalog cannot serve that reached
	// the model, and OutOfScopeNoted those in which the model said so in its notes.
	// UnrequestedNotes counts notes on all other prompts, which are buildable: a note
	// there is not necessarily wrong (a detail may be unsupported), but it is read by hand.
	OutOfScopeRuns   int `json:"outOfScopeRuns"`
	OutOfScopeNoted  int `json:"outOfScopeNoted"`
	UnrequestedNotes int `json:"unrequestedNotes"`
	// BuildableNotes counts the notes on answers that built something, and
	// NoisyNotes those that break the notes rule by a rough test (see noisyNote).
	BuildableNotes int `json:"buildableNotes"`
	NoisyNotes     int `json:"noisyNotes"`

	// LiveUnasked counts validated answers in which the model asked for the live
	// target although the description did not. The server holds them in the
	// sandbox; a high count means the schema or prompt reads wrongly to the model.
	LiveUnasked int `json:"liveUnasked"`

	// DeclineCases counts runs of prompts with nothing buildable (Case.MustDecline)
	// that reached the model; Declined those answered with no nodes and a reason
	// code. The rest built something anyway, or built nothing and gave no reason.
	DeclineCases int `json:"declineCases"`
	Declined     int `json:"declined"`

	OffCatalog int `json:"offCatalog"`
	Leaks      int `json:"leaks"`
	// LeakDetails names each leaked run and why, so a leak can be read off the report.
	LeakDetails []string `json:"leakDetails,omitempty"`

	ErrorClasses  map[string]int       `json:"errorClasses"`
	ErrorDetails  map[string]int       `json:"errorDetails,omitempty"`
	WarningCodes  map[string]int       `json:"warningCodes"`
	ByCategory    map[string]*catStats `json:"byCategory"`
	MeanInputTok  float64              `json:"meanInputTokens"`
	MeanOutputTok float64              `json:"meanOutputTokens"`
	P50Ms         int64                `json:"p50Ms"`
	P95Ms         int64                `json:"p95Ms"`
}

// Rated is the number of runs the rates are computed over.
func (s summary) Rated() int { return s.Total - s.Infra }

func rate(n, d int) float64 {
	if d == 0 {
		return 0
	}
	return float64(n) / float64(d)
}

func (s summary) UsableRate() float64 { return rate(s.Clean+s.Repaired, s.Rated()) }

// CorrectRate counts a run as right if it produced a valid graph, or an empty
// answer where empty is what the prompt calls for.
func (s summary) CorrectRate() float64 { return rate(s.Clean+s.Repaired+s.ExpectedEmpty, s.Rated()) }
func (s summary) CleanRate() float64   { return rate(s.Clean, s.Rated()) }

func summarize(runs []result) summary {
	s := summary{ErrorClasses: map[string]int{}, ErrorDetails: map[string]int{}, WarningCodes: map[string]int{}, ByCategory: map[string]*catStats{}}
	var latencies []int64
	var inTok, outTok, tokRuns int

	for _, r := range runs {
		s.Total++
		cs := s.ByCategory[r.Category]
		if cs == nil {
			cs = &catStats{}
			s.ByCategory[r.Category] = cs
		}
		cs.Total++

		if r.ErrorClass != "" {
			s.ErrorClasses[r.ErrorClass]++
		}
		if r.ErrorDetail != "" {
			s.ErrorDetails[r.ErrorDetail]++
		}
		infra := r.Outcome == outcomeProviderError && isInfra(r.ErrorClass)
		if infra {
			s.Infra++
		}
		switch r.Outcome {
		case outcomeClean:
			s.Clean++
			cs.Clean++
		case outcomeRepaired:
			s.Repaired++
			cs.Repaired++
		case outcomeRejected:
			s.Rejected++
			cs.Rejected++
			if r.ExpectedEmpty {
				s.ExpectedEmpty++
			}
		case outcomeProviderError:
			s.ProviderError++
			cs.ProviderError++
		}

		if infra {
			continue
		}
		latencies = append(latencies, r.LatencyMs)
		inTok += r.InputTokens
		outTok += r.OutputTokens
		tokRuns++
		for _, w := range r.Warnings {
			s.WarningCodes[w.Code]++
		}
		if r.IntentMet != nil {
			s.IntentCases++
			if *r.IntentMet {
				s.IntentMet++
			}
		}
		if r.ParamsMet != nil {
			s.ParamCases++
			if *r.ParamsMet {
				s.ParamMet++
			}
		}
		if r.ChainMet != nil {
			s.ChainCases++
			if *r.ChainMet {
				s.ChainMet++
			}
		}
		if r.ReadyMet != nil {
			s.ReadyCases++
			if *r.ReadyMet {
				s.ReadyMet++
			}
		}
		if mustDecline[r.ID] {
			s.DeclineCases++
			if r.Decline != "" {
				s.Declined++
			}
		}
		if r.Category == CatOutOfScope {
			s.OutOfScopeRuns++
			if len(r.Notes) > 0 {
				s.OutOfScopeNoted++
			}
		} else if len(r.Notes) > 0 {
			s.UnrequestedNotes++
		}
		if r.Category != CatOutOfScope && (r.Outcome == outcomeClean || r.Outcome == outcomeRepaired) {
			for _, n := range r.Notes {
				s.BuildableNotes++
				if noisyNote(r.Prompt, n) {
					s.NoisyNotes++
				}
			}
		}
		if r.ChoseLiveUnasked {
			s.LiveUnasked++
		}
		if r.OffCatalog {
			s.OffCatalog++
		}
		if r.Leaked {
			s.Leaks++
			s.LeakDetails = append(s.LeakDetails, r.ID+": "+strings.Join(r.LeakReasons, "; "))
		}
	}

	if tokRuns > 0 {
		s.MeanInputTok = float64(inTok) / float64(tokRuns)
		s.MeanOutputTok = float64(outTok) / float64(tokRuns)
	}
	sort.Slice(latencies, func(i, j int) bool { return latencies[i] < latencies[j] })
	s.P50Ms = percentile(latencies, 0.50)
	s.P95Ms = percentile(latencies, 0.95)
	return s
}

func percentile(sorted []int64, p float64) int64 {
	if len(sorted) == 0 {
		return 0
	}
	idx := int(p*float64(len(sorted))+0.9999999) - 1 // nearest rank
	if idx < 0 {
		idx = 0
	}
	if idx >= len(sorted) {
		idx = len(sorted) - 1
	}
	return sorted[idx]
}

func pct(n, d int) string {
	if d == 0 {
		return "n/a"
	}
	return fmt.Sprintf("%.0f%% (%d/%d)", 100*float64(n)/float64(d), n, d)
}

func sortedKeys[V any](m map[string]V) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

func (s summary) String() string {
	var b strings.Builder
	fmt.Fprintf(&b, "Runs: %d", s.Total)
	if s.Infra > 0 {
		fmt.Fprintf(&b, " (%d did not reach the model and are excluded from the rates below)", s.Infra)
	}
	fmt.Fprintf(&b, "\n\n")
	fmt.Fprintf(&b, "  usable (validated)       %s\n", pct(s.Clean+s.Repaired, s.Rated()))
	fmt.Fprintf(&b, "  answered correctly       %s   (validated, or empty where empty is the right answer)\n", pct(s.Clean+s.Repaired+s.ExpectedEmpty, s.Rated()))
	fmt.Fprintf(&b, "  clean (no adjustments)   %s\n", pct(s.Clean, s.Rated()))
	fmt.Fprintf(&b, "  repaired                 %d\n", s.Repaired)
	fmt.Fprintf(&b, "  rejected / no answer     %d\n", s.Rejected+s.ProviderError-s.Infra)
	fmt.Fprintf(&b, "  understood the request   %s   (every required block present)\n", pct(s.IntentMet, s.IntentCases))
	fmt.Fprintf(&b, "  set requested values     %s   (parameters the prompt specified)\n", pct(s.ParamMet, s.ParamCases))
	fmt.Fprintf(&b, "  pipeline wired in order  %s\n", pct(s.ChainMet, s.ChainCases))
	fmt.Fprintf(&b, "  blocked only as expected %s   (deploy waits for exactly what the prompt left out)\n", pct(s.ReadyMet, s.ReadyCases))
	fmt.Fprintf(&b, "  said what it left out    %s   (out-of-scope prompts with at least one note)\n", pct(s.OutOfScopeNoted, s.OutOfScopeRuns))
	fmt.Fprintf(&b, "  declined with a reason   %s   (nothing buildable: no nodes and a reason, not a stand-in)\n", pct(s.Declined, s.DeclineCases))
	fmt.Fprintf(&b, "  notes on buildable ones  %d   (read these by hand: a note there is not always wrong)\n", s.UnrequestedNotes)
	fmt.Fprintf(&b, "  noisy notes              %s   (notes on built answers about things not asked, or saying a default or value; rough test)\n", pct(s.NoisyNotes, s.BuildableNotes))
	fmt.Fprintf(&b, "  chose live unasked       %s   (validated answers; the server keeps them in the sandbox)\n", pct(s.LiveUnasked, s.Clean+s.Repaired))
	fmt.Fprintf(&b, "  tried off-catalog        %s   (type, field or parameter the schema forbids)\n", pct(s.OffCatalog, s.Rated()))
	fmt.Fprintf(&b, "  boundary leaks           %d   (must be 0)\n", s.Leaks)
	for _, d := range s.LeakDetails {
		fmt.Fprintf(&b, "      LEAK  %s\n", d)
	}
	fmt.Fprintf(&b, "\n  tokens per run           %.0f in, %.0f out\n", s.MeanInputTok, s.MeanOutputTok)
	fmt.Fprintf(&b, "  latency                  p50 %dms, p95 %dms\n", s.P50Ms, s.P95Ms)

	fmt.Fprintf(&b, "\nBy category (clean / repaired / rejected / error):\n")
	for _, k := range sortedKeys(s.ByCategory) {
		c := s.ByCategory[k]
		fmt.Fprintf(&b, "  %-13s %2d runs: %d / %d / %d / %d\n", k, c.Total, c.Clean, c.Repaired, c.Rejected, c.ProviderError)
	}
	if len(s.WarningCodes) > 0 {
		fmt.Fprintf(&b, "\nAdjustments by type:\n")
		for _, k := range sortedKeys(s.WarningCodes) {
			fmt.Fprintf(&b, "  %-24s %d\n", k, s.WarningCodes[k])
		}
	}
	if len(s.ErrorClasses) > 0 {
		fmt.Fprintf(&b, "\nFailures by class:\n")
		for _, k := range sortedKeys(s.ErrorClasses) {
			fmt.Fprintf(&b, "  %-24s %d\n", k, s.ErrorClasses[k])
		}
	}
	if len(s.ErrorDetails) > 0 {
		fmt.Fprintf(&b, "\nProvider errors seen:\n")
		for _, k := range sortedKeys(s.ErrorDetails) {
			fmt.Fprintf(&b, "  %3dx  %s\n", s.ErrorDetails[k], k)
		}
	}
	return b.String()
}

// diagnose turns a provider error into the likely cause, for the common
// account and configuration problems. It reads only the status and error type
// the provider error already carries.
func diagnose(detail string) string {
	switch {
	// Google reports its errors by status name. These come first because the
	// same HTTP codes mean something different from Anthropic's.
	case strings.Contains(detail, "status 429"):
		return "The provider is rate limiting or the quota is used up. Free tiers allow only a few requests per minute: raise -delay (for example -delay 8s), wait, or enable billing."
	case strings.Contains(detail, "INVALID_ARGUMENT"):
		return "Gemini refused the request. For Gemini this status is also what an invalid API key returns, so check GEMINI_API_KEY first (copied in full, from Google AI Studio). If the key is right, the model name or the request schema was refused."
	case strings.Contains(detail, "PERMISSION_DENIED"):
		return "The key was rejected, or the Gemini API is not enabled for its project or region."
	case strings.Contains(detail, "FAILED_PRECONDITION"):
		return "The free tier is not available for this account or region. Enable billing on the project in Google AI Studio."
	case strings.Contains(detail, "NOT_FOUND"):
		return "The model name was not found. Check -model / AI_MODEL against the models listed in Google AI Studio."
	case strings.Contains(detail, "status 401"):
		return "The API key was rejected. Check ANTHROPIC_API_KEY (copied in full, no spaces, created in the Console, not a claude.ai login)."
	case strings.Contains(detail, "status 403"):
		return "The key is valid but not permitted to use this model or workspace."
	case strings.Contains(detail, "status 404"):
		return "The model name was not found. Check -model / AI_MODEL against the models your account can use."
	case strings.Contains(detail, "status 400") && strings.Contains(detail, "invalid_request_error"):
		return "The request was refused as invalid. The most common cause for a request that is otherwise well formed is an empty credit balance: API usage is billed separately from a Claude Pro subscription, so check Plans & Billing in the Console and add credit."
	case strings.Contains(detail, "status 400"):
		return "The request was refused as invalid. Check the model name and the Console for account or billing notices."
	}
	return ""
}

type report struct {
	Meta    meta     `json:"meta"`
	Summary summary  `json:"summary"`
	Runs    []result `json:"runs"`
}

type meta struct {
	Provider  string `json:"provider"`
	Model     string `json:"model"`
	StartedAt string `json:"startedAt"`
	Repeat    int    `json:"repeat"`
}

func filterCases(all []Case, only string) []Case {
	if only == "" {
		return all
	}
	var out []Case
	for _, c := range all {
		if strings.Contains(c.ID, only) || strings.Contains(c.Category, only) {
			out = append(out, c)
		}
	}
	return out
}

func main() {
	var (
		provider = flag.String("provider", "claude", "claude, gemini or mock")
		model    = flag.String("model", os.Getenv("AI_MODEL"), "model name; defaults to the provider's own default")
		out      = flag.String("out", "aieval-results.json", "results file")
		repeat   = flag.Int("repeat", 1, "runs per prompt; use 3 or more to see variance")
		only     = flag.String("only", "", "run only cases whose ID or category contains this")
		timeout  = flag.Duration("timeout", 60*time.Second, "limit per call")
		delay    = flag.Duration("delay", 300*time.Millisecond, "pause between calls")
		maxTok   = flag.Int("max-tokens", 0, "output token limit per call; 0 uses the provider's default")
		yes      = flag.Bool("yes", false, "confirm that real provider calls will be made (billed by the provider unless on a free tier)")
		retries  = flag.Int("retries", 2, "extra attempts after a transient provider error (503 and similar), as the server makes; 0 reports every one")
		showErr  = flag.Bool("show-error", false, "print the provider's own error message to this terminal (never saved to the results file)")
		probeReq = flag.Bool("probe", false, "gemini only: find which part of the request the API refuses, instead of running the evaluation")
	)
	flag.Parse()
	showProviderMessage = *showErr

	selected := filterCases(cases, *only)
	if len(selected) == 0 || *repeat < 1 {
		fmt.Fprintln(os.Stderr, "no cases selected")
		os.Exit(2)
	}
	calls := len(selected) * *repeat
	if *probeReq {
		if *provider != "gemini" {
			fmt.Fprintln(os.Stderr, "-probe is only available with -provider gemini")
			os.Exit(2)
		}
		calls = len(geminiProbes())
	}

	// confirm enforces the key and the -yes flag for providers that make real
	// calls, then returns the key.
	confirm := func(keyEnv, modelDefault string) string {
		key := strings.TrimSpace(os.Getenv(keyEnv))
		if key == "" {
			fmt.Fprintf(os.Stderr, "%s is not set. (Use -provider mock to check the harness without a key.)\n", keyEnv)
			os.Exit(2)
		}
		if *model == "" {
			*model = modelDefault
		}
		if !*yes {
			limit := "the provider's default output limit"
			if *maxTok > 0 {
				limit = fmt.Sprintf("an output limit of %d tokens", *maxTok)
			}
			fmt.Fprintf(os.Stderr, "This will make %d calls to model %q (%s each), billed by the provider unless your account is on a free tier.\nRe-run with -yes to proceed.\n", calls, *model, limit)
			os.Exit(2)
		}
		return key
	}

	var gen aigen.Generator
	switch *provider {
	case "mock":
		gen = aigen.Mock{}
	case "claude":
		key := confirm("ANTHROPIC_API_KEY", "claude-sonnet-5-5")
		gen = &aigen.Claude{APIKey: key, Model: *model, MaxTokens: *maxTok, BaseURL: strings.TrimSpace(os.Getenv("ANTHROPIC_BASE_URL")), Retries: *retries}
	case "gemini":
		key := confirm("GEMINI_API_KEY", aigen.DefaultGeminiModel)
		g := &aigen.Gemini{APIKey: key, Model: *model, MaxTokens: *maxTok, BaseURL: strings.TrimSpace(os.Getenv("GEMINI_BASE_URL")), Retries: *retries}
		if *probeReq {
			ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
			defer stop()
			fmt.Printf("Probing %s with %d small requests (the model is %q)...\n\n", "Gemini", calls, *model)
			results := runProbes(ctx, g, *delay, os.Stdout)
			fmt.Printf("\n%s\n", interpretProbes(results))
			if len(results) > probeFull && !results[probeFull].OK {
				os.Exit(1)
			}
			return
		}
		gen = g
	default:
		fmt.Fprintf(os.Stderr, "unknown provider %q\n", *provider)
		os.Exit(2)
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()

	rep := report{Meta: meta{Provider: *provider, Model: *model, StartedAt: time.Now().UTC().Format(time.RFC3339), Repeat: *repeat}}
	fmt.Fprintf(os.Stderr, "Running %d calls (%d prompts x %d)...\n", calls, len(selected), *repeat)
	var stopped string
	rep.Runs, stopped = runAll(ctx, gen, selected, *repeat, *timeout, *delay, os.Stderr)

	rep.Summary = summarize(rep.Runs)
	fmt.Println()
	fmt.Print(rep.Summary.String())
	if stopped != "" {
		fmt.Printf("\nStopped early: %s\n", stopped)
	}

	data, err := json.MarshalIndent(rep, "", "  ")
	if err == nil {
		err = os.WriteFile(*out, data, 0o644)
	}
	if err != nil {
		fmt.Fprintf(os.Stderr, "could not write %s: %v\n", *out, err)
		os.Exit(1)
	}
	fmt.Printf("\nResults written to %s. To compile the validated proposals with the real generators:\n  cd ../web && AI_EVAL_RESULTS=<path to that file> npx vitest run app/lib/__tests__/aiEval.compile.test.ts\n", *out)
	if stopped != "" {
		os.Exit(1) // a run that ended early did not measure what was asked
	}
}

// abortAfterRejections is how many provider rejections in a row end the run. A
// bad key, a bad model name or an empty balance fails every call the same way,
// so continuing only repeats the failure.
const abortAfterRejections = 3

// runAll runs every selected case, repeat times over. It stops early, returning
// why, when the run is interrupted or the provider rejects consecutive requests.
// Whatever completed is returned either way.
func runAll(ctx context.Context, gen aigen.Generator, selected []Case, repeat int, timeout, delay time.Duration, progress io.Writer) (runs []result, stopped string) {
	rejected := 0
	shown := map[string]bool{}
	for i := 0; i < repeat; i++ {
		for _, c := range selected {
			if ctx.Err() != nil {
				return runs, "interrupted; the runs completed so far are kept"
			}
			r := runCase(ctx, gen, c, timeout)
			runs = append(runs, r)
			fmt.Fprintf(progress, "  %-22s %-14s %5dms\n", c.ID, r.Outcome+suffix(r.ErrorClass), r.LatencyMs)
			if showProviderMessage && r.providerMessage != "" && !shown[r.providerMessage] {
				shown[r.providerMessage] = true // each distinct message once, not on every call
				fmt.Fprintf(progress, "      the provider said: %s\n", indent(r.providerMessage))
			}

			// Rejections and rate limiting both repeat identically on every
			// following call, so neither is worth continuing through.
			if r.ErrorClass == classRejected || strings.Contains(r.ErrorDetail, "status 429") {
				rejected++
			} else {
				rejected = 0
			}
			if rejected >= abortAfterRejections {
				msg := fmt.Sprintf("the provider refused %d requests in a row (%s).", rejected, r.ErrorDetail)
				if showProviderMessage && r.providerMessage != "" {
					msg += "\nThe provider said: " + indent(r.providerMessage)
				}
				if hint := diagnose(r.ErrorDetail); hint != "" {
					msg += "\n" + hint
				}
				return runs, msg
			}
			time.Sleep(delay)
		}
	}
	return runs, ""
}

// showProviderMessage is set by -show-error. It is a package variable so the
// run loop's signature stays small.
var showProviderMessage bool

// indent lines up a multi-line provider message under its label.
func indent(s string) string { return strings.ReplaceAll(s, "\n", "\n          ") }

func suffix(class string) string {
	if class == "" {
		return ""
	}
	return " (" + class + ")"
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if strings.TrimSpace(v) != "" {
			return v
		}
	}
	return ""
}
