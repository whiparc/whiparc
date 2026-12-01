package aigen

import (
	"encoding/json"
	"regexp"
	"strings"

	"api/catalog"
	"api/importer"
)

// The AWS Target is where a pipeline starts, and it decides whether a deploy
// goes to the LocalStack sandbox or to a real, billed cloud account. A model
// never writes that node. It may only say which environment and region the
// description asks for, in the answer's "target" block; the server builds the
// node, and never gives it a credential or an SSH key.

// Target is the AWS Target a pipeline runs against.
type Target struct {
	Environment string
	Region      string
	// Existing is true when the canvas already has an AWS Target. The proposal
	// then adds none and changes nothing about it.
	Existing bool
}

// CanvasInfo is what the validator needs to know about the canvas a proposal
// will join. None of it is ever sent to a model.
type CanvasInfo struct {
	// UsedLabels holds the Terraform resource labels already taken (UsedLabels).
	UsedLabels map[string]bool
	// AWSTarget is the canvas's AWS Target, or nil.
	AWSTarget *Target
	// HasGCPTarget notes that the canvas deploys to Google Cloud.
	HasGCPTarget bool
}

// ReadCanvas collects CanvasInfo from a canvas's saved nodes JSON. Unreadable
// input yields an empty CanvasInfo, as for a new canvas.
func ReadCanvas(nodesJSON string) CanvasInfo {
	info := CanvasInfo{UsedLabels: UsedLabels(nodesJSON)}
	var nodes []struct {
		ID   string         `json:"id"`
		Data map[string]any `json:"data"`
	}
	if json.Unmarshal([]byte(nodesJSON), &nodes) != nil {
		return info
	}
	for _, n := range nodes {
		switch {
		case strings.HasPrefix(n.ID, "gcp_target"):
			info.HasGCPTarget = true
		// The generators use the first AWS Target on the canvas.
		case strings.HasPrefix(n.ID, "aws_target") && info.AWSTarget == nil:
			t := &Target{Environment: catalog.TargetLocalStack, Region: catalog.DefaultRegion, Existing: true}
			// An untouched Target saves neither field; the UI shows these defaults.
			if env, _ := n.Data["environment"].(string); env != "" {
				t.Environment = env
			}
			if region, _ := n.Data["region"].(string); region != "" {
				t.Region = region
			}
			info.AWSTarget = t
		}
	}
	return info
}

// liveAWSPattern matches wording that clearly asks for a real AWS account. It is
// deliberately narrow. "A web server on AWS" or "a production-ready API" are
// ordinary descriptions of what to build, and a sandbox run is the safe reading
// of them. A missed phrase costs the user one dropdown change; a false match
// would aim a generated pipeline at a billed account.
var liveAWSPattern = regexp.MustCompile(`\b(?:live|real|actual)(?:[ -]+(?:on|in|to))?(?:[ -]+(?:my|our|an|a|the))?[ -]+(?:aws|amazon web services)\b` +
	`|\b(?:my|our)(?: own)?(?: (?:live|real|actual|production|prod))? aws account\b` +
	`|\b(?:aws|amazon web services)(?: account)?,? (?:live|for real)\b`)

// negationPattern marks a clause that rules something out.
var negationPattern = regexp.MustCompile(`\b(?:not|no|never|without|avoid|don't|dont|do not|doesn't|isn't|instead of|rather than|before)\b`)

var clauseSplit = regexp.MustCompile(`[.;!?\n]+(?:\s+|$)|,\s*(?:but|and then)\b|\bbut\b`)

// AsksForLiveAWS reports whether the description clearly asks to deploy to a
// real AWS account. Any mention of LocalStack or a sandbox, or a negation in the
// same clause as the live wording, keeps the answer false.
func AsksForLiveAWS(prompt string) bool {
	text := strings.ToLower(strings.ReplaceAll(prompt, "’", "'"))
	if strings.Contains(text, "localstack") || strings.Contains(text, "sandbox") {
		return false
	}
	asked := false
	for _, clause := range clauseSplit.Split(text, -1) {
		if !liveAWSPattern.MatchString(clause) {
			continue
		}
		if negationPattern.MatchString(clause) {
			return false
		}
		asked = true
	}
	return asked
}

var awsNamePattern = regexp.MustCompile(`\b(?:aws|amazon web services)\b`)

// mentionsAWS reports whether the description names AWS at all.
func mentionsAWS(prompt string) bool {
	return awsNamePattern.MatchString(strings.ToLower(prompt))
}

// target reads the model's optional "target" block and settles the environment
// and region the proposal will run against. It is read loosely: a malformed
// block costs only the model's choice, never an otherwise usable graph.
func (v *validation) target(raw json.RawMessage) {
	var in struct {
		Environment string `json:"environment"`
		Region      string `json:"region"`
	}
	if len(raw) > 0 && string(raw) != "null" {
		var obj map[string]json.RawMessage
		if json.Unmarshal(raw, &obj) != nil {
			v.warn(WarnTarget, "", "the target settings were not readable; the defaults were used")
		} else {
			for k := range obj {
				if k != "environment" && k != "region" {
					v.warn(WarnForbiddenField, "", "target field %s is never accepted from a model", clip(k))
				}
			}
			_ = json.Unmarshal(obj["environment"], &in.Environment)
			_ = json.Unmarshal(obj["region"], &in.Region)
		}
	}

	if existing := v.canvas.AWSTarget; existing != nil {
		t := *existing
		v.res.Target = &t
		v.warn(WarnTarget, "", "your canvas already has an AWS Target (%s, %s); the proposal uses it and does not change it", environmentName(t.Environment), clip(t.Region))
		return
	}

	t := &Target{Environment: catalog.TargetLocalStack, Region: catalog.DefaultRegion}
	if in.Region != "" {
		if isRegion(in.Region) {
			t.Region = in.Region
		} else {
			v.warn(WarnTarget, "", "the region %s is not one AI mode can set; %s was used", clip(in.Region), t.Region)
		}
	}

	live := AsksForLiveAWS(v.prompt)
	choseLive := in.Environment == catalog.ModelLiveAWS
	switch {
	case choseLive && live:
		t.Environment = catalog.TargetLiveAWS
	case choseLive && mentionsAWS(v.prompt):
		// Said only when the user named AWS and so might expect a real account.
		// Otherwise the model's choice is dropped quietly: a real run showed it
		// choosing live for descriptions that never mentioned AWS, and a warning
		// about it only confuses. The review always shows where it deploys.
		v.warn(WarnTarget, "", "the target is the LocalStack sandbox: your description does not clearly ask for live AWS. Change the AWS Target's environment if you meant a real account")
	case live:
		v.warn(WarnTarget, "", "your description mentions live AWS, but the target is the LocalStack sandbox. Check the AWS Target's environment before you deploy")
	}
	if v.canvas.HasGCPTarget {
		v.warn(WarnTarget, "", "your canvas also has a GCP Target; check which cloud each block is meant for")
	}
	v.res.Target = t
}

func environmentName(env string) string {
	if env == catalog.TargetLiveAWS {
		return "live AWS"
	}
	return "LocalStack sandbox"
}

func isRegion(s string) bool {
	for _, r := range catalog.Regions {
		if r == s {
			return true
		}
	}
	return false
}

// alignZones keeps every proposed subnet in the target's region. A subnet's
// default zone is in us-east-1, so a pipeline for another region would otherwise
// produce Terraform that AWS rejects.
func (v *validation) alignZones() {
	region := v.res.Target.Region
	if !isRegionShaped(region) {
		return // a hand-typed region the user must fix; do not build on it
	}
	for _, p := range v.kept {
		zone, ok := p.params["availabilityZone"].(string)
		if !ok || (len(zone) == len(region)+1 && strings.HasPrefix(zone, region)) {
			continue
		}
		aligned := region + "a"
		if p.setByModel["availabilityZone"] {
			v.warn(WarnAdjusted, p.ref, "node %s: availability zone %s is outside %s and was changed to %s", clip(p.ref), zone, region, aligned)
		}
		p.params["availabilityZone"] = aligned
	}
}

var regionShape = regexp.MustCompile(`^[a-z]{2}(?:-[a-z]+)+-[0-9]$`)

func isRegionShaped(s string) bool { return regionShape.MatchString(s) }

// Graph is the whole pipeline the proposal adds to the canvas: the validated
// nodes and edges, preceded by the AWS Target and wired from it unless the
// canvas already has one. The Target is the pipeline's start, so it connects to
// every node that nothing else leads into.
func (r *Result) Graph() ([]importer.CanvasNode, []importer.CanvasEdge) {
	nodes := append([]importer.CanvasNode(nil), r.Nodes...)
	edges := append([]importer.CanvasEdge(nil), r.Edges...)
	if r.Target == nil || r.Target.Existing || len(nodes) == 0 {
		return nodes, edges
	}

	cat, _ := catalog.Get("aws_target")
	start := importer.CanvasNode{
		ID:   targetNodeID,
		Type: "customNode",
		Data: importer.NodeData{
			Label:         cat.Title,
			Tech:          string(cat.Tech),
			Icon:          cat.Icon,
			CategoryLabel: cat.Category,
			Description:   cat.Description,
			Status:        "Validated",
			StatusText:    "AI generated",
			Environment:   r.Target.Environment,
			Region:        r.Target.Region,
		},
	}

	reached := map[string]bool{}
	for _, e := range edges {
		reached[e.Target] = true
	}
	var wired []importer.CanvasEdge
	for _, n := range nodes {
		if !reached[n.ID] {
			wired = append(wired, newEdge(start.ID, n.ID))
		}
	}
	return append([]importer.CanvasNode{start}, nodes...), append(wired, edges...)
}

// targetNodeID follows the same shape as every other server-assigned ID.
const targetNodeID = "aws_target_1"

func newEdge(source, target string) importer.CanvasEdge {
	return importer.CanvasEdge{
		ID:        "e_" + source + "_" + target,
		Source:    source,
		Target:    target,
		MarkerEnd: map[string]interface{}{"type": "arrow"},
	}
}
