package main

import (
	"bytes"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"gopkg.in/yaml.v3"
)

// The arena-import subcommand loads case folders into arena_cases. A folder's
// name is the case's slug:
//
//	the-pipeline-is-on-fire/
//	  case.yaml
//	  seed.canvas.json   the canvas the player starts from: {"nodes": [], "edges": []}
//	  checks.yaml        the acceptance checks; a case without them cannot be played
//
// case.yaml:
//
//	num: 7                     # position in the Top 15
//	title: The Pipeline Is On Fire
//	category: CI/CD            # Terraform, Kubernetes, Networking, CI/CD, Ansible, Security
//	difficulty: Hard           # Easy, Medium, Hard
//	points: 500                # optional; defaults by difficulty
//	status: draft              # draft (default), live, retired
//	hosted_free: false
//	sandbox_needs: [ec2, s3]
//	intro: {branch: "07", cycle: "03:00", status: ..., transmission: ..., brief: ...}
//	workspace:
//	  scenario: ...
//	  criteria: [{label: ...}]
//	  incident_log: [{text: ..., error: true}]
//	rules:
//	  locked_nodes: [node ids from seed.canvas.json]
//	  allowed_node_types: [...]
//
// checks.yaml, whose rules are read by the check engine (apps/checkd):
//
//	checks:
//	  - id: ssh
//	    label: SSH is closed to the internet
//	    kind: policy           # graph, policy (both on Validate) or live (on Run)
//	    rules:
//	      - {rule: no_public_port, port: 22}
//
// Unknown keys are refused. A case with checks needs a seed canvas the Arena
// can read (arena_canvas.go), and CHECKD_ADDR so the engine can load them.

const arenaImportUsage = "usage: arena-import <case folder, or a folder of case folders>"

const (
	arenaCaseFileName   = "case.yaml"
	arenaCanvasFileName = "seed.canvas.json"
	arenaChecksFileName = "checks.yaml"
)

var arenaSlugPattern = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)

var arenaCategories = []string{"Terraform", "Kubernetes", "Networking", "CI/CD", "Ansible", "Security"}

var arenaDefaultPoints = map[string]int{"Easy": 100, "Medium": 250, "Hard": 500}

type arenaCaseYAML struct {
	Num          int            `yaml:"num"`
	Title        string         `yaml:"title"`
	Category     string         `yaml:"category"`
	Difficulty   string         `yaml:"difficulty"`
	Points       int            `yaml:"points"`
	Status       string         `yaml:"status"`
	HostedFree   bool           `yaml:"hosted_free"`
	SandboxNeeds []string       `yaml:"sandbox_needs"`
	Intro        arenaIntro     `yaml:"intro"`
	Workspace    arenaWorkspace `yaml:"workspace"`
	Rules        arenaRules     `yaml:"rules"`
}

// arenaCaseFile is one validated case folder.
type arenaCaseFile struct {
	arenaCaseYAML
	Slug       string
	Checks     []arenaCheck
	Hints      *arenaHints
	SeedCanvas json.RawMessage
	Hash       string
}

type arenaImportResult struct {
	Slug    string
	Version int
	Action  string // added, updated, settings updated, unchanged
}

func runArenaImportCommand(args []string, out io.Writer) int {
	if len(args) != 1 || strings.HasPrefix(args[0], "-") {
		fmt.Fprintln(out, arenaImportUsage)
		return 2
	}
	if arenaChecker == nil {
		if err := initArenaChecker(); err != nil {
			fmt.Fprintf(out, "Error: %v\nNothing was imported.\n", err)
			return 1
		}
	}
	cases, err := loadArenaCaseFolders(args[0])
	if err != nil {
		fmt.Fprintf(out, "Error: %v\nNothing was imported.\n", err)
		return 1
	}
	results, err := importArenaCases(cases)
	if err != nil {
		fmt.Fprintf(out, "Error: %v\nNothing was imported.\n", err)
		return 1
	}
	for _, r := range results {
		fmt.Fprintf(out, "%-16s %s (version %d)\n", r.Action, r.Slug, r.Version)
	}
	for _, c := range cases {
		if c.Status == arenaStatusLive && len(c.Checks) == 0 {
			fmt.Fprintf(out, "Note: %s is live but has no %s, so it cannot be played.\n", c.Slug, arenaChecksFileName)
		}
	}
	return 0
}

// loadArenaCaseFolders reads root as a single case folder when it holds a
// case.yaml, and otherwise reads every folder inside it. All cases are checked
// before anything is written.
func loadArenaCaseFolders(root string) ([]arenaCaseFile, error) {
	root, err := filepath.Abs(root)
	if err != nil {
		return nil, err
	}
	dirs := []string{root}
	if _, err := os.Stat(filepath.Join(root, arenaCaseFileName)); errors.Is(err, fs.ErrNotExist) {
		entries, err := os.ReadDir(root)
		if err != nil {
			return nil, err
		}
		dirs = nil
		for _, e := range entries {
			if e.IsDir() && !strings.HasPrefix(e.Name(), ".") {
				dirs = append(dirs, filepath.Join(root, e.Name()))
			}
		}
	}
	if len(dirs) == 0 {
		return nil, fmt.Errorf("no case folders in %s", root)
	}

	cases := make([]arenaCaseFile, 0, len(dirs))
	for _, dir := range dirs {
		c, err := loadArenaCaseFolder(dir)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", filepath.Base(dir), err)
		}
		cases = append(cases, c)
	}
	return cases, nil
}

func loadArenaCaseFolder(dir string) (arenaCaseFile, error) {
	c := arenaCaseFile{Slug: filepath.Base(dir)}
	if !arenaSlugPattern.MatchString(c.Slug) {
		return c, errors.New("the folder name is the slug: use lower-case letters, digits and single hyphens")
	}
	raw, err := os.ReadFile(filepath.Join(dir, arenaCaseFileName))
	if err != nil {
		return c, err
	}
	dec := yaml.NewDecoder(bytes.NewReader(raw))
	dec.KnownFields(true)
	if err := dec.Decode(&c.arenaCaseYAML); err != nil {
		return c, fmt.Errorf("%s: %w", arenaCaseFileName, err)
	}
	if err := dec.Decode(new(any)); err != io.EOF {
		return c, fmt.Errorf("%s: only one YAML document is allowed", arenaCaseFileName)
	}

	canvas, nodeIDs, err := readArenaSeedCanvas(filepath.Join(dir, arenaCanvasFileName))
	if err != nil {
		return c, err
	}
	c.SeedCanvas = canvas

	if err := c.normalize(nodeIDs); err != nil {
		return c, fmt.Errorf("%s: %w", arenaCaseFileName, err)
	}
	if c.Checks, err = readArenaChecks(filepath.Join(dir, arenaChecksFileName)); err != nil {
		return c, fmt.Errorf("%s: %w", arenaChecksFileName, err)
	}
	if len(c.Checks) > 0 {
		if err := c.checkPlayable(); err != nil {
			return c, err
		}
	}
	if c.Hints, err = readArenaHints(filepath.Join(dir, arenaHintsFileName)); err != nil {
		return c, fmt.Errorf("%s: %w", arenaHintsFileName, err)
	}
	c.Hash, err = c.contentHash()
	return c, err
}

// readArenaChecks reads checks.yaml. A case may have none.
func readArenaChecks(path string) ([]arenaCheck, error) {
	raw, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var file struct {
		Checks []arenaCheck `yaml:"checks"`
	}
	dec := yaml.NewDecoder(bytes.NewReader(raw))
	dec.KnownFields(true)
	if err := dec.Decode(&file); err != nil {
		return nil, err
	}
	if err := dec.Decode(new(any)); err != io.EOF {
		return nil, errors.New("only one YAML document is allowed")
	}
	if len(file.Checks) == 0 {
		return nil, errors.New("there are no checks in it")
	}
	return file.Checks, nil
}

// checkPlayable holds a case with checks to what an attempt needs: a seed the
// Arena can read and compile, and checks the engine can load.
func (c *arenaCaseFile) checkPlayable() error {
	seed, err := parseArenaCanvas(c.SeedCanvas)
	if err == nil {
		_, err = compileArenaCanvas(seed)
	}
	if err != nil {
		return fmt.Errorf("%s: %w", arenaCanvasFileName, err)
	}
	for _, t := range c.Rules.AllowedNodeTypes {
		if _, ok := arenaResourceTypes[t]; !ok {
			return fmt.Errorf("%s: rules.allowed_node_types: %q is not a node the Arena has", arenaCaseFileName, t)
		}
	}
	if err := loadArenaChecks(c.Slug, c.Checks); err != nil {
		return fmt.Errorf("%s: %w", arenaChecksFileName, err)
	}
	return nil
}

// readArenaSeedCanvas returns the canvas with sorted keys and no insignificant
// whitespace, so reformatting the file does not count as a new version.
func readArenaSeedCanvas(path string) (json.RawMessage, map[string]bool, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, nil, err
	}
	fail := func(msg string) (json.RawMessage, map[string]bool, error) {
		return nil, nil, fmt.Errorf("%s: %s", arenaCanvasFileName, msg)
	}

	var canvas map[string]any
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber() // keep large numbers exactly as written
	if err := dec.Decode(&canvas); err != nil {
		return fail(err.Error())
	}
	if _, err := dec.Token(); err != io.EOF {
		return fail("unexpected data after the canvas object")
	}
	nodes, ok := canvas["nodes"].([]any)
	if !ok {
		return fail(`"nodes" must be an array`)
	}
	if _, ok := canvas["edges"].([]any); !ok {
		return fail(`"edges" must be an array`)
	}

	ids := map[string]bool{}
	for i, n := range nodes {
		node, _ := n.(map[string]any)
		id, _ := node["id"].(string)
		if id == "" {
			return fail(fmt.Sprintf("node %d has no id", i))
		}
		if ids[id] {
			return fail(fmt.Sprintf("duplicate node id %q", id))
		}
		ids[id] = true
	}

	out, err := json.Marshal(canvas)
	if err != nil {
		return fail(err.Error())
	}
	return out, ids, nil
}

func orEmpty[T any](s []T) []T {
	if s == nil {
		return []T{}
	}
	return s
}

// normalize validates the parsed case.yaml and fills in its defaults. A draft
// may be unfinished; a live case must have what the screens show.
func (c *arenaCaseFile) normalize(nodeIDs map[string]bool) error {
	c.Title = strings.TrimSpace(c.Title)
	switch {
	case c.Num < 1:
		return errors.New("num must be 1 or more")
	case c.Title == "":
		return errors.New("title is required")
	case !slices.Contains(arenaCategories, c.Category):
		return fmt.Errorf("category must be one of %s", strings.Join(arenaCategories, ", "))
	case arenaDefaultPoints[c.Difficulty] == 0:
		return errors.New("difficulty must be Easy, Medium or Hard")
	case c.Points < 0:
		return errors.New("points cannot be negative")
	}
	if c.Points == 0 {
		c.Points = arenaDefaultPoints[c.Difficulty]
	}
	if c.Status == "" {
		c.Status = arenaStatusDraft
	}
	if c.Status != arenaStatusDraft && c.Status != arenaStatusLive && c.Status != arenaStatusRetired {
		return errors.New("status must be draft, live or retired")
	}

	c.SandboxNeeds = orEmpty(c.SandboxNeeds)
	c.Workspace.Criteria = orEmpty(c.Workspace.Criteria)
	c.Workspace.IncidentLog = orEmpty(c.Workspace.IncidentLog)
	c.Rules.LockedNodes = orEmpty(c.Rules.LockedNodes)
	c.Rules.AllowedNodeTypes = orEmpty(c.Rules.AllowedNodeTypes)

	for _, id := range c.Rules.LockedNodes {
		if !nodeIDs[id] {
			return fmt.Errorf("rules.locked_nodes: %q is not a node in %s", id, arenaCanvasFileName)
		}
	}
	if c.Status == arenaStatusLive {
		switch {
		case strings.TrimSpace(c.Intro.Brief) == "":
			return errors.New("a live case needs intro.brief")
		case strings.TrimSpace(c.Workspace.Scenario) == "":
			return errors.New("a live case needs workspace.scenario")
		case len(c.Workspace.Criteria) == 0:
			return errors.New("a live case needs at least one workspace criterion")
		}
	}
	return nil
}

// contentHash covers what a player plays. status and hosted_free are publishing
// settings: changing them does not make a new version of the case.
func (c *arenaCaseFile) contentHash() (string, error) {
	content := c.arenaCaseYAML
	content.Status, content.HostedFree = "", false
	raw, err := json.Marshal(struct {
		Case       arenaCaseYAML
		SeedCanvas json.RawMessage
		// Left out when empty, so a case without checks keeps its hash.
		Checks []arenaCheck `json:",omitempty"`
		Hints  *arenaHints  `json:",omitempty"`
	}{content, c.SeedCanvas, c.Checks, c.Hints})
	if err != nil {
		return "", err
	}
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:]), nil
}

// importArenaCases writes the cases in one transaction: all of them or none.
// Cases already stored but absent from the folders are left alone; retire one
// by importing it with status: retired.
func importArenaCases(cases []arenaCaseFile) ([]arenaImportResult, error) {
	tx, err := db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }() // no-op after Commit

	results := make([]arenaImportResult, 0, len(cases))
	for _, c := range cases {
		r, err := upsertArenaCase(tx, c)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", c.Slug, err)
		}
		results = append(results, r)
	}

	// Checked on the final state, so two cases can swap numbers in one import.
	var num int
	err = tx.QueryRow(
		"SELECT num FROM arena_cases WHERE status <> ? GROUP BY num HAVING COUNT(*) > 1 ORDER BY num LIMIT 1",
		arenaStatusRetired,
	).Scan(&num)
	if err == nil {
		return nil, fmt.Errorf("two cases that are not retired would have num %d", num)
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	return results, tx.Commit()
}

func upsertArenaCase(tx *dbTx, c arenaCaseFile) (arenaImportResult, error) {
	result := arenaImportResult{Slug: c.Slug}

	var version int
	var hash, status string
	var hostedFree bool
	err := tx.QueryRow("SELECT version, content_hash, status, hosted_free FROM arena_cases WHERE slug = ?", c.Slug).
		Scan(&version, &hash, &status, &hostedFree)
	isNew := errors.Is(err, sql.ErrNoRows)
	if err != nil && !isNew {
		return result, err
	}

	var columns [6]string
	for i, v := range []any{c.SandboxNeeds, c.Intro, c.Workspace, c.Rules, orEmpty(c.Checks), c.Hints} {
		raw, err := json.Marshal(v)
		if err != nil {
			return result, err
		}
		columns[i] = string(raw)
	}
	needs, intro, workspace, rules, checks, hints := columns[0], columns[1], columns[2], columns[3], columns[4], columns[5]

	switch {
	case isNew:
		result.Action, result.Version = "added", 1
		_, err = tx.Exec(
			`INSERT INTO arena_cases (id, slug, num, title, category, difficulty, points, version, content_hash,
			   status, hosted_free, sandbox_needs, intro_json, workspace_json, seed_canvas_json, rules_json, checks_json, hints_json)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			"case_"+generateUUID(), c.Slug, c.Num, c.Title, c.Category, c.Difficulty, c.Points, result.Version, c.Hash,
			c.Status, c.HostedFree, needs, intro, workspace, string(c.SeedCanvas), rules, checks, hints)
	case hash != c.Hash:
		result.Action, result.Version = "updated", version+1
		_, err = tx.Exec(
			`UPDATE arena_cases SET num = ?, title = ?, category = ?, difficulty = ?, points = ?, version = ?,
			   content_hash = ?, status = ?, hosted_free = ?, sandbox_needs = ?, intro_json = ?, workspace_json = ?,
			   seed_canvas_json = ?, rules_json = ?, checks_json = ?, hints_json = ?, updated_at = CURRENT_TIMESTAMP
			 WHERE slug = ?`,
			c.Num, c.Title, c.Category, c.Difficulty, c.Points, result.Version, c.Hash, c.Status, c.HostedFree,
			needs, intro, workspace, string(c.SeedCanvas), rules, checks, hints, c.Slug)
	case status != c.Status || hostedFree != c.HostedFree:
		result.Action, result.Version = "settings updated", version
		_, err = tx.Exec(
			"UPDATE arena_cases SET status = ?, hosted_free = ?, updated_at = CURRENT_TIMESTAMP WHERE slug = ?",
			c.Status, c.HostedFree, c.Slug)
	default:
		result.Action, result.Version, err = "unchanged", version, nil
	}
	return result, err
}
