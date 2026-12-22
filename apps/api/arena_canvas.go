package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"reflect"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode"
)

// The canvas an Arena player edits, and the only compiler that turns it into
// Terraform.
//
// The workspace compilers are not used here. A workspace canvas may carry custom
// HCL and free-text parameters, which is fine for a project you own and is code
// execution on the runner for a stranger's attempt. An Arena canvas is read into
// a fixed set of node types and parameters, each checked against a pattern, and
// the HCL is written from that alone. The same model is what the check engine
// grades, so what is graded is what would be applied.

const (
	arenaMaxNodes      = 30
	arenaMaxEdges      = 60
	arenaMaxCanvasBody = 64 << 10
	arenaMaxIngress    = 10
)

// Catalog IDs a canvas node may be. A node's id is one of these, optionally
// followed by - or _ and a suffix.
const (
	arenaNodeVPC      = "aws_vpc"
	arenaNodeSubnet   = "aws_subnet"
	arenaNodeSG       = "aws_security_group"
	arenaNodeInstance = "aws_instance.web_server"
	arenaNodeBucket   = "aws_s3_bucket"
)

// arenaResourceTypes maps a catalog ID to its Terraform resource type.
var arenaResourceTypes = map[string]string{
	arenaNodeVPC:      "aws_vpc",
	arenaNodeSubnet:   "aws_subnet",
	arenaNodeSG:       "aws_security_group",
	arenaNodeInstance: "aws_instance",
	arenaNodeBucket:   "aws_s3_bucket",
}

// arenaEdges lists the node types an edge may join, from source to target.
var arenaEdges = map[[2]string]bool{
	{arenaNodeVPC, arenaNodeSubnet}:      true,
	{arenaNodeVPC, arenaNodeSG}:          true,
	{arenaNodeSubnet, arenaNodeInstance}: true,
	{arenaNodeSG, arenaNodeInstance}:     true,
}

var (
	arenaNodeIDPattern = regexp.MustCompile(`^[A-Za-z0-9_.-]{1,80}$`)
	arenaIdentPattern  = regexp.MustCompile(`^[a-zA-Z][a-zA-Z0-9_-]{0,39}$`)
	arenaCIDRPattern   = regexp.MustCompile(`^((25[0-5]|2[0-4][0-9]|1?[0-9]?[0-9])\.){3}(25[0-5]|2[0-4][0-9]|1?[0-9]?[0-9])/(3[0-2]|[12]?[0-9])$`)
	arenaDescPattern   = regexp.MustCompile(`^[a-zA-Z0-9 .,_/&-]{0,100}$`)
	arenaBucketPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9.-]{1,44}[a-z0-9]$`)
	arenaZonePattern   = regexp.MustCompile(`^us-east-1[a-f]$`)
	arenaAMIPattern    = regexp.MustCompile(`^ami-[0-9a-f]{8,17}$`)
)

type arenaParamKind int

const (
	arenaText arenaParamKind = iota
	arenaBool
	arenaInt
	arenaIngressList
)

type arenaParam struct {
	key      string
	kind     arenaParamKind
	def      any
	pattern  *regexp.Regexp
	options  []string
	min, max int
}

// arenaParams is every parameter an Arena node has. The first parameter of each
// type is its name, which is the resource's Terraform label.
var arenaParams = map[string][]arenaParam{
	arenaNodeVPC: {
		{key: "vpcName", def: "app_vpc", pattern: arenaIdentPattern},
		{key: "cidrBlock", def: "10.0.0.0/16", pattern: arenaCIDRPattern},
		{key: "enableDnsHostnames", kind: arenaBool, def: true},
	},
	arenaNodeSubnet: {
		{key: "subnetName", def: "app_subnet", pattern: arenaIdentPattern},
		{key: "cidrBlock", def: "10.0.1.0/24", pattern: arenaCIDRPattern},
		{key: "availabilityZone", def: "us-east-1a", pattern: arenaZonePattern},
		{key: "mapPublicIp", kind: arenaBool, def: true},
	},
	arenaNodeSG: {
		{key: "sgName", def: "web_sg", pattern: arenaIdentPattern},
		{key: "description", def: "Managed by Whiparc Arena", pattern: arenaDescPattern},
		{key: "ingress", kind: arenaIngressList, def: []arenaIngress{}},
	},
	arenaNodeInstance: {
		{key: "instanceName", def: "web_server", pattern: arenaIdentPattern},
		{key: "amiId", def: "ami-785db401", pattern: arenaAMIPattern},
		{key: "instanceType", def: "t3.micro", options: []string{"t3.micro", "t3.small", "t3.medium", "t3.large"}},
		{key: "rootVolumeSize", kind: arenaInt, def: 8, min: 8, max: 100},
	},
	arenaNodeBucket: {
		{key: "bucketName", def: "arena-bucket", pattern: arenaBucketPattern},
		{key: "versioningEnabled", kind: arenaBool, def: false},
		{key: "blockPublicAccess", kind: arenaBool, def: true},
		{key: "encryptionEnabled", kind: arenaBool, def: false},
		{key: "forceDestroy", kind: arenaBool, def: true},
	},
}

type arenaIngress struct {
	Port int    `json:"port"`
	CIDR string `json:"cidr"`
}

type arenaPosition struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

type arenaNodeData struct {
	Label      string         `json:"label"`
	Parameters map[string]any `json:"parameters"`
}

type arenaNode struct {
	ID       string        `json:"id"`
	Position arenaPosition `json:"position"`
	Data     arenaNodeData `json:"data"`

	kind string // catalog ID, from the node id
}

type arenaEdge struct {
	ID     string `json:"id"`
	Source string `json:"source"`
	Target string `json:"target"`
}

type arenaCanvas struct {
	Nodes []arenaNode `json:"nodes"`
	Edges []arenaEdge `json:"edges"`
}

// arenaCanvasError is a canvas the player can fix: its message is shown to them.
type arenaCanvasError struct{ msg string }

func (e arenaCanvasError) Error() string { return e.msg }

func canvasErrorf(format string, args ...any) error {
	return arenaCanvasError{fmt.Sprintf(format, args...)}
}

func arenaNodeKind(id string) string {
	for kind := range arenaResourceTypes {
		if id == kind || strings.HasPrefix(id, kind+"-") || strings.HasPrefix(id, kind+"_") {
			return kind
		}
	}
	return ""
}

// parseArenaCanvas reads a canvas, keeping only what the Arena knows. Anything a
// node carries that is not listed above (custom code, a target, credentials) is
// either refused or dropped, so nothing else is ever stored or compiled.
func parseArenaCanvas(raw []byte) (arenaCanvas, error) {
	var c arenaCanvas
	if len(raw) > arenaMaxCanvasBody {
		return c, canvasErrorf("The canvas is too large.")
	}
	// Only the fields of arenaCanvas are read; a ReactFlow node's others fall away.
	dec := json.NewDecoder(bytes.NewReader(raw))
	if err := dec.Decode(&c); err != nil {
		return c, canvasErrorf("The canvas is not valid JSON.")
	}
	if _, err := dec.Token(); err != io.EOF {
		return c, canvasErrorf("The canvas is not valid JSON.")
	}
	if c.Nodes == nil || c.Edges == nil {
		return c, canvasErrorf("The canvas needs nodes and edges.")
	}
	if len(c.Nodes) > arenaMaxNodes || len(c.Edges) > arenaMaxEdges {
		return c, canvasErrorf("The canvas has too many nodes or edges.")
	}

	kinds := map[string]string{}
	for i := range c.Nodes {
		n := &c.Nodes[i]
		if !arenaNodeIDPattern.MatchString(n.ID) {
			return c, canvasErrorf("A node has an id that is not allowed.")
		}
		if _, dup := kinds[n.ID]; dup {
			return c, canvasErrorf("Two nodes have the id %s.", n.ID)
		}
		n.kind = arenaNodeKind(n.ID)
		if n.kind == "" {
			return c, canvasErrorf("%s is not a node this case can use.", n.ID)
		}
		kinds[n.ID] = n.kind
		params, err := normalizeArenaParams(n.kind, n.Data.Parameters)
		if err != nil {
			return c, err
		}
		n.Data.Parameters = params
		n.Data.Label = cleanArenaLabel(n.Data.Label)
	}

	seen := map[[2]string]bool{}
	edges := make([]arenaEdge, 0, len(c.Edges))
	for _, e := range c.Edges {
		from, to := kinds[e.Source], kinds[e.Target]
		if from == "" || to == "" {
			return c, canvasErrorf("A connection points at a node that is not on the canvas.")
		}
		if !arenaEdges[[2]string{from, to}] {
			return c, canvasErrorf("%s cannot be connected to %s.", arenaResourceTypes[from], arenaResourceTypes[to])
		}
		if seen[[2]string{e.Source, e.Target}] {
			continue
		}
		seen[[2]string{e.Source, e.Target}] = true
		if !arenaNodeIDPattern.MatchString(e.ID) {
			e.ID = "e-" + strconv.Itoa(len(edges)+1)
		}
		edges = append(edges, e)
	}
	c.Edges = edges
	return c, nil
}

func cleanArenaLabel(label string) string {
	label = strings.Map(func(r rune) rune {
		if unicode.IsPrint(r) {
			return r
		}
		return -1
	}, label)
	if runes := []rune(label); len(runes) > 60 {
		label = string(runes[:60])
	}
	return label
}

// normalizeArenaParams returns every parameter of the node type, checked, with
// defaults for the ones not given.
func normalizeArenaParams(kind string, given map[string]any) (map[string]any, error) {
	specs := arenaParams[kind]
	for key := range given {
		if !slices.ContainsFunc(specs, func(p arenaParam) bool { return p.key == key }) {
			return nil, canvasErrorf("%s has no setting named %s.", arenaResourceTypes[kind], cleanArenaLabel(key))
		}
	}
	out := map[string]any{}
	for _, p := range specs {
		value, ok := given[p.key]
		if !ok || value == nil {
			out[p.key] = p.def
			continue
		}
		bad := canvasErrorf("%s on %s is not a value it accepts.", p.key, arenaResourceTypes[kind])
		switch p.kind {
		case arenaBool:
			b, ok := value.(bool)
			if !ok {
				return nil, bad
			}
			out[p.key] = b
		case arenaInt:
			n, ok := arenaWholeNumber(value)
			if !ok || n < p.min || n > p.max {
				return nil, bad
			}
			out[p.key] = n
		case arenaIngressList:
			rules, ok := arenaIngressRules(value)
			if !ok {
				return nil, canvasErrorf("Each ingress rule needs a port from 1 to 65535 and a CIDR, at most %d rules.", arenaMaxIngress)
			}
			out[p.key] = rules
		default:
			s, ok := value.(string)
			if !ok || (p.pattern != nil && !p.pattern.MatchString(s)) || (p.options != nil && !slices.Contains(p.options, s)) {
				return nil, bad
			}
			out[p.key] = s
		}
	}
	return out, nil
}

func arenaWholeNumber(v any) (int, bool) {
	switch n := v.(type) {
	case float64:
		if n != math.Trunc(n) || math.Abs(n) > 1<<30 {
			return 0, false
		}
		return int(n), true
	case int:
		return n, true
	}
	return 0, false
}

func arenaIngressRules(v any) ([]arenaIngress, bool) {
	raw, err := json.Marshal(v)
	if err != nil {
		return nil, false
	}
	var rules []arenaIngress
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&rules); err != nil || len(rules) > arenaMaxIngress {
		return nil, false
	}
	for _, r := range rules {
		if r.Port < 1 || r.Port > 65535 || !arenaCIDRPattern.MatchString(r.CIDR) {
			return nil, false
		}
	}
	return orEmpty(rules), true
}

// checkArenaRules holds a canvas to the case: locked nodes are still there with
// their settings, and every other node is of a type the case offers.
func checkArenaRules(c, seed arenaCanvas, rules arenaRules) error {
	allowed := map[string]bool{}
	for _, t := range rules.AllowedNodeTypes {
		allowed[t] = true
	}
	for _, n := range seed.Nodes {
		allowed[n.kind] = true
	}
	byID := map[string]arenaNode{}
	for _, n := range c.Nodes {
		if !allowed[n.kind] {
			return canvasErrorf("This case does not use %s.", arenaResourceTypes[n.kind])
		}
		byID[n.ID] = n
	}
	for _, locked := range rules.LockedNodes {
		i := slices.IndexFunc(seed.Nodes, func(n arenaNode) bool { return n.ID == locked })
		if i < 0 {
			continue
		}
		n, ok := byID[locked]
		if !ok {
			return canvasErrorf("%s is locked and cannot be removed.", locked)
		}
		if !reflect.DeepEqual(n.Data.Parameters, seed.Nodes[i].Data.Parameters) {
			return canvasErrorf("%s is locked and cannot be changed.", locked)
		}
	}
	return nil
}

/* ---------------------------------------------------------------- compile */

type arenaResource struct {
	Address string         `json:"address"`
	Type    string         `json:"type"`
	Name    string         `json:"name"`
	Node    string         `json:"node"`
	Values  map[string]any `json:"values"`
}

type arenaGraphNode struct {
	ID    string         `json:"id"`
	Type  string         `json:"type"`
	Name  string         `json:"name"`
	Props map[string]any `json:"props"`
}

type arenaGraphEdge struct {
	From string `json:"from"`
	To   string `json:"to"`
}

type arenaGraph struct {
	Nodes []arenaGraphNode `json:"nodes"`
	Edges []arenaGraphEdge `json:"edges"`
}

type arenaCompiled struct {
	Graph     arenaGraph
	Resources []arenaResource
}

var errArenaEmptyCanvas = errors.New("the canvas is empty")

// compileArenaCanvas turns a parsed canvas into the graph and resource list the
// check engine grades and the HCL is written from.
func compileArenaCanvas(c arenaCanvas) (arenaCompiled, error) {
	out := arenaCompiled{
		Graph:     arenaGraph{Nodes: []arenaGraphNode{}, Edges: []arenaGraphEdge{}},
		Resources: []arenaResource{},
	}
	address := map[string]string{}
	taken := map[string]bool{}
	for _, n := range c.Nodes {
		typ := arenaResourceTypes[n.kind]
		name := n.Data.Parameters[arenaParams[n.kind][0].key].(string)
		// A bucket name may hold dots, which a Terraform label may not.
		label := strings.ReplaceAll(name, ".", "-")
		if label != "" && label[0] >= '0' && label[0] <= '9' {
			label = "b-" + label
		}
		addr := typ + "." + label
		if taken[addr] {
			return out, canvasErrorf("Two %s nodes are named %s. Give each its own name.", typ, name)
		}
		taken[addr] = true
		address[n.ID] = addr
		out.Graph.Nodes = append(out.Graph.Nodes, arenaGraphNode{ID: n.ID, Type: typ, Name: name, Props: n.Data.Parameters})
		out.Resources = append(out.Resources, arenaResource{Address: addr, Type: typ, Name: name, Node: n.ID, Values: map[string]any{}})
	}

	// parents[node][parent type] is the addresses connected into the node.
	parents := map[string]map[string][]string{}
	for _, e := range c.Edges {
		out.Graph.Edges = append(out.Graph.Edges, arenaGraphEdge{From: e.Source, To: e.Target})
		typ, _, _ := strings.Cut(address[e.Source], ".")
		if parents[e.Target] == nil {
			parents[e.Target] = map[string][]string{}
		}
		parents[e.Target][typ] = append(parents[e.Target][typ], address[e.Source])
	}
	one := func(node arenaNode, typ string) (any, error) {
		found := parents[node.ID][typ]
		if len(found) > 1 {
			return nil, canvasErrorf("%s is connected to %d %s nodes; it can have one.", address[node.ID], len(found), typ)
		}
		if len(found) == 0 {
			return nil, nil
		}
		return found[0], nil
	}

	for i, n := range c.Nodes {
		p, v := n.Data.Parameters, out.Resources[i].Values
		var err error
		switch n.kind {
		case arenaNodeVPC:
			v["cidr_block"], v["enable_dns_hostnames"] = p["cidrBlock"], p["enableDnsHostnames"]
		case arenaNodeSubnet:
			v["cidr_block"], v["availability_zone"] = p["cidrBlock"], p["availabilityZone"]
			v["map_public_ip_on_launch"] = p["mapPublicIp"]
			v["vpc"], err = one(n, "aws_vpc")
		case arenaNodeSG:
			v["description"] = p["description"]
			ingress := []map[string]any{}
			for _, r := range p["ingress"].([]arenaIngress) {
				ingress = append(ingress, map[string]any{
					"protocol": "tcp", "from_port": r.Port, "to_port": r.Port, "cidr_blocks": []string{r.CIDR},
				})
			}
			v["ingress"] = ingress
			v["vpc"], err = one(n, "aws_vpc")
		case arenaNodeInstance:
			v["ami"], v["instance_type"], v["root_volume_size"] = p["amiId"], p["instanceType"], p["rootVolumeSize"]
			groups := slices.Clone(parents[n.ID]["aws_security_group"])
			v["security_groups"] = orEmpty(groups)
			v["subnet"], err = one(n, "aws_subnet")
		case arenaNodeBucket:
			v["bucket"], v["versioning"] = p["bucketName"], p["versioningEnabled"]
			v["block_public_access"], v["encryption"] = p["blockPublicAccess"], p["encryptionEnabled"]
			v["force_destroy"] = p["forceDestroy"]
		}
		if err != nil {
			return out, err
		}
	}
	return out, nil
}

// arenaHCL writes the resources as Terraform. Every string in it has passed a
// pattern that excludes quotes, backslashes, newlines and "$", so none can end a
// string or start an interpolation. bucketSuffix is added to bucket names on a
// real apply, where one LocalStack is shared and names are global.
func arenaHCL(resources []arenaResource, bucketSuffix string) string {
	var b strings.Builder
	q := strconv.Quote
	str := func(v any) string { s, _ := v.(string); return q(s) }
	label := func(address string) string { _, l, _ := strings.Cut(address, "."); return l }

	for _, r := range resources {
		v := r.Values
		name := label(r.Address)
		if b.Len() > 0 {
			b.WriteString("\n")
		}
		fmt.Fprintf(&b, "resource %s %s {\n", q(r.Type), q(name))
		switch r.Type {
		case "aws_vpc":
			fmt.Fprintf(&b, "  cidr_block           = %s\n  enable_dns_hostnames = %v\n", str(v["cidr_block"]), v["enable_dns_hostnames"])
		case "aws_subnet":
			if vpc, ok := v["vpc"].(string); ok {
				fmt.Fprintf(&b, "  vpc_id                  = %s.id\n", vpc)
			}
			fmt.Fprintf(&b, "  cidr_block              = %s\n  availability_zone       = %s\n  map_public_ip_on_launch = %v\n",
				str(v["cidr_block"]), str(v["availability_zone"]), v["map_public_ip_on_launch"])
		case "aws_security_group":
			fmt.Fprintf(&b, "  name        = %s\n  description = %s\n", q(r.Name), str(v["description"]))
			if vpc, ok := v["vpc"].(string); ok {
				fmt.Fprintf(&b, "  vpc_id      = %s.id\n", vpc)
			}
			ingress, _ := v["ingress"].([]map[string]any)
			for _, rule := range ingress {
				cidrs, _ := rule["cidr_blocks"].([]string)
				quoted := make([]string, len(cidrs))
				for i, c := range cidrs {
					quoted[i] = q(c)
				}
				fmt.Fprintf(&b, "\n  ingress {\n    protocol    = \"tcp\"\n    from_port   = %v\n    to_port     = %v\n    cidr_blocks = [%s]\n  }\n",
					rule["from_port"], rule["to_port"], strings.Join(quoted, ", "))
			}
			b.WriteString("\n  egress {\n    protocol    = \"-1\"\n    from_port   = 0\n    to_port     = 0\n    cidr_blocks = [\"0.0.0.0/0\"]\n  }\n")
		case "aws_instance":
			fmt.Fprintf(&b, "  ami           = %s\n  instance_type = %s\n", str(v["ami"]), str(v["instance_type"]))
			if subnet, ok := v["subnet"].(string); ok {
				fmt.Fprintf(&b, "  subnet_id     = %s.id\n", subnet)
			}
			if groups, _ := v["security_groups"].([]string); len(groups) > 0 {
				ids := make([]string, len(groups))
				for i, g := range groups {
					ids[i] = g + ".id"
				}
				fmt.Fprintf(&b, "  vpc_security_group_ids = [%s]\n", strings.Join(ids, ", "))
			}
			fmt.Fprintf(&b, "\n  root_block_device {\n    volume_size = %v\n  }\n\n  tags = {\n    Name = %s\n  }\n", v["root_volume_size"], q(r.Name))
		case "aws_s3_bucket":
			bucket, _ := v["bucket"].(string)
			fmt.Fprintf(&b, "  bucket        = %s\n  force_destroy = %v\n", q(bucket+bucketSuffix), v["force_destroy"])
		}
		b.WriteString("}\n")
		if r.Type == "aws_s3_bucket" {
			ref := r.Address + ".id"
			if v["versioning"] == true {
				fmt.Fprintf(&b, "\nresource \"aws_s3_bucket_versioning\" %s {\n  bucket = %s\n  versioning_configuration {\n    status = \"Enabled\"\n  }\n}\n", q(name), ref)
			}
			block := v["block_public_access"] == true
			fmt.Fprintf(&b, "\nresource \"aws_s3_bucket_public_access_block\" %s {\n  bucket                  = %s\n  block_public_acls       = %v\n  block_public_policy     = %v\n  ignore_public_acls      = %v\n  restrict_public_buckets = %v\n}\n",
				q(name), ref, block, block, block, block)
			if v["encryption"] == true {
				fmt.Fprintf(&b, "\nresource \"aws_s3_bucket_server_side_encryption_configuration\" %s {\n  bucket = %s\n  rule {\n    apply_server_side_encryption_by_default {\n      sse_algorithm = \"AES256\"\n    }\n  }\n}\n", q(name), ref)
			}
		}
	}
	return b.String()
}
