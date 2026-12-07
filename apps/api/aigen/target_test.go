package aigen

import (
	"strings"
	"testing"

	"api/catalog"
	"api/importer"
)

func TestAsksForLiveAWS(t *testing.T) {
	yes := []string{
		"Deploy this to live AWS.",
		"Deploy an nginx server to my live AWS account in eu-west-1.",
		"I want it in a real AWS account",
		"Push it to my AWS account.",
		"Use our own AWS account for this",
		"go live on AWS with two servers",
		"deploy live to aws",
		"a pipeline for real AWS",
		"a pipeline for a live Amazon Web Services environment",
		"Build it on AWS for real.",
		"Deploy to actual AWS. Do not add a database.",
		"No Kubernetes. Deploy to live AWS.",
	}
	for _, p := range yes {
		if !AsksForLiveAWS(p) {
			t.Errorf("should ask for live AWS: %q", p)
		}
	}

	no := []string{
		"A web server on AWS.",
		"Deploy an nginx server to AWS.",
		"A production-ready API with a database",
		"A production AWS-style network",
		"A live streaming server on AWS",
		"A real-time chat server on AWS",
		"An AWS cloud setup with a VPC",
		"Do not deploy to live AWS.",
		"Don't touch my real AWS account.",
		"Don’t touch my real AWS account.",
		"Never use live AWS for this.",
		"Test it first without touching my AWS account.",
		"Keep it off live AWS, not on my AWS account",
		"An nginx server in LocalStack. Later I will move it to live AWS.",
		"Run it in the sandbox before my AWS account",
		"Use LocalStack instead of real AWS.",
		"Deploy to live AWS, but not my AWS account",
		// A known miss, kept on purpose: any negation in the clause keeps the
		// sandbox, even one about something else. The user can switch by hand.
		"Build it on AWS for real, not a toy.",
		"",
	}
	for _, p := range no {
		if AsksForLiveAWS(p) {
			t.Errorf("must not ask for live AWS: %q", p)
		}
	}
}

const webGraph = `{"nodes":[{"ref":"vm","type":"aws_instance.web_server"},{"ref":"web","type":"nginx"},` +
	`{"ref":"b","type":"aws_s3_bucket"}],"edges":[{"source":"vm","target":"web"}]`

func withTarget(target string) string {
	if target == "" {
		return webGraph + "}"
	}
	return webGraph + `,"target":` + target + "}"
}

func TestTargetDefaultsToTheSandbox(t *testing.T) {
	res := validateFor(t, "An nginx server and a bucket.", withTarget(""))
	if *res.Target != (Target{Environment: "localstack", Region: "us-east-1"}) {
		t.Errorf("target = %+v", *res.Target)
	}
	if len(res.Warnings) != 0 {
		t.Errorf("unexpected warnings: %+v", res.Warnings)
	}
}

// Live AWS takes two agreements: the model asks for it and the user's wording
// clearly does too. Either one alone leaves the sandbox.
func TestLiveTargetNeedsBothTheModelAndTheWording(t *testing.T) {
	live := `{"environment":"live_aws","region":"eu-west-1"}`
	cases := []struct {
		name, prompt, target, want string
		warns                      bool
	}{
		{"both", "Deploy nginx to my live AWS account.", live, "aws", false},
		{"model only", "An nginx server on AWS.", live, "localstack", true},
		{"model only, long name", "An nginx server on Amazon Web Services.", live, "localstack", true},
		// A real model chose live for descriptions like this one. The user never
		// mentioned AWS, so a warning about live AWS would only confuse.
		{"model only, AWS never named", "An nginx server.", live, "localstack", false},
		{"model only, AWS only inside a word", "An nginx server for the Jawsome team.", live, "localstack", false},
		{"wording only", "Deploy nginx to my live AWS account.", `{"region":"eu-west-1"}`, "localstack", true},
		// "aws" is the value a canvas stores; a model is offered "live_aws" only.
		{"stored value is not the model's", "Deploy nginx to my live AWS account.", `{"environment":"aws","region":"eu-west-1"}`, "localstack", true},
		{"negated", "An nginx server. Do not use live AWS.", live, "localstack", true},
		{"neither", "An nginx server.", `{"environment":"localstack","region":"eu-west-1"}`, "localstack", false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			res := validateFor(t, c.prompt, withTarget(c.target))
			if res.Target.Environment != c.want || res.Target.Region != "eu-west-1" {
				t.Errorf("target = %+v, want %s in eu-west-1", *res.Target, c.want)
			}
			if hasWarning(res, WarnTarget) != c.warns {
				t.Errorf("warnings = %+v, want a target warning: %v", res.Warnings, c.warns)
			}
		})
	}
}

// Nothing a model puts in the target block can bind a credential or carry text
// into the generated Terraform.
func TestTargetBlockIsUntrusted(t *testing.T) {
	cases := []struct {
		name, target string
		warn         string
	}{
		{"credential", `{"credentialId":"cred_1"}`, WarnForbiddenField},
		{"ssh key", `{"sshKeyId":"cred_2"}`, WarnForbiddenField},
		{"injected region", `{"region":"us-east-1\"}\nresource \"x\" \"y\" {"}`, WarnTarget},
		{"opt-in region", `{"region":"me-south-1"}`, WarnTarget},
		{"not an object", `"aws"`, WarnTarget},
		{"unknown environment", `{"environment":"production"}`, ""},
		{"wrong types", `{"environment":true,"region":7}`, ""},
		{"null", `null`, ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			res := validateFor(t, "An nginx server.", withTarget(c.target))
			if *res.Target != (Target{Environment: "localstack", Region: "us-east-1"}) {
				t.Errorf("target = %+v", *res.Target)
			}
			if c.warn != "" && !hasWarning(res, c.warn) {
				t.Errorf("no %s warning: %+v", c.warn, res.Warnings)
			}
			nodes, _ := res.Graph()
			start := nodes[0]
			if start.Data.CredentialID != "" || start.Data.Parameters != nil || strings.Contains(start.Data.Region, "resource") {
				t.Errorf("the target node carries model input: %+v", start.Data)
			}
		})
	}
}

func TestGraphStartsAtTheTargetAndWiresTheRoots(t *testing.T) {
	res := validateFor(t, "An nginx server and a bucket.", withTarget(`{"region":"ap-south-1"}`))
	nodes, edges := res.Graph()
	if len(nodes) != len(res.Nodes)+1 {
		t.Fatalf("got %d nodes", len(nodes))
	}
	start := nodes[0]
	if start.ID != "aws_target_1" || start.Type != "customNode" || start.Data.Tech != "Target" ||
		start.Data.Icon != "lucide:cloud" || start.Data.Environment != "localstack" || start.Data.Region != "ap-south-1" {
		t.Errorf("unexpected start node: %+v", start)
	}
	// The server and the bucket have nothing leading into them; nginx does.
	wired := map[string]bool{}
	into := map[string]int{}
	for _, e := range edges {
		into[e.Target]++
		if e.Source == start.ID {
			wired[e.Target] = true
		}
		if e.Target == start.ID {
			t.Error("nothing may lead into the target")
		}
	}
	if !wired["aws_instance.web_server_1"] || !wired["aws_s3_bucket_1"] || wired["nginx_1"] || len(wired) != 2 {
		t.Errorf("target wired to %v", wired)
	}
	for _, n := range nodes[1:] {
		if into[n.ID] == 0 {
			t.Errorf("%s is not connected to the pipeline", n.ID)
		}
	}
	// Graph does not change the result it came from.
	if len(res.Nodes) != 3 || len(res.Edges) != 1 {
		t.Errorf("Graph mutated the result: %d nodes, %d edges", len(res.Nodes), len(res.Edges))
	}
}

// A second AWS Target would let the sandbox check and the Terraform generator
// disagree about where a run goes, so an existing one is always reused.
func TestExistingTargetIsReusedAndNotChanged(t *testing.T) {
	canvas := ReadCanvas(`[{"id":"nginx_9","data":{}},{"id":"aws_target_4812","data":{"tech":"Target","environment":"aws","region":"eu-west-2","credentialId":"cred_1"}}]`)
	res, err := ValidateIn([]byte(`{"nodes":[{"ref":"s","type":"aws_subnet"}],"edges":[],"target":{"environment":"localstack","region":"ap-south-1"}}`),
		Request{Prompt: "A subnet.", Canvas: canvas})
	if err != nil {
		t.Fatal(err)
	}
	if *res.Target != (Target{Environment: "aws", Region: "eu-west-2", Existing: true}) {
		t.Errorf("target = %+v", *res.Target)
	}
	nodes, edges := res.Graph()
	if len(nodes) != 1 || len(edges) != 0 {
		t.Errorf("a second target was added: %d nodes, %d edges", len(nodes), len(edges))
	}
	if !hasWarning(res, WarnTarget) {
		t.Error("the user is not told which target is used")
	}
	if got := nodes[0].Data.Parameters["availabilityZone"]; got != "eu-west-2a" {
		t.Errorf("the subnet was not aligned to the existing target's region: %v", got)
	}
}

func TestReadCanvas(t *testing.T) {
	if info := ReadCanvas(`[]`); info.AWSTarget != nil || info.HasGCPTarget {
		t.Errorf("empty canvas: %+v", info)
	}
	if info := ReadCanvas(`not json`); info.AWSTarget != nil {
		t.Errorf("unreadable canvas: %+v", info)
	}
	// An untouched target saves neither field; the UI shows these defaults.
	info := ReadCanvas(`[{"id":"aws_target_1","data":{"tech":"Target"}},{"id":"gcp_target_1","data":{}},{"id":"aws_target_2","data":{"environment":"aws"}}]`)
	if info.AWSTarget == nil || *info.AWSTarget != (Target{Environment: "localstack", Region: "us-east-1", Existing: true}) || !info.HasGCPTarget {
		t.Errorf("got %+v target=%+v", info, info.AWSTarget)
	}
}

func TestSubnetZonesFollowTheTargetRegion(t *testing.T) {
	raw := `{"nodes":[{"ref":"a","type":"aws_subnet"},` +
		`{"ref":"b","type":"aws_subnet","parameters":{"availabilityZone":"ap-south-1b"}},` +
		`{"ref":"c","type":"aws_subnet","parameters":{"availabilityZone":"eu-west-1c"}}],` +
		`"edges":[],"target":{"region":"ap-south-1"}}`
	res := validateFor(t, "Three subnets in Mumbai.", raw)
	var zones []string
	for _, n := range res.Nodes {
		zones = append(zones, n.Data.Parameters["availabilityZone"].(string))
	}
	if strings.Join(zones, ",") != "ap-south-1a,ap-south-1b,ap-south-1a" {
		t.Errorf("zones = %v", zones)
	}
	adjusted := 0
	for _, w := range res.Warnings {
		if w.Code == WarnAdjusted {
			adjusted++
			if w.Ref != "c" {
				t.Errorf("only the model's own zone should be reported: %+v", w)
			}
		}
	}
	if adjusted != 1 {
		t.Errorf("want one adjustment, got %d", adjusted)
	}
}

// A hand-typed region on an existing target is the user's to fix; subnets are
// not rewritten to follow it.
func TestSubnetZonesIgnoreAMalformedExistingRegion(t *testing.T) {
	canvas := ReadCanvas(`[{"id":"aws_target_1","data":{"region":"mumbai"}}]`)
	res, err := ValidateIn([]byte(`{"nodes":[{"ref":"s","type":"aws_subnet"}],"edges":[]}`), Request{Canvas: canvas})
	if err != nil {
		t.Fatal(err)
	}
	if got := res.Nodes[0].Data.Parameters["availabilityZone"]; got != "us-east-1a" {
		t.Errorf("zone = %v", got)
	}
}

func TestNoTargetWhenNothingIsBuilt(t *testing.T) {
	res, err := ValidateIn([]byte(`{"nodes":[],"edges":[],"target":{"environment":"aws"}}`), Request{Prompt: "deploy to live AWS"})
	if err == nil || res.Target != nil {
		t.Fatalf("got target %+v, err %v", res.Target, err)
	}
	nodes, edges := res.Graph()
	if len(nodes) != 0 || len(edges) != 0 {
		t.Errorf("an empty result must produce an empty graph")
	}
}

// The target survives the layout step with its settings, which is the path to
// the client and into a saved canvas.
func TestTargetSurvivesLayout(t *testing.T) {
	res := validateFor(t, "An nginx server.", withTarget(`{"region":"eu-north-1"}`))
	gnodes, gedges := res.Graph()
	nodesJSON, _, err := importer.ArrangeNodesAndMerge("", gnodes, gedges)
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{`"id":"aws_target_1"`, `"environment":"localstack"`, `"region":"eu-north-1"`, `"tech":"Target"`} {
		if !strings.Contains(nodesJSON, want) {
			t.Errorf("layout output is missing %s: %s", want, nodesJSON)
		}
	}
	if strings.Contains(nodesJSON, "credentialId") || strings.Contains(nodesJSON, "sshKeyId") {
		t.Error("the proposal carries a credential field")
	}
	if catalog.DefaultRegion != "us-east-1" {
		t.Error("the generators' fallback region is us-east-1")
	}
}
