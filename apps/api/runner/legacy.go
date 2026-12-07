package runner

// Before per-project workspaces, every run shared <root>/current and, for
// LocalStack, one S3 state object. At most those two states exist, and nothing
// in them says which project they belong to. They are therefore never assigned
// automatically: an operator reviews them with `api-server legacy-state` and
// adopts or dismisses each one. Adopting copies; legacy data is never moved or
// deleted.

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"time"
)

const (
	// LegacySourceLocal is the shared local state file, LegacySourceS3 the
	// shared object in the managed bucket.
	LegacySourceLocal = "local"
	LegacySourceS3    = "s3"

	legacyStateKey      = "terraform.tfstate"
	legacyResolvedFile  = "legacy-resolved.json"
	maxLegacyStateBytes = 32 << 20
)

// LegacySources lists every place legacy state can be.
var LegacySources = []string{LegacySourceLocal, LegacySourceS3}

// LocalStackURL is the endpoint holding the sandbox state bucket.
func LocalStackURL() string {
	if os.Getenv("IS_DOCKER") == "true" {
		return "http://localstack:4566"
	}
	return "http://localhost:4566"
}

// LegacyResource identifies one resource in a legacy state. Attributes other
// than the ID are left out, because they can hold secrets.
type LegacyResource struct {
	Address string
	ID      string
}

// LegacyState describes one legacy state.
type LegacyState struct {
	Source   string
	Location string
	// Problem is set when the state could not be read, so whether it holds
	// resources is unknown.
	Problem   string
	Serial    int
	Lineage   string
	Resources []LegacyResource

	raw []byte
}

// LegacyResolution records the operator's decision about a legacy state.
type LegacyResolution struct {
	Action    string    `json:"action"` // "adopted" or "dismissed"
	ProjectID string    `json:"projectId,omitempty"`
	Target    string    `json:"target,omitempty"`
	At        time.Time `json:"at"`
}

func legacyDir(root string) string { return filepath.Join(root, "current") }

// HasLegacyWorkspace reports whether this installation ever ran with the shared
// workspace. Installations that did not need no legacy checks at all.
func HasLegacyWorkspace() bool {
	root, err := WorkspaceRoot()
	return err == nil && fileExists(legacyDir(root))
}

// RemoveLegacySecrets deletes credential files that an interrupted run can have
// left in the shared workspace. Nothing else there is touched.
func RemoveLegacySecrets() (removed []string, err error) {
	root, err := WorkspaceRoot()
	if err != nil {
		return nil, err
	}
	var failures []error
	for _, name := range []string{"gcp-creds-temp.json", "ansible-ssh-key-temp.pem"} {
		file := filepath.Join(legacyDir(root), name)
		switch err := os.Remove(file); {
		case err == nil:
			removed = append(removed, file)
		case !os.IsNotExist(err):
			failures = append(failures, err)
		}
	}
	return removed, errors.Join(failures...)
}

func (s *LegacyState) parse(data []byte) error {
	var state struct {
		Version   int    `json:"version"`
		Serial    int    `json:"serial"`
		Lineage   string `json:"lineage"`
		Resources []struct {
			Module    string `json:"module"`
			Mode      string `json:"mode"`
			Type      string `json:"type"`
			Name      string `json:"name"`
			Instances []struct {
				Attributes map[string]interface{} `json:"attributes"`
			} `json:"instances"`
		} `json:"resources"`
	}
	if err := json.Unmarshal(data, &state); err != nil {
		return err
	}
	if state.Version == 0 {
		return fmt.Errorf("not a Terraform state file")
	}
	s.Serial, s.Lineage, s.raw = state.Serial, state.Lineage, data
	for _, r := range state.Resources {
		if r.Mode != "managed" {
			continue // data sources are not infrastructure to destroy
		}
		address := r.Type + "." + r.Name
		if r.Module != "" {
			address = r.Module + "." + address
		}
		for _, instance := range r.Instances {
			id, _ := instance.Attributes["id"].(string)
			s.Resources = append(s.Resources, LegacyResource{Address: address, ID: id})
		}
	}
	return nil
}

var legacyHTTP = &http.Client{Timeout: 5 * time.Second}

// getStateObject fetches an object from the managed bucket. found is false only
// when LocalStack answered that it does not exist.
func getStateObject(s3URL, key string) (data []byte, found bool, err error) {
	resp, err := legacyHTTP.Get(s3URL + "/" + managedStateBucket + "/" + key)
	if err != nil {
		return nil, false, err
	}
	defer resp.Body.Close()
	switch resp.StatusCode {
	case http.StatusOK:
		data, err = io.ReadAll(io.LimitReader(resp.Body, maxLegacyStateBytes))
		return data, err == nil, err
	case http.StatusNotFound:
		return nil, false, nil
	default:
		return nil, false, fmt.Errorf("unexpected status %s", resp.Status)
	}
}

// InspectLegacyState reads one legacy state. A state that does not exist has no
// resources and no Problem.
func InspectLegacyState(source, s3URL string) LegacyState {
	state := LegacyState{Source: source}
	var data []byte
	switch source {
	case LegacySourceLocal:
		root, err := WorkspaceRoot()
		if err != nil {
			state.Problem = err.Error()
			return state
		}
		state.Location = filepath.Join(legacyDir(root), "terraform", "terraform.tfstate")
		data, err = readInside(legacyDir(root), filepath.Join("terraform", "terraform.tfstate"))
		if err != nil {
			if !os.IsNotExist(err) {
				state.Problem = err.Error()
			}
			return state
		}
	case LegacySourceS3:
		state.Location = s3URL + "/" + managedStateBucket + "/" + legacyStateKey
		var err error
		data, _, err = getStateObject(s3URL, legacyStateKey)
		if err != nil {
			state.Problem = err.Error()
			return state
		}
	default:
		state.Problem = fmt.Sprintf("unknown source %q", source)
		return state
	}
	// Terraform leaves an empty file behind after moving local state elsewhere.
	if len(data) == 0 {
		return state
	}
	if err := state.parse(data); err != nil {
		state.Problem = err.Error()
	}
	return state
}

// LegacyResolutions returns the recorded decisions, keyed by source.
func LegacyResolutions() (map[string]LegacyResolution, error) {
	resolutions := map[string]LegacyResolution{}
	root, err := WorkspaceRoot()
	if err != nil {
		return nil, err
	}
	data, err := os.ReadFile(filepath.Join(root, legacyResolvedFile))
	if os.IsNotExist(err) {
		return resolutions, nil
	}
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal(data, &resolutions); err != nil {
		return nil, fmt.Errorf("failed to read %s: %w", legacyResolvedFile, err)
	}
	return resolutions, nil
}

func recordLegacyResolution(source string, resolution LegacyResolution) error {
	resolutions, err := LegacyResolutions()
	if err != nil {
		return err
	}
	root, err := WorkspaceRoot()
	if err != nil {
		return err
	}
	resolutions[source] = resolution
	data, err := json.MarshalIndent(resolutions, "", "  ")
	if err != nil {
		return err
	}
	if err := os.MkdirAll(root, 0o755); err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(root, legacyResolvedFile), data, 0600)
}

// UnresolvedLegacyStates returns the legacy states that still need a decision:
// those with resources, and those that could not be read.
func UnresolvedLegacyStates(s3URL string) ([]LegacyState, error) {
	if !HasLegacyWorkspace() {
		return nil, nil
	}
	resolutions, err := LegacyResolutions()
	if err != nil {
		return nil, err
	}
	var unresolved []LegacyState
	for _, source := range LegacySources {
		if _, done := resolutions[source]; done {
			continue
		}
		state := InspectLegacyState(source, s3URL)
		if state.Problem != "" || len(state.Resources) > 0 {
			unresolved = append(unresolved, state)
		}
	}
	return unresolved, nil
}

// hasState reports whether a target workspace holds a configuration or state.
func (w workspace) hasState() bool {
	if w.appliedState() != "" || fileExists(filepath.Join(w.terraformDir(), "main.tf")) {
		return true
	}
	info, err := os.Stat(filepath.Join(w.terraformDir(), "terraform.tfstate"))
	return err == nil && info.Size() > 0
}

// ProjectHasState reports whether a project has its own Terraform configuration
// or state for either target.
func ProjectHasState(projectID string) bool {
	ws, err := newWorkspace(projectID, targetSandbox)
	return err == nil && (ws.hasState() || ws.sibling(targetLive).hasState())
}

// AdoptRequest assigns one legacy state to a project.
type AdoptRequest struct {
	Source    string
	ProjectID string
	Target    string // "sandbox" or "live"
	// ConfigBelongsToProject says the last run that wrote the shared
	// configuration was this project's. The shared files can otherwise be
	// another project's, since plan overwrote them too.
	ConfigBelongsToProject bool
}

// AdoptResult reports what an adoption copied.
type AdoptResult struct {
	Destination  string
	ConfigCopied bool
}

// AdoptLegacyState copies a legacy state into a project's workspace. It refuses
// to overwrite anything the project already has.
func AdoptLegacyState(req AdoptRequest, s3URL string) (AdoptResult, error) {
	var result AdoptResult
	if req.Target != targetSandbox && req.Target != targetLive {
		return result, fmt.Errorf("target must be %q or %q", targetSandbox, targetLive)
	}
	ws, err := newWorkspace(req.ProjectID, req.Target)
	if err != nil {
		return result, err
	}
	resolutions, err := LegacyResolutions()
	if err != nil {
		return result, err
	}
	if previous, done := resolutions[req.Source]; done {
		return result, fmt.Errorf("the %s state was already %s", req.Source, previous.Action)
	}
	state := InspectLegacyState(req.Source, s3URL)
	if state.Problem != "" {
		return result, fmt.Errorf("cannot read the %s state: %s", req.Source, state.Problem)
	}
	if len(state.Resources) == 0 {
		return result, fmt.Errorf("the %s state has no resources", req.Source)
	}
	if ws.hasState() {
		return result, fmt.Errorf("project %s already has %s state in %s; refusing to overwrite it", req.ProjectID, req.Target, ws.dir)
	}

	root, err := WorkspaceRoot()
	if err != nil {
		return result, err
	}
	tfDir := ws.terraformDir()
	// The workspace may already belong to the runner account, so everything is
	// written through a confined directory.
	if err := os.MkdirAll(ws.dir, 0o755); err != nil {
		return result, err
	}
	files, err := ws.files()
	if err != nil {
		return result, err
	}
	defer files.Close()
	if err := files.mkdirAll("terraform"); err != nil {
		return result, err
	}

	// A sandbox state stays in S3 under the project's own key. In every other
	// case it becomes a local state file.
	location := stateInLocal
	if req.Source == LegacySourceS3 && req.Target == targetSandbox {
		location = stateInS3
		if err := copyStateObject(s3URL, legacyStateKey, ProjectStateKey(req.ProjectID)); err != nil {
			return result, err
		}
		result.Destination = "s3://" + managedStateBucket + "/" + ProjectStateKey(req.ProjectID)
	} else {
		result.Destination = filepath.Join(tfDir, "terraform.tfstate")
		if err := files.writeFile(filepath.Join("terraform", "terraform.tfstate"), state.raw, 0o600); err != nil {
			return result, err
		}
	}

	// The adopted resources are in LocalStack's default account. This is set
	// before the project can be seen as having an applied configuration.
	if req.Target == targetSandbox {
		if err := files.writeFile(defaultAccountMarker, nil, 0o600); err != nil {
			return result, err
		}
	}

	legacy := legacyDir(root)
	copyIfPresent := func(name string) error {
		data, err := readInside(legacy, filepath.Join("terraform", name))
		if errors.Is(err, fs.ErrNotExist) {
			return nil
		}
		if err != nil {
			return err
		}
		return files.writeFile(filepath.Join("terraform", name), data, 0o600)
	}
	if err := copyIfPresent(".terraform.lock.hcl"); err != nil {
		return result, err
	}
	// The configuration is copied only if it is this project's and its backend
	// matches where the state now is.
	legacyTfDir := filepath.Join(legacy, "terraform")
	legacyMainTf := filepath.Join(legacyTfDir, "main.tf")
	if req.ConfigBelongsToProject && fileExists(legacyMainTf) && usesManagedBucket(legacy, filepath.Join("terraform", "main.tf")) == (location == stateInS3) {
		entries, err := os.ReadDir(legacyTfDir)
		if err != nil {
			return result, err
		}
		for _, entry := range entries {
			if !entry.IsDir() && isTerraformConfig(entry.Name()) {
				if err := copyIfPresent(entry.Name()); err != nil {
					return result, err
				}
			}
		}
		result.ConfigCopied = true
	}

	if err := ws.markApplied(location); err != nil {
		return result, err
	}
	return result, recordLegacyResolution(req.Source, LegacyResolution{
		Action: "adopted", ProjectID: req.ProjectID, Target: req.Target, At: time.Now().UTC(),
	})
}

// DismissLegacyState records that a legacy state is deliberately left
// unassigned.
func DismissLegacyState(source string) error {
	if source != LegacySourceLocal && source != LegacySourceS3 {
		return fmt.Errorf("source must be %q or %q", LegacySourceLocal, LegacySourceS3)
	}
	resolutions, err := LegacyResolutions()
	if err != nil {
		return err
	}
	if previous, done := resolutions[source]; done {
		return fmt.Errorf("the %s state was already %s", source, previous.Action)
	}
	return recordLegacyResolution(source, LegacyResolution{Action: "dismissed", At: time.Now().UTC()})
}

// copyStateObject copies one state object to a key that must not exist yet,
// using S3's server-side copy.
func copyStateObject(s3URL, from, to string) error {
	_, found, err := getStateObject(s3URL, to)
	if err != nil {
		return fmt.Errorf("cannot check the destination state object: %w", err)
	}
	if found {
		return fmt.Errorf("s3://%s/%s already exists; refusing to overwrite it", managedStateBucket, to)
	}
	req, err := http.NewRequest(http.MethodPut, s3URL+"/"+managedStateBucket+"/"+to, nil)
	if err != nil {
		return err
	}
	req.Header.Set("x-amz-copy-source", "/"+managedStateBucket+"/"+from)
	resp, err := legacyHTTP.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("copying the state object failed: %s", resp.Status)
	}
	return nil
}
