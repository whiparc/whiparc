package runner

// Isolation tests against a real Terraform, using only its built-in
// terraform_data resource, so no provider is downloaded and nothing outside the
// test's temporary directories is touched. They are skipped when Terraform is
// not installed.
//
// The S3 backend tests also need a disposable LocalStack. Set
// WHIPARC_TEST_LOCALSTACK_URL (for example http://localhost:4599) to run them.
// Set WHIPARC_TEST_RUNNER_USER as root on Unix to run Terraform as that account,
// as the API image does.
// They create and write objects in that instance's whiparc-state-bucket, so
// never point it at one that holds state you care about.

import (
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func useRealTerraform(t *testing.T) {
	t.Helper()
	if _, err := exec.LookPath("terraform"); err != nil {
		t.Skip("terraform is not installed")
	}
	t.Setenv("IS_DOCKER", "")
	t.Setenv("TF_PLUGIN_CACHE_DIR", "")
	t.Setenv("TF_CLI_ARGS", "-no-color")
	base := ""
	if os.Getenv("WHIPARC_TEST_RUNNER_USER") != "" {
		useRunnerAccount(t)
		base = accessibleDir(t)
	} else {
		base = t.TempDir()
	}
	wd := filepath.Join(base, "apps", "api")
	if err := os.MkdirAll(wd, 0755); err != nil {
		t.Fatal(err)
	}
	t.Chdir(wd)
}

func dataResource(name string) string {
	return "resource \"terraform_data\" \"" + name + "\" {\n  input = \"" + name + "\"\n}\n"
}

func wantLogs(t *testing.T, res runResult, want []string, unwanted []string) {
	t.Helper()
	for _, s := range want {
		if !strings.Contains(res.logs, s) {
			t.Errorf("logs lack %q:\n%s", s, res.logs)
		}
	}
	for _, s := range unwanted {
		if strings.Contains(res.logs, s) {
			t.Errorf("logs must not contain %q:\n%s", s, res.logs)
		}
	}
}

func TestTerraformProjectsDoNotDestroyEachOthersResources(t *testing.T) {
	useRealTerraform(t)
	deploy := func(project, resource string) runResult {
		return mustSucceed(t, isolationRun{project: project, canvas: liveTfCanvas, action: "deploy", files: tfFiles(dataResource(resource))})
	}

	deploy("proj_a", "owned_by_a")
	wantLogs(t, deploy("proj_b", "owned_by_b"), []string{"1 added, 0 changed, 0 destroyed"}, []string{"owned_by_a"})

	// A plan, even of another configuration, must not redirect destroy.
	mustSucceed(t, isolationRun{project: "proj_b", canvas: liveTfCanvas, action: "plan", files: tfFiles(dataResource("only_planned"))})

	res := mustSucceed(t, isolationRun{project: "proj_a", canvas: liveTfCanvas, action: "destroy"})
	wantLogs(t, res, []string{"terraform_data.owned_by_a: Destruction complete", "1 destroyed"}, []string{"owned_by_b", "only_planned"})

	wantLogs(t, deploy("proj_b", "owned_by_b"), []string{"0 added, 0 changed, 0 destroyed"}, nil)
}

func TestTerraformPlanLeavesLocalStateWhenTheTargetChangesBackend(t *testing.T) {
	useRealTerraform(t)
	mustSucceed(t, isolationRun{project: "proj_a", canvas: sandboxTfCanvas, action: "deploy", files: tfFiles(dataResource("applied_locally"))})
	ws, err := newWorkspace("proj_a", targetSandbox)
	if err != nil {
		t.Fatal(err)
	}
	statePath := filepath.Join(ws.terraformDir(), "terraform.tfstate")
	before := readIfPresent(statePath)
	if !strings.Contains(before, "applied_locally") {
		t.Fatalf("no local state after deploy: %q", before)
	}

	// The endpoint is unreachable on purpose: a plan that used the backend, or
	// tried to move state into it, would fail.
	planned := strings.ReplaceAll(managedBackendTf[:strings.Index(managedBackendTf, "provider \"aws\"")], "http://localhost:4566", "http://127.0.0.1:1")
	res := mustSucceed(t, isolationRun{project: "proj_a", canvas: sandboxTfCanvas, action: "plan", files: tfFiles(planned + dataResource("planned_only"))})
	wantLogs(t, res, []string{"1 to add, 0 to change, 1 to destroy"}, nil)

	if got := readIfPresent(statePath); got != before {
		t.Errorf("plan changed the applied state:\n%s", got)
	}
}

func TestTerraformDestroysAdoptedLocalState(t *testing.T) {
	useRealTerraform(t)

	// Build the old shared workspace with Terraform itself.
	root, err := WorkspaceRoot()
	if err != nil {
		t.Fatal(err)
	}
	legacyTf := filepath.Join(legacyDir(root), "terraform")
	writeTestFile(t, filepath.Join(legacyTf, "main.tf"), dataResource("from_legacy"))
	for _, args := range [][]string{{"init", "-input=false"}, {"apply", "-auto-approve"}} {
		cmd := exec.Command("terraform", args...)
		cmd.Dir = legacyTf
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("terraform %v: %v\n%s", args, err, out)
		}
	}

	if _, err := AdoptLegacyState(AdoptRequest{Source: LegacySourceLocal, ProjectID: "proj_a", Target: targetLive, ConfigBelongsToProject: true}, "http://127.0.0.1:1"); err != nil {
		t.Fatal(err)
	}
	res := mustSucceed(t, isolationRun{project: "proj_a", canvas: liveTfCanvas, action: "destroy"})
	wantLogs(t, res, []string{"terraform_data.from_legacy: Destruction complete", "1 destroyed"}, nil)

	if !strings.Contains(readIfPresent(filepath.Join(legacyTf, "terraform.tfstate")), "from_legacy") {
		t.Error("the legacy state changed")
	}
}

func localStackForTest(t *testing.T) string {
	t.Helper()
	url := os.Getenv("WHIPARC_TEST_LOCALSTACK_URL")
	if url == "" {
		t.Skip("set WHIPARC_TEST_LOCALSTACK_URL to a disposable LocalStack to run S3 backend tests")
	}
	req, err := http.NewRequest(http.MethodPut, url+"/"+managedStateBucket, nil)
	if err != nil {
		t.Fatal(err)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	return url
}

func s3Config(url, resource string) string {
	backend := managedBackendTf[:strings.Index(managedBackendTf, "provider \"aws\"")]
	return strings.ReplaceAll(backend, "http://localhost:4566", url) + dataResource(resource)
}

func TestTerraformSandboxProjectsHaveSeparateS3State(t *testing.T) {
	url := localStackForTest(t)
	useRealTerraform(t)
	deploy := func(project, resource string) runResult {
		return mustSucceed(t, isolationRun{project: project, canvas: sandboxTfCanvas, action: "deploy", files: tfFiles(s3Config(url, resource))})
	}
	// Unique IDs, so that state left by an earlier test run is not picked up.
	suffix := filepath.Base(filepath.Dir(t.TempDir()))
	suffix = suffix[len(suffix)-8:]
	a, b := "it_a_"+suffix, "it_b_"+suffix

	deploy(a, "s3_owned_by_a")
	wantLogs(t, deploy(b, "s3_owned_by_b"), []string{"1 added, 0 changed, 0 destroyed"}, []string{"s3_owned_by_a"})
	wantLogs(t, mustSucceed(t, isolationRun{project: a, canvas: sandboxTfCanvas, action: "plan", files: tfFiles(s3Config(url, "s3_owned_by_a"))}),
		[]string{"No changes"}, []string{"s3_owned_by_b"})
	wantLogs(t, mustSucceed(t, isolationRun{project: a, canvas: sandboxTfCanvas, action: "destroy"}),
		[]string{"terraform_data.s3_owned_by_a: Destruction complete", "1 destroyed"}, []string{"s3_owned_by_b"})
	wantLogs(t, mustSucceed(t, isolationRun{project: b, canvas: sandboxTfCanvas, action: "destroy"}),
		[]string{"terraform_data.s3_owned_by_b: Destruction complete", "1 destroyed"}, nil)
}

func TestTerraformDestroysAdoptedS3State(t *testing.T) {
	url := localStackForTest(t)
	useRealTerraform(t)
	root, err := WorkspaceRoot()
	if err != nil {
		t.Fatal(err)
	}
	// The old layout: the shared key, written from the shared directory.
	legacyTf := filepath.Join(legacyDir(root), "terraform")
	writeTestFile(t, filepath.Join(legacyTf, "main.tf"), s3Config(url, "s3_from_legacy"))
	for _, args := range [][]string{{"init", "-input=false", "-backend-config=access_key=test", "-backend-config=secret_key=test"}, {"apply", "-auto-approve"}} {
		cmd := exec.Command("terraform", args...)
		cmd.Dir = legacyTf
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("terraform %v: %v\n%s", args, err, out)
		}
	}

	suffix := filepath.Base(filepath.Dir(t.TempDir()))
	project := "it_adopt_" + suffix[len(suffix)-8:]
	if _, err := AdoptLegacyState(AdoptRequest{Source: LegacySourceS3, ProjectID: project, Target: targetSandbox, ConfigBelongsToProject: true}, url); err != nil {
		t.Fatal(err)
	}
	res := mustSucceed(t, isolationRun{project: project, canvas: sandboxTfCanvas, action: "destroy"})
	wantLogs(t, res, []string{"terraform_data.s3_from_legacy: Destruction complete", "1 destroyed"}, nil)

	legacy := InspectLegacyState(LegacySourceS3, url)
	if len(legacy.Resources) != 1 {
		t.Errorf("the legacy object changed: %+v", legacy)
	}
}

// A sandbox project can go from local state to the S3 backend. Its resources
// must move to its own key, and later deploys must keep finding them.
func TestTerraformSandboxMovesLocalStateToProjectKey(t *testing.T) {
	url := localStackForTest(t)
	useRealTerraform(t)
	suffix := filepath.Base(filepath.Dir(t.TempDir()))
	project := "it_move_" + suffix[len(suffix)-8:]
	deploy := func(config string) runResult {
		return mustSucceed(t, isolationRun{project: project, canvas: sandboxTfCanvas, action: "deploy", files: tfFiles(config)})
	}

	deploy(dataResource("moves_to_s3"))
	wantLogs(t, deploy(s3Config(url, "moves_to_s3")), []string{"0 added, 0 changed, 0 destroyed"}, nil)
	wantLogs(t, deploy(s3Config(url, "moves_to_s3")), []string{"0 added, 0 changed, 0 destroyed"}, nil)

	data, found, err := getStateObject(url, ProjectStateKey(project))
	if err != nil || !found || !strings.Contains(string(data), "moves_to_s3") {
		t.Fatalf("project state object: found=%t err=%v\n%s", found, err, data)
	}
	wantLogs(t, mustSucceed(t, isolationRun{project: project, canvas: sandboxTfCanvas, action: "destroy"}), []string{"1 destroyed"}, nil)
}

// A deploy whose new configuration never gets as far as apply must leave the
// applied configuration in place, so that destroy keeps working.
func TestTerraformBrokenDeployKeepsTheAppliedConfiguration(t *testing.T) {
	useRealTerraform(t)
	broken := map[string]string{
		"fails init":     "resource \"terraform_data\" \"bad.name\" {}\n",
		"fails validate": "output \"x\" {\n  value = terraform_data.missing.id\n}\n",
	}
	for name, config := range broken {
		t.Run(name, func(t *testing.T) {
			project := "broken_" + strings.ReplaceAll(name, " ", "_")
			mustSucceed(t, isolationRun{project: project, canvas: liveTfCanvas, action: "deploy", files: tfFiles(dataResource("still_applied"))})
			if res := execRun(isolationRun{project: project, canvas: liveTfCanvas, action: "deploy", files: tfFiles(config)}); res.status != "FAILED" {
				t.Fatalf("broken deploy: status %q\n%s", res.status, res.logs)
			}
			wantLogs(t, mustSucceed(t, isolationRun{project: project, canvas: liveTfCanvas, action: "destroy"}),
				[]string{"terraform_data.still_applied: Destruction complete", "1 destroyed"}, nil)

			// A project that never applied anything has nothing to destroy.
			fresh := project + "_fresh"
			execRun(isolationRun{project: fresh, canvas: liveTfCanvas, action: "deploy", files: tfFiles(config)})
			wantLogs(t, mustSucceed(t, isolationRun{project: fresh, canvas: liveTfCanvas, action: "destroy"}), []string{"Skip teardown"}, nil)
		})
	}
}
