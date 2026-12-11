package importer

import (
	"os"
	"regexp"
	"strings"
	"testing"
)

func localstackTarget() CanvasNode {
	return CanvasNode{ID: "aws_target_1", Data: NodeData{Tech: "Target", Label: "AWS Target", Environment: "localstack", Region: "us-east-1"}}
}

func ec2Node(params map[string]interface{}) CanvasNode {
	return CanvasNode{ID: "aws_instance.web_server_1", Data: NodeData{Tech: "Terraform", Label: "Virtual Machine (EC2)", Parameters: params}}
}

func s3Node(id, bucket string) CanvasNode {
	return CanvasNode{ID: id, Data: NodeData{Tech: "Terraform", Label: "Object Storage (S3)", Parameters: map[string]interface{}{"bucketName": bucket}}}
}

// compileAll compiles a canvas and joins every generated file, so a test can
// look for a line without caring which file holds it.
func compileAll(t *testing.T, nodes ...CanvasNode) string {
	t.Helper()
	files, err := CompileCanvas(nodes, nil)
	if err != nil {
		t.Fatalf("CompileCanvas: %v", err)
	}
	var sb strings.Builder
	for _, f := range files {
		sb.WriteString("# " + f.Path + "\n" + f.Content + "\n")
	}
	return sb.String()
}

// A freshly dropped EC2 node used to carry a subnet ID that exists nowhere, and
// the apply failed with InvalidSubnetID.NotFound. New nodes now leave the field
// empty, and a canvas saved with the old placeholder must compile like an empty
// one.
func TestCompileEC2PlaceholderSubnetIsTreatedAsUnset(t *testing.T) {
	empty := compileAll(t, localstackTarget(), ec2Node(map[string]interface{}{"instanceName": "web_server", "subnetId": ""}))
	if !strings.Contains(empty, "subnet_id     = tolist(data.aws_subnets.default.ids)[0]") {
		t.Fatalf("an empty subnetId should use a default-VPC subnet on LocalStack:\n%s", empty)
	}

	for _, saved := range []string{PlaceholderSubnetID, "  " + PlaceholderSubnetID + " "} {
		got := compileAll(t, localstackTarget(), ec2Node(map[string]interface{}{"instanceName": "web_server", "subnetId": saved}))
		if strings.Contains(got, PlaceholderSubnetID) {
			t.Errorf("subnetId %q reached the generated Terraform:\n%s", saved, got)
		}
		if got != empty {
			t.Errorf("subnetId %q compiled differently from an empty one", saved)
		}
	}
}

func TestCompileEC2KeepsARealSubnet(t *testing.T) {
	got := compileAll(t, localstackTarget(), ec2Node(map[string]interface{}{"instanceName": "web_server", "subnetId": "subnet-0abc1234"}))
	if !strings.Contains(got, `subnet_id     = "subnet-0abc1234"`) {
		t.Errorf("a subnet the user chose must be kept:\n%s", got)
	}
}

// A bucket keeps the name stored on its node, whatever shape it has: the
// literal name older canvases saved, or the suffixed one new nodes get. A
// changed name would make Terraform replace a deployed bucket.
func TestCompileS3UsesTheStoredBucketName(t *testing.T) {
	for _, name := range []string{"whiparc-user-bucket", "whiparc-user-bucket-3f9a1c2e"} {
		got := compileAll(t, localstackTarget(), s3Node("aws_s3_bucket_1", name))
		if !strings.Contains(got, `bucket        = "`+name+`"`) || !strings.Contains(got, `resource "aws_s3_bucket" "`+name+`"`) {
			t.Errorf("bucket %q was not emitted unchanged:\n%s", name, got)
		}
	}
}

// The placeholder lives in two places, the web defaults and this compiler. If
// they drift apart, one generator stops recognising what the other writes.
func TestPlaceholderSubnetIDMatchesFrontend(t *testing.T) {
	b, err := os.ReadFile("../../web/app/lib/nodeDefaults.ts")
	if err != nil {
		t.Skipf("frontend source not available: %v", err)
	}
	m := regexp.MustCompile(`PLACEHOLDER_SUBNET_ID\s*=\s*'([^']+)'`).FindSubmatch(b)
	if m == nil {
		t.Fatal("PLACEHOLDER_SUBNET_ID not found in nodeDefaults.ts; update this test")
	}
	if string(m[1]) != PlaceholderSubnetID {
		t.Errorf("frontend placeholder %q, compiler placeholder %q", m[1], PlaceholderSubnetID)
	}
}
