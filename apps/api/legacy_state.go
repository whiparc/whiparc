package main

// Operator side of the migration from the old shared runner workspace (see
// runner/legacy.go). The runner package owns the files and state; this file adds
// what needs the database: evidence about who owns a legacy state, the
// `legacy-state` subcommand, and the guard that stops runs which could lose or
// duplicate legacy resources.

import (
	"database/sql"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"log"
	"sort"
	"strings"
	"time"

	"api/runner"
)

// legacyStateURL is a variable so tests can point it at a fake S3.
var legacyStateURL = runner.LocalStackURL

func canvasHasTerraform(canvasJSON string) bool {
	var canvas struct {
		Nodes []struct {
			Data struct {
				Tech string `json:"tech"`
			} `json:"data"`
		} `json:"nodes"`
	}
	if err := json.Unmarshal([]byte(canvasJSON), &canvas); err != nil {
		return false
	}
	for _, n := range canvas.Nodes {
		if n.Data.Tech == "Terraform" {
			return true
		}
	}
	return false
}

// hasEarlierTerraformApply reports whether a project may own resources from
// before per-project state. Rows without a run type predate that column and
// are counted.
func hasEarlierTerraformApply(projectID string) (bool, error) {
	rows, err := db.Query("SELECT canvas FROM pipeline_runs WHERE project_id = ? AND (run_type = 'apply' OR run_type IS NULL)", projectID)
	if err != nil {
		return false, err
	}
	defer rows.Close()
	for rows.Next() {
		var canvas string
		if err := rows.Scan(&canvas); err != nil {
			return false, err
		}
		if canvasHasTerraform(canvas) {
			return true, nil
		}
	}
	return false, rows.Err()
}

// legacyStateBlock returns why a Terraform deploy or destroy must not run yet,
// or "". It applies to a project that has applied Terraform before, has no state
// of its own, and may therefore own resources in a legacy state nobody has
// adopted or dismissed. Running it would report a destroy that destroyed
// nothing, or create duplicates and then block the adoption.
func legacyStateBlock(projectID, canvasJSON string) (string, error) {
	if !runner.HasLegacyWorkspace() || runner.ProjectHasState(projectID) {
		return "", nil
	}
	applied, err := hasEarlierTerraformApply(projectID)
	if err != nil || !applied {
		return "", err
	}
	unresolved, err := runner.UnresolvedLegacyStates(legacyStateURL())
	if err != nil {
		return "", err
	}
	var sources []string
	for _, state := range unresolved {
		// An unreadable sandbox state cannot matter to a live run, and a live
		// installation may not run LocalStack at all.
		if state.Problem != "" && state.Source == runner.LegacySourceS3 && !runner.IsSandbox(canvasJSON) {
			continue
		}
		sources = append(sources, state.Source)
	}
	if len(sources) == 0 {
		return "", nil
	}
	return fmt.Sprintf("This project may own resources recorded in Terraform state from before each project had its own state (unresolved: %s). "+
		"To avoid losing or duplicating them, an administrator must first run `api-server legacy-state report`, then adopt or dismiss each state.",
		strings.Join(sources, ", ")), nil
}

// startupLegacyStateCheck removes leftover credentials from the old shared
// workspace and tells the operator if there is state to migrate.
func startupLegacyStateCheck() {
	removed, err := runner.RemoveLegacySecrets()
	for _, file := range removed {
		log.Printf("[RUNNER] Removed a leftover credential file: %s\n", file)
	}
	if err != nil {
		log.Printf("[RUNNER] WARNING: could not remove leftover credential files: %v\n", err)
	}
	unresolved, err := runner.UnresolvedLegacyStates(legacyStateURL())
	if err != nil {
		log.Printf("[RUNNER] WARNING: could not check for legacy Terraform state: %v\n", err)
		return
	}
	for _, state := range unresolved {
		if len(state.Resources) > 0 {
			log.Printf("[RUNNER] WARNING: the old shared %s state still has %d resource(s). Run `api-server legacy-state report`, then adopt or dismiss it.\n", state.Source, len(state.Resources))
		}
	}
}

type legacyRun struct {
	ID        string
	ProjectID string
	RunType   string // "" for rows older than the column
	Status    string
	CreatedAt time.Time
}

// legacyEvidence is what the run history says about who owns a legacy state.
type legacyEvidence struct {
	// CreatedBy and ModifiedBy map a resource ID to the projects whose logs
	// show them creating or modifying it. Lines that only refresh a resource are
	// ignored: any project's run refreshed whatever the shared state held.
	CreatedBy  map[string][]string
	ModifiedBy map[string][]string
	// LatestApply is the newest Terraform apply, and LatestConfigWriter the
	// newest run that wrote the shared configuration (apply or plan).
	LatestApply        *legacyRun
	LatestConfigWriter *legacyRun
}

func appendUnique(list []string, value string) []string {
	for _, existing := range list {
		if existing == value {
			return list
		}
	}
	return append(list, value)
}

func gatherLegacyEvidence(resources []runner.LegacyResource) (legacyEvidence, error) {
	evidence := legacyEvidence{CreatedBy: map[string][]string{}, ModifiedBy: map[string][]string{}}
	rows, err := db.Query("SELECT id, project_id, run_type, status, canvas, logs, created_at FROM pipeline_runs WHERE project_id IS NOT NULL ORDER BY created_at DESC")
	if err != nil {
		return evidence, err
	}
	defer rows.Close()
	for rows.Next() {
		var run legacyRun
		var runType sql.NullString
		var createdAt sql.NullTime
		var canvas, logs string
		if err := rows.Scan(&run.ID, &run.ProjectID, &runType, &run.Status, &canvas, &logs, &createdAt); err != nil {
			return evidence, err
		}
		run.RunType, run.CreatedAt = runType.String, createdAt.Time

		if canvasHasTerraform(canvas) {
			current := run
			if evidence.LatestApply == nil && (run.RunType == "apply" || run.RunType == "") {
				evidence.LatestApply = &current
			}
			if evidence.LatestConfigWriter == nil && run.RunType != "destroy" {
				evidence.LatestConfigWriter = &current
			}
		}

		for _, line := range strings.Split(logs, "\n") {
			var found map[string][]string
			switch {
			case strings.Contains(line, "Creation complete after"):
				found = evidence.CreatedBy
			case strings.Contains(line, "Modifications complete after"):
				found = evidence.ModifiedBy
			default:
				continue
			}
			for _, r := range resources {
				if r.ID != "" && strings.Contains(line, "[id="+r.ID+"]") {
					found[r.ID] = appendUnique(found[r.ID], run.ProjectID)
				}
			}
		}
	}
	return evidence, rows.Err()
}

func projectLabel(projectID string) string {
	var name string
	if err := db.QueryRow("SELECT name FROM projects WHERE id = ?", projectID).Scan(&name); err != nil {
		return projectID + " (deleted project)"
	}
	return fmt.Sprintf("%s (%q)", projectID, name)
}

func describeLegacyRun(run *legacyRun) string {
	if run == nil {
		return "none found"
	}
	runType := run.RunType
	if runType == "" {
		runType = "unknown type"
	}
	return fmt.Sprintf("%s, %s %s at %s, run %s", projectLabel(run.ProjectID), runType, run.Status, run.CreatedAt.UTC().Format(time.RFC3339), run.ID)
}

func reportLegacyState(out io.Writer) error {
	if !runner.HasLegacyWorkspace() {
		fmt.Fprintln(out, "No shared workspace from an earlier version was found. There is nothing to migrate.")
		return nil
	}
	resolutions, err := runner.LegacyResolutions()
	if err != nil {
		return err
	}
	for _, source := range runner.LegacySources {
		state := runner.InspectLegacyState(source, legacyStateURL())
		fmt.Fprintf(out, "\n== %s state: %s\n", source, state.Location)
		if done, ok := resolutions[source]; ok {
			fmt.Fprintf(out, "Already %s %s %s\n", done.Action, done.ProjectID, done.Target)
			continue
		}
		if state.Problem != "" {
			fmt.Fprintf(out, "Could not be read: %s\n", state.Problem)
			continue
		}
		if len(state.Resources) == 0 {
			fmt.Fprintln(out, "No resources. Nothing to migrate.")
			continue
		}

		evidence, err := gatherLegacyEvidence(state.Resources)
		if err != nil {
			return err
		}
		fmt.Fprintf(out, "Serial %d, lineage %s, %d resource(s):\n", state.Serial, state.Lineage, len(state.Resources))
		created := map[string]int{}
		for _, r := range state.Resources {
			fmt.Fprintf(out, "  %s  id=%s\n", r.Address, r.ID)
			for _, projectID := range evidence.CreatedBy[r.ID] {
				created[projectID]++
				fmt.Fprintf(out, "      created by  %s\n", projectLabel(projectID))
			}
			for _, projectID := range evidence.ModifiedBy[r.ID] {
				fmt.Fprintf(out, "      modified by %s\n", projectLabel(projectID))
			}
		}

		candidates := make([]string, 0, len(created))
		for projectID := range created {
			candidates = append(candidates, projectID)
		}
		sort.Slice(candidates, func(i, j int) bool {
			if created[candidates[i]] != created[candidates[j]] {
				return created[candidates[i]] > created[candidates[j]]
			}
			return candidates[i] < candidates[j]
		})
		fmt.Fprintln(out, "Evidence (stored logs are truncated, so missing evidence proves nothing):")
		for _, projectID := range candidates {
			fmt.Fprintf(out, "  %s created %d of these resources\n", projectLabel(projectID), created[projectID])
		}
		fmt.Fprintf(out, "  Latest Terraform apply:           %s\n", describeLegacyRun(evidence.LatestApply))
		fmt.Fprintf(out, "  Latest write of the shared files: %s\n", describeLegacyRun(evidence.LatestConfigWriter))
	}
	fmt.Fprintln(out, "\nAssign a state:   api-server legacy-state adopt --source local|s3 --project <id> --target sandbox|live")
	fmt.Fprintln(out, "Leave unassigned: api-server legacy-state dismiss --source local|s3")
	fmt.Fprintln(out, "Adopting copies the state. Nothing in the shared workspace is moved or deleted.")
	return nil
}

func adoptLegacyState(out io.Writer, source, projectID, target string) error {
	var name string
	if err := db.QueryRow("SELECT name FROM projects WHERE id = ?", projectID).Scan(&name); err == sql.ErrNoRows {
		return fmt.Errorf("project %q does not exist", projectID)
	} else if err != nil {
		return err
	}
	evidence, err := gatherLegacyEvidence(nil)
	if err != nil {
		return err
	}
	result, err := runner.AdoptLegacyState(runner.AdoptRequest{
		Source:                 source,
		ProjectID:              projectID,
		Target:                 target,
		ConfigBelongsToProject: evidence.LatestConfigWriter != nil && evidence.LatestConfigWriter.ProjectID == projectID,
	}, legacyStateURL())
	if err != nil {
		return err
	}
	fmt.Fprintf(out, "Copied the %s state to %s for project %s (%q), %s target.\n", source, result.Destination, projectID, name, target)
	if result.ConfigCopied {
		fmt.Fprintln(out, "The matching Terraform configuration was copied too, so Destroy works for this project.")
	} else {
		fmt.Fprintln(out, "The shared Terraform configuration was not copied: it cannot be shown to belong to this project and state.")
		fmt.Fprintln(out, "In the workspace, run Plan and review it, then Deploy once, before using Destroy.")
	}
	return nil
}

const legacyStateUsage = "usage: api-server legacy-state report | adopt --source local|s3 --project <id> --target sandbox|live | dismiss --source local|s3"

// runLegacyStateCommand implements `api-server legacy-state ...` and returns the
// process exit code.
func runLegacyStateCommand(args []string, out io.Writer) int {
	if len(args) == 0 {
		fmt.Fprintln(out, legacyStateUsage)
		return 2
	}
	flags := flag.NewFlagSet("legacy-state "+args[0], flag.ContinueOnError)
	flags.SetOutput(out)
	source := flags.String("source", "", "local or s3")
	projectID := flags.String("project", "", "project ID")
	target := flags.String("target", "", "sandbox or live")
	if err := flags.Parse(args[1:]); err != nil {
		return 2
	}

	var err error
	switch args[0] {
	case "report":
		err = reportLegacyState(out)
	case "adopt":
		err = adoptLegacyState(out, *source, *projectID, *target)
	case "dismiss":
		if err = runner.DismissLegacyState(*source); err == nil {
			fmt.Fprintf(out, "Recorded: the %s state stays unassigned. Its data was not changed.\n", *source)
		}
	default:
		fmt.Fprintln(out, legacyStateUsage)
		return 2
	}
	if err != nil {
		fmt.Fprintf(out, "Error: %v\n", err)
		return 1
	}
	return 0
}
