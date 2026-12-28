package main

// Whiparc Arena from the terminal. `arena login` pairs this computer with a
// player's account through a code approved on the website. `arena play` applies
// the player's saved canvas in a LocalStack sandbox on this computer, sends the
// Terraform state to be graded, and destroys the resources again. LocalStack and
// Terraform both run in Docker, the only thing a player installs. The checks
// stay on the server.

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/spf13/cobra"
)

// arenaLogin is kept apart from the CLI's own session: its token reaches only
// the Arena's CLI routes.
type arenaLogin struct {
	APIURL string `json:"api_url"`
	Token  string `json:"token"`
}

var arenaHTTP = &http.Client{Timeout: 60 * time.Second}

const (
	arenaNetwork        = "whiparc-arena"
	arenaLocalStack     = "whiparc-arena-localstack"
	arenaLocalStackPort = "4576" // on this computer, clear of another LocalStack
	arenaTerraformImage = "hashicorp/terraform:1.9"
)

// arenaTerraform, arenaSandbox and arenaPause are replaced in tests.
var (
	arenaTerraform = dockerTerraform
	arenaSandbox   = dockerSandbox
	arenaPause     = time.Sleep
)

// dockerTerraform runs one Terraform command on the folder, on the sandbox's
// network. The provider is kept between runs.
func dockerTerraform(dir string, out io.Writer, args ...string) error {
	home, err := os.UserHomeDir()
	if err != nil {
		return err
	}
	plugins := filepath.Join(home, ".whiparc", "arena-plugins")
	if err := os.MkdirAll(plugins, 0o755); err != nil {
		return err
	}
	run := []string{"run", "--rm", "--network", arenaNetwork, "-v", dir + ":/work", "-w", "/work",
		"-v", plugins + ":/plugins", "-e", "TF_PLUGIN_CACHE_DIR=/plugins", "-e", "TF_IN_AUTOMATION=1",
		// Each run is a new folder with no lock file, and without this Terraform
		// downloads the provider again instead of using the cache.
		"-e", "TF_PLUGIN_CACHE_MAY_BREAK_DEPENDENCY_LOCK_FILE=true",
		// No version check back to HashiCorp.
		"-e", "CHECKPOINT_DISABLE=1"}
	// So that what Terraform writes here stays the player's to delete.
	if runtime.GOOS != "windows" {
		run = append(run, "--user", strconv.Itoa(os.Getuid())+":"+strconv.Itoa(os.Getgid()), "-e", "HOME=/tmp")
	}
	cmd := exec.Command("docker", append(append(run, arenaTerraformImage), args...)...)
	cmd.Stdout, cmd.Stderr = out, os.Stderr
	// A run for the website also keeps what Terraform complains about.
	if kept, ok := out.(interface{ Errs() io.Writer }); ok {
		cmd.Stderr = kept.Errs()
	}
	// Ctrl+C stops a run, but not the clean-up after one: an interrupted
	// destroy leaves the resources behind.
	if args[0] == "destroy" {
		cmd.SysProcAttr = spareFromCtrlC()
	}
	return cmd.Run()
}

// dockerSandbox starts the player's LocalStack if it is not running, and returns
// its address from this computer and from the Terraform container.
func dockerSandbox() (string, string, error) {
	if err := exec.Command("docker", "version").Run(); err != nil {
		return "", "", errors.New("Docker not found: start Docker and run this again")
	}
	if err := exec.Command("docker", "network", "inspect", arenaNetwork).Run(); err != nil {
		if out, err := exec.Command("docker", "network", "create", arenaNetwork).CombinedOutput(); err != nil {
			return "", "", fmt.Errorf("creating the sandbox network: %s", out)
		}
	}
	running, _ := exec.Command("docker", "inspect", "-f", "{{.State.Running}}", arenaLocalStack).Output()
	if strings.TrimSpace(string(running)) != "true" {
		_ = exec.Command("docker", "rm", "-f", arenaLocalStack).Run()
		printInfo("Starting the sandbox")
		out, err := exec.Command("docker", "run", "-d", "--name", arenaLocalStack, "--network", arenaNetwork,
			"-p", "127.0.0.1:"+arenaLocalStackPort+":4566", "-e", "SERVICES=ec2,s3", "-e", "DISABLE_EVENTS=1", "localstack/localstack:3.4.0").CombinedOutput()
		if err != nil {
			return "", "", fmt.Errorf("starting the sandbox: %s", out)
		}
	}
	host := "http://localhost:" + arenaLocalStackPort
	for range 60 {
		if res, err := arenaHTTP.Get(host + "/_localstack/health"); err == nil {
			res.Body.Close()
			if res.StatusCode == http.StatusOK {
				return host, "http://" + arenaLocalStack + ":4566", nil
			}
		}
		arenaPause(time.Second)
	}
	return "", "", errors.New("the sandbox did not become ready: see docker logs " + arenaLocalStack)
}

func arenaCmd() *cobra.Command {
	cmd := &cobra.Command{
		Use:   "arena",
		Short: "Play Whiparc Arena cases on your own machine",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			if interactive() {
				return runHome()
			}
			return cmd.Help()
		},
	}
	login := &cobra.Command{
		Use:   "login",
		Short: "Pair this computer with your Arena account",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			return arenaPair()
		},
	}
	play := &cobra.Command{
		Use:   "play <case number or slug>",
		Short: "Run your saved canvas in a local sandbox and have it graded",
		Args:  cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			return arenaPlay(args[0])
		},
	}
	cmd.AddCommand(login, play, arenaConnectCmd())
	cmd.AddCommand(arenaBrowseCmds()...)
	cmd.AddCommand(arenaAccountCmds()...)
	return cmd
}

func arenaLoginPath() (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(home, ".whiparc", "arena.json"), nil
}

func arenaAPIURL() (string, error) {
	cfg, err := getClientConfig()
	if err != nil {
		return "", err
	}
	return strings.TrimRight(cfg.APIURL, "/"), nil
}

// arenaCall sends one request and returns the status. A status of 400 or above
// comes back as an error carrying the server's own sentence.
func arenaCall(method, address, token string, body, into any) (int, error) {
	var reader io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			return 0, err
		}
		reader = bytes.NewReader(raw)
	}
	req, err := http.NewRequest(method, address, reader)
	if err != nil {
		return 0, err
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	req.Header.Set("User-Agent", "whiparc-cli/"+version)
	res, err := arenaHTTP.Do(req)
	if err != nil {
		return 0, err
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(res.Body, 4<<20))
	if err != nil {
		return res.StatusCode, err
	}
	if res.StatusCode >= 400 {
		var failed struct {
			Error string `json:"error"`
		}
		if json.Unmarshal(raw, &failed) != nil || failed.Error == "" {
			failed.Error = res.Status
		}
		return res.StatusCode, errors.New(failed.Error)
	}
	if into == nil || len(raw) == 0 {
		return res.StatusCode, nil
	}
	return res.StatusCode, json.Unmarshal(raw, into)
}

func arenaPair() error {
	api, err := arenaAPIURL()
	if err != nil {
		return err
	}
	machine, _ := os.Hostname()
	var code struct {
		DeviceCode string `json:"device_code"`
		UserCode   string `json:"user_code"`
		ExpiresIn  int    `json:"expires_in"`
		Interval   int    `json:"interval"`
		VerifyURL  string `json:"verify_url"`
	}
	if _, err := arenaCall(http.MethodPost, api+"/api/arena/cli/device-code", "",
		map[string]string{"machine": machine, "os": runtime.GOOS}, &code); err != nil {
		return err
	}
	printInfo("Your code is %s", code.UserCode)
	printInfo("Approve it at %s", code.VerifyURL)
	website, webErr := url.Parse(code.VerifyURL)
	if webErr == nil && (website.Scheme == "https" || website.Scheme == "http") && interactive() {
		_ = openBrowser(code.VerifyURL)
	}
	wait := time.Duration(max(code.Interval, 1)) * time.Second
	for left := time.Duration(code.ExpiresIn) * time.Second; left > 0; left -= wait {
		arenaPause(wait)
		var got struct {
			Token  string `json:"token"`
			Handle string `json:"handle"`
		}
		status, err := arenaCall(http.MethodPost, api+"/api/arena/cli/token", "",
			map[string]string{"device_code": code.DeviceCode}, &got)
		if err != nil {
			return err
		}
		if status == http.StatusAccepted {
			continue
		}
		path, err := arenaLoginPath()
		if err != nil {
			return err
		}
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			return err
		}
		raw, err := json.Marshal(arenaLogin{APIURL: api, Token: got.Token})
		if err != nil {
			return err
		}
		if err := os.WriteFile(path, raw, 0o600); err != nil {
			return err
		}
		if got.Handle == "" {
			got.Handle = "your account"
		}
		printSuccess("Signed in as %s", got.Handle)
		return nil
	}
	return errors.New("the code expired: run the command again")
}

// arenaSlug turns "2" or "02" into that case's slug.
func arenaSlug(api, name string) (string, error) {
	num, err := strconv.Atoi(name)
	if err != nil {
		return name, nil
	}
	var list struct {
		Cases []struct {
			Slug string `json:"slug"`
			Num  int    `json:"num"`
		} `json:"cases"`
	}
	if _, err := arenaCall(http.MethodGet, api+"/api/arena/cases", "", nil, &list); err != nil {
		return "", err
	}
	for _, c := range list.Cases {
		if c.Num == num {
			return c.Slug, nil
		}
	}
	return "", fmt.Errorf("there is no open case number %d", num)
}

var (
	arenaAMILine = regexp.MustCompile(`(?m)^(\s*ami\s*=\s*)"[^"]*"`)
	arenaImageID = regexp.MustCompile(`<imageId>(ami-[a-f0-9]+)</imageId>`)
)

// arenaImage registers an image: LocalStack starts with none.
func arenaImage(sandbox string) (string, error) {
	form := url.Values{"Action": {"RegisterImage"}, "Name": {"whiparc-ami"}, "RootDeviceName": {"/dev/sda1"}, "Version": {"2016-11-15"}}
	req, err := http.NewRequest(http.MethodPost, sandbox+"/", strings.NewReader(form.Encode()))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Authorization", "AWS4-HMAC-SHA256 Credential=test/20260101/us-east-1/ec2/aws4_request, SignedHeaders=host, Signature=0")
	res, err := arenaHTTP.Do(req)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if err != nil {
		return "", err
	}
	found := arenaImageID.FindSubmatch(raw)
	if found == nil {
		return "", fmt.Errorf("the sandbox gave no image (%s)", res.Status)
	}
	return string(found[1]), nil
}

// arenaProvider points Terraform at the sandbox and nowhere else.
func arenaProvider(sandbox string) string {
	return fmt.Sprintf(`terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

provider "aws" {
  region                      = "us-east-1"
  access_key                  = "test"
  secret_key                  = "test"
  skip_credentials_validation = true
  skip_metadata_api_check     = true
  skip_requesting_account_id  = true
  s3_use_path_style           = true

  endpoints {
    ec2 = %[1]q
    s3  = %[1]q
    sts = %[1]q
  }
}
`, sandbox)
}

// errArenaApply is Terraform refusing the design.
var errArenaApply = errors.New("the apply failed")

// arenaBuild applies a case in the sandbox and returns `terraform show -json` of
// what came up. cleanup destroys it again and is never nil.
func arenaBuild(sandbox, inside, mainTf string, needsInstance bool, out io.Writer, stage func(string)) (state []byte, cleanup func(), err error) {
	cleanup = func() {}
	if needsInstance {
		image, err := arenaImage(sandbox)
		if err != nil {
			return nil, cleanup, err
		}
		mainTf = arenaAMILine.ReplaceAllString(mainTf, `${1}"`+image+`"`)
	}

	dir, err := os.MkdirTemp("", "whiparc-arena-*")
	if err != nil {
		return nil, cleanup, err
	}
	// The folder is left in place if the destroy fails, since it holds the state.
	for file, content := range map[string]string{"provider.tf": arenaProvider(inside), "main.tf": mainTf} {
		if err := os.WriteFile(filepath.Join(dir, file), []byte(content), 0o600); err != nil {
			return nil, cleanup, err
		}
	}
	stage("plan")
	if err := arenaTerraform(dir, out, "init", "-input=false", "-no-color"); err != nil {
		_ = os.RemoveAll(dir) // nothing has been created yet
		return nil, cleanup, fmt.Errorf("terraform init failed: %w", err)
	}
	cleanup = func() {
		if err := arenaTerraform(dir, io.Discard, "destroy", "-auto-approve", "-input=false", "-no-color"); err != nil {
			printWarn("Cleanup failed. Run terraform destroy in %s", dir)
			return
		}
		_ = os.RemoveAll(dir)
	}
	stage("apply")
	if err := arenaTerraform(dir, out, "apply", "-auto-approve", "-input=false", "-no-color"); err != nil {
		// Terraform refused the files before creating anything: there is no
		// state, and destroy would only be refused the same way.
		if _, err := os.Stat(filepath.Join(dir, "terraform.tfstate")); errors.Is(err, os.ErrNotExist) {
			_ = os.RemoveAll(dir)
			cleanup = func() {}
		}
		return nil, cleanup, errArenaApply
	}
	var shown bytes.Buffer
	if err := arenaTerraform(dir, &shown, "show", "-json"); err != nil {
		return nil, cleanup, fmt.Errorf("terraform show: %w", err)
	}
	return shown.Bytes(), cleanup, nil
}

func arenaPlay(name string) error {
	login, err := arenaSession()
	if err != nil {
		return err
	}
	api := login.APIURL
	slug, err := arenaSlug(api, name)
	if err != nil {
		return err
	}
	var bundle struct {
		AttemptID     string `json:"attempt_id"`
		CanvasVersion int    `json:"canvas_version"`
		Case          struct {
			Num   int    `json:"num"`
			Title string `json:"title"`
		} `json:"case"`
		MainTf        string `json:"main_tf"`
		NeedsInstance bool   `json:"needs_instance"`
	}
	if _, err := arenaCall(http.MethodGet, api+"/api/arena/cases/"+url.PathEscape(slug)+"/bundle", login.Token, nil, &bundle); err != nil {
		return err
	}
	// Only now that the server will take this run.
	sandbox, inside, err := arenaSandbox()
	if err != nil {
		return err
	}
	printInfo("Case %02d: %s", bundle.Case.Num, bundle.Case.Title)
	state, cleanup, err := arenaBuild(sandbox, inside, bundle.MainTf, bundle.NeedsInstance, os.Stdout, func(string) {})
	defer cleanup()
	if errors.Is(err, errArenaApply) {
		return errors.New("the apply failed: fix the canvas on the website and run this again")
	}
	if err != nil {
		return err
	}

	var graded struct {
		Events []struct {
			Type string `json:"type"`
			Data struct {
				Label        string `json:"label"`
				Status       string `json:"status"`
				PointsGained int    `json:"points_gained"`
			} `json:"data"`
		} `json:"events"`
	}
	if _, err := arenaCall(http.MethodPost, api+"/api/arena/attempts/"+url.PathEscape(bundle.AttemptID)+"/local-results", login.Token,
		map[string]any{"canvas_version": bundle.CanvasVersion, "state": json.RawMessage(state)}, &graded); err != nil {
		return err
	}
	for _, event := range graded.Events {
		switch {
		case event.Type == "check" && event.Data.Status == "pass":
			printSuccess("%s", event.Data.Label)
		case event.Type == "check":
			printError("%s", event.Data.Label)
		case event.Type == "result" && event.Data.Status == "passed":
			printSuccess("CASE CLOSED +%d points", event.Data.PointsGained)
		case event.Type == "result":
			printWarn("The case is still open.")
		}
	}
	return nil
}
