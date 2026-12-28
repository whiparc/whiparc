package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"math/rand/v2"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"sync"
	"syscall"
	"time"

	pb "api/checkspb"
	"api/runner"
)

// The run worker takes queued Runs one at a time, applies the case in the
// sandbox, has the check engine grade what came up and writes the outcome. It
// is the only code that writes points, streaks and unlocks.
//
// It runs inside the API unless ARENA_WORKER=off, and then as its own process:
// the arena-worker subcommand. Settings: ARENA_RUN_CONCURRENCY (2),
// ARENA_RUN_TIMEOUT_SECONDS (300), ARENA_LOCALSTACK_HOST.

const (
	arenaLogFlush    = 250 * time.Millisecond
	arenaLogBacklog  = 200
	arenaGradeTries  = 3
	arenaQueuedLimit = 15 * time.Minute
)

// arenaApply is the sandbox, replaced in tests.
var arenaApply = runner.ApplyArena

func arenaRunTimeout() time.Duration {
	return time.Duration(arenaSetting("ARENA_RUN_TIMEOUT_SECONDS", 300)) * time.Second
}

func arenaLocalStackHost() string {
	if host := os.Getenv("ARENA_LOCALSTACK_HOST"); host != "" {
		return host
	}
	if os.Getenv("IS_DOCKER") == "true" {
		return "localstack"
	}
	return "localhost"
}

type arenaJob struct {
	id, attemptID, userID, caseID, canvas string
	canvasVersion                         int
	claimedAt                             time.Time
	// source is "cli" for a result graded from the player's machine.
	source string
}

// claimArenaRun takes the oldest queued run, or reports that there is none.
func claimArenaRun() (arenaJob, bool, error) {
	lock := ""
	if db.backend == "postgres" {
		lock = " FOR UPDATE SKIP LOCKED"
	}
	job := arenaJob{claimedAt: arenaStamp(arenaNow())}
	err := db.QueryRow(`UPDATE arena_runs SET status = ?, claimed_at = ? WHERE id =
		(SELECT id FROM arena_runs WHERE status = ? AND id NOT LIKE ? ORDER BY created_at, id LIMIT 1`+lock+`)
		RETURNING id, attempt_id, user_id, case_id, canvas_json, canvas_version`,
		arenaRunRunning, job.claimedAt, arenaRunQueued, arenaCLIRunIDPrefix+"%").
		Scan(&job.id, &job.attemptID, &job.userID, &job.caseID, &job.canvas, &job.canvasVersion)
	if errors.Is(err, sql.ErrNoRows) {
		return job, false, nil
	}
	return job, err == nil, err
}

// runArenaWorker claims and does runs until ctx ends.
func runArenaWorker(ctx context.Context) {
	wake, unsubscribe := arenaSubscribe("")
	defer unsubscribe()
	slots := make(chan struct{}, max(1, arenaSetting("ARENA_RUN_CONCURRENCY", 2)))
	var running sync.WaitGroup
	defer running.Wait()
	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	reap := time.NewTicker(time.Minute)
	defer reap.Stop()
	reapArenaRuns()

	for {
		select {
		case <-ctx.Done():
			return
		case slots <- struct{}{}:
		}
		job, ok, err := claimArenaRun()
		if err != nil {
			log.Printf("[ARENA] claim a run: %v", err)
		}
		if ok {
			running.Add(1)
			go func() {
				defer running.Done()
				defer func() { <-slots }()
				doArenaRun(ctx, job)
			}()
			continue
		}
		<-slots
		select {
		case <-ctx.Done():
			return
		case <-wake:
		case <-tick.C:
		case <-reap.C:
			reapArenaRuns()
		}
	}
}

// reapArenaRuns ends runs nobody is doing: their worker died, or there never was
// one.
func reapArenaRuns() {
	now := arenaNow()
	reapLocalArenaRuns(now)
	rows, err := db.Query("SELECT id FROM arena_runs WHERE id NOT LIKE ? AND ((status = ? AND claimed_at < ?) OR (status = ? AND created_at < ?))",
		arenaCLIRunIDPrefix+"%", arenaRunRunning, arenaStamp(now.Add(-arenaRunTimeout()-2*time.Minute)),
		arenaRunQueued, arenaStamp(now.Add(-arenaQueuedLimit)))
	if err != nil {
		log.Printf("[ARENA] find stale runs: %v", err)
		return
	}
	var stale []string
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			stale = append(stale, id)
		}
	}
	rows.Close()
	for _, id := range stale {
		endArenaRunInError(id, "The run was interrupted.")
	}
}

// endArenaRunInError closes a run that could not be judged: no points, nothing
// counted against the player, no hosted time used.
func endArenaRunInError(runID, message string) {
	res, err := db.Exec("UPDATE arena_runs SET status = ?, seconds_used = 0, finished_at = ? WHERE id = ? AND status IN (?, ?)",
		arenaRunError, arenaStamp(arenaNow()), runID, arenaRunQueued, arenaRunRunning)
	if err != nil {
		log.Printf("[ARENA] end run %s: %v", runID, err)
		return
	}
	if n, err := res.RowsAffected(); err != nil || n == 0 {
		return
	}
	appendArenaEvent(runID, arenaEventResult, map[string]any{"status": arenaRunError, "message": message})
}

// arenaLogRelay turns Terraform's lines into log events, a batch at a time,
// while the player's log panel is open. Until then it keeps the last ones.
type arenaLogRelay struct {
	runID string
	mu    sync.Mutex
	lines []string
}

func (l *arenaLogRelay) add(line string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.lines = append(l.lines, line)
	if len(l.lines) > arenaLogBacklog {
		l.lines = l.lines[len(l.lines)-arenaLogBacklog:]
	}
}

// take returns the waiting lines and forgets them.
func (l *arenaLogRelay) take() []string {
	l.mu.Lock()
	defer l.mu.Unlock()
	lines := l.lines
	l.lines = nil
	return lines
}

// flush never holds the lock while it uses the database. add is how Terraform's
// output is read: if it waits, the command's pipe is closed after outputGrace
// and a command that succeeded is reported as failed. Only run calls flush, so
// batches stay in order.
func (l *arenaLogRelay) flush() {
	var wanted bool
	if err := db.QueryRow("SELECT log_wanted FROM arena_runs WHERE id = ?", l.runID).Scan(&wanted); err != nil || !wanted {
		return
	}
	if lines := l.take(); len(lines) > 0 {
		appendArenaEvent(l.runID, arenaEventLog, map[string]any{"lines": lines})
	}
}

func (l *arenaLogRelay) run(stop <-chan struct{}, done chan<- struct{}) {
	defer close(done)
	tick := time.NewTicker(arenaLogFlush)
	defer tick.Stop()
	for {
		select {
		case <-tick.C:
			l.flush()
		case <-stop:
			l.flush()
			return
		}
	}
}

// doArenaRun applies, grades and records one claimed run.
func doArenaRun(ctx context.Context, job arenaJob) {
	err := judgeArenaRun(ctx, job)
	if err != nil {
		log.Printf("[ARENA] run %s: %v", job.id, err)
		endArenaRunInError(job.id, "The sandbox or the checks did not work. Nothing was counted against you.")
	}
}

// loadArenaJob loads what a claimed run is judged against.
func loadArenaJob(job arenaJob) (a arenaAttempt, pc arenaPlayCase, compiled arenaCompiled, err error) {
	a, err = scanArenaAttempt(db.QueryRow("SELECT "+arenaAttemptColumns+" FROM arena_attempts WHERE id = ?", job.attemptID))
	if err != nil {
		return a, pc, compiled, fmt.Errorf("load attempt: %w", err)
	}
	pc, err = loadArenaPlayCase(job.caseID)
	if err != nil {
		return a, pc, compiled, fmt.Errorf("load case: %w", err)
	}
	canvas, err := parseArenaCanvas([]byte(job.canvas))
	if err != nil {
		return a, pc, compiled, fmt.Errorf("read canvas: %w", err)
	}
	compiled, err = compileArenaCanvas(canvas)
	if err != nil {
		return a, pc, compiled, fmt.Errorf("compile canvas: %w", err)
	}
	return a, pc, compiled, nil
}

func judgeArenaRun(ctx context.Context, job arenaJob) error {
	a, pc, compiled, err := loadArenaJob(job)
	if err != nil {
		return err
	}

	stage := func(name, detail string) {
		appendArenaEvent(job.id, arenaEventStage, map[string]any{"stage": name, "detail": detail})
	}
	relay := &arenaLogRelay{runID: job.id}
	stop, done := make(chan struct{}), make(chan struct{})
	go relay.run(stop, done)

	host, account := arenaLocalStackHost(), fmt.Sprintf("%012d", rand.Int64N(1e12))
	runCtx, cancel := context.WithTimeout(ctx, arenaRunTimeout())
	defer cancel()
	state, applyErr := arenaApply(runCtx, runner.ArenaRun{
		LocalStackHost: host,
		Account:        account,
		NeedsAMI:       arenaHasInstance(compiled),
		MainTf: func(ami string) string {
			return arenaRunConfig(compiled, account, ami, strings.TrimPrefix(job.id, arenaRunIDPrefix)[:10], host)
		},
		Stage: func(name string) {
			detail := fmt.Sprintf("%d resources", len(compiled.Resources))
			stage(name, detail)
		},
		Log: relay.add,
	})
	close(stop)
	<-done

	var design *runner.ArenaDesignError
	if applyErr != nil && !errors.As(applyErr, &design) {
		return applyErr
	}
	return gradeArenaRun(ctx, job, a, pc, compiled, state, design)
}

// gradeArenaRun checks what an apply left, here or on the player's machine, and
// records the outcome. A design Terraform refused has no state.
func gradeArenaRun(ctx context.Context, job arenaJob, a arenaAttempt, pc arenaPlayCase, compiled arenaCompiled,
	state []byte, design *runner.ArenaDesignError) (err error) {
	stage := func(name, detail string) {
		appendArenaEvent(job.id, arenaEventStage, map[string]any{"stage": name, "detail": detail})
	}
	probes := map[string]any{}
	if design == nil {
		if probes, err = arenaProbes(state); err != nil {
			return fmt.Errorf("read the sandbox: %w", err)
		}
	}

	stage("live", "Checking what came up")
	request := (&http.Request{}).WithContext(ctx)
	var report arenaCheckReport
	for try := 1; ; try++ {
		report, err = gradeArenaCanvas(request, arenaLoadTimeout, pb.Mode_MODE_RUN, pc, compiled, probes)
		if err == nil {
			break
		}
		if try == arenaGradeTries {
			return fmt.Errorf("grade: %w", err)
		}
		time.Sleep(time.Duration(try) * time.Second)
	}
	report.CanvasVersion = job.canvasVersion
	if design != nil {
		for i := range report.Results {
			if report.Results[i].Kind == "live" {
				if report.Results[i].Status == arenaCheckPass {
					report.Passed--
				}
				report.Results[i].Status = arenaCheckFail
				report.Results[i].Detail = "Terraform " + design.Stage + " failed: " + design.Message
			}
		}
	}
	for _, result := range report.Results {
		appendArenaEvent(job.id, arenaEventCheck, result)
	}
	passed := design == nil && report.Passed == report.Total
	return finishArenaRun(job, a, pc, report, passed, design)
}

// arenaResult is the run's last message: everything the results screen needs.
type arenaResult struct {
	Status       string        `json:"status"`
	Passed       int           `json:"passed"`
	Total        int           `json:"total"`
	Message      string        `json:"message,omitempty"`
	Seconds      int           `json:"seconds"`
	PointsGained int           `json:"points_gained"`
	Awards       []arenaAward  `json:"awards,omitempty"`
	SeasonPoints arenaChange   `json:"season_points"`
	Rank         arenaRankMove `json:"rank"`
	Streak       int           `json:"streak"`
	Unlocked     *arenaCaseRef `json:"unlocked,omitempty"`
	Hosted       *arenaHosted  `json:"hosted,omitempty"`
}

type arenaChange struct {
	Before int `json:"before"`
	After  int `json:"after"`
}

type arenaRankMove struct {
	Before *int `json:"before"`
	After  *int `json:"after"`
}

// arenaCurrentCase is the case the player is on, or nil once all are solved.
func arenaCurrentCase(userID string) (*arenaCaseRef, []arenaCaseSummary, error) {
	cases, err := listLiveArenaCases()
	if err != nil {
		return nil, nil, err
	}
	solved, err := solvedArenaCases(userID)
	if err != nil {
		return nil, nil, err
	}
	markArenaProgress(cases, solved)
	for _, c := range cases {
		if c.Status == arenaProgressCurrent {
			return &arenaCaseRef{Slug: c.Slug, Num: c.Num, Title: c.Title}, cases, nil
		}
	}
	return nil, cases, nil
}

// finishArenaRun writes the outcome: the run, the check results, and for a pass
// the points, streak and solved attempt, all or nothing.
func finishArenaRun(job arenaJob, a arenaAttempt, pc arenaPlayCase, report arenaCheckReport, passed bool,
	design *runner.ArenaDesignError) error {
	before, err := buildArenaProfile(job.userID)
	if err != nil {
		return err
	}
	currentBefore, cases, err := arenaCurrentCase(job.userID)
	if err != nil {
		return err
	}
	now := arenaStamp(arenaNow())
	daily, _ := arenaDailyCase(cases, now)

	out := arenaResult{Status: arenaRunFailed, Passed: report.Passed, Total: report.Total,
		Seconds: max(1, int(now.Sub(job.claimedAt).Seconds()))}
	// Only the platform's sandbox uses up hosted time.
	used := out.Seconds
	if job.source == arenaSourceCLI {
		used = 0
	}
	if passed {
		out.Status = arenaRunPassed
	}
	if design != nil {
		out.Message = "Terraform " + design.Stage + " failed: " + design.Message
	}

	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	res, err := tx.Exec("UPDATE arena_runs SET status = ?, seconds_used = ?, finished_at = ? WHERE id = ? AND status = ?",
		out.Status, used, now, job.id, arenaRunRunning)
	if err != nil {
		return err
	}
	// Ended by the reaper meanwhile, or the account is gone.
	if n, err := res.RowsAffected(); err != nil || n == 0 {
		return err
	}
	if err := saveArenaReport(tx, a, report, job.id, now); err != nil {
		return err
	}
	if _, err := tx.Exec("UPDATE arena_attempts SET runs = runs + 1, updated_at = ? WHERE id = ?", now, a.ID); err != nil {
		return err
	}
	if err := arenaEnsurePlayer(tx, job.userID, now); err != nil {
		return err
	}
	if _, err := tx.Exec("UPDATE arena_players SET last_active_day = ?, updated_at = ? WHERE user_id = ?",
		arenaDay(now), now, job.userID); err != nil {
		return err
	}
	if err := arenaBumpDay(tx, job.userID, arenaDay(now), 1, 0); err != nil {
		return err
	}
	if passed {
		if _, err := tx.Exec("UPDATE arena_attempts SET status = ?, solved_at = ? WHERE id = ? AND status = ?",
			arenaAttemptSolved, now, a.ID, arenaAttemptActive); err != nil {
			return err
		}
		var spent int
		if err := tx.QueryRow("SELECT COALESCE(SUM(cost), 0) FROM arena_hints WHERE user_id = ? AND case_id = ?",
			job.userID, job.caseID).Scan(&spent); err != nil {
			return err
		}
		points := max(0, pc.Points-spent)
		first, err := arenaAwardSolveTx(tx, job.userID, job.caseID, a.ID, points, now)
		if err != nil {
			return err
		}
		if first && job.source == arenaSourceCLI {
			if _, err := tx.Exec("UPDATE arena_points SET source = ? WHERE user_id = ? AND case_id = ? AND kind = ?",
				arenaSourceCLI, job.userID, job.caseID, arenaPointsSolve); err != nil {
				return err
			}
		}
		if first {
			out.Awards = append(out.Awards, arenaAward{arenaPointsSolve, points})
		}
		bonuses, err := arenaPassTx(tx, job.userID, job.caseID, daily.id == job.caseID, now)
		if err != nil {
			return err
		}
		out.Awards = append(out.Awards, bonuses...)
	}
	if err := tx.Commit(); err != nil {
		return err
	}

	// The outcome is saved. What follows only describes it, so a failed read
	// still sends the result.
	for _, award := range out.Awards {
		out.PointsGained += award.Points
	}
	out.SeasonPoints = arenaChange{Before: before.Points.Season, After: before.Points.Season + out.PointsGained}
	out.Rank = arenaRankMove{Before: before.Rank, After: before.Rank}
	if after, err := buildArenaProfile(job.userID); err == nil {
		out.SeasonPoints.After, out.Rank.After, out.Streak = after.Points.Season, after.Rank, after.Streak.Current
	}
	if current, _, err := arenaCurrentCase(job.userID); err == nil && current != nil &&
		(currentBefore == nil || current.Slug != currentBefore.Slug) {
		out.Unlocked = current
	}
	if hosted, err := arenaHostedTime(job.userID); err == nil {
		out.Hosted = hosted
	}
	appendArenaEvent(job.id, arenaEventResult, out)
	return nil
}

func arenaHasInstance(c arenaCompiled) bool {
	for _, r := range c.Resources {
		if r.Type == "aws_instance" {
			return true
		}
	}
	return false
}

// arenaRunConfig is the Terraform a Run applies: the sandbox provider and the
// canvas's resources, with the sandbox's image and bucket names of its own.
func arenaRunConfig(c arenaCompiled, account, ami, bucketSuffix, host string) string {
	resources := make([]arenaResource, len(c.Resources))
	copy(resources, c.Resources)
	for i, r := range resources {
		if r.Type != "aws_instance" || ami == "" {
			continue
		}
		values := make(map[string]any, len(r.Values))
		for k, v := range r.Values {
			values[k] = v
		}
		values["ami"] = ami
		resources[i].Values = values
	}
	provider := fmt.Sprintf(`terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

provider "aws" {
  region                      = "us-east-1"
  access_key                  = %q
  secret_key                  = "test"
  skip_credentials_validation = true
  skip_metadata_api_check     = true
  skip_requesting_account_id  = true
  s3_use_path_style           = true

  endpoints {
    ec2 = "http://%s:4566"
    s3  = "http://%s:4566"
    sts = "http://%s:4566"
  }
}

`, account, host, host, host)
	return provider + arenaHCL(resources, "-"+bucketSuffix)
}

// arenaProbes turns `terraform show -json` into the values the live checks look
// at, keyed by resource address.
func arenaProbes(state []byte) (map[string]any, error) {
	var shown struct {
		Values struct {
			RootModule struct {
				Resources []struct {
					Address string         `json:"address"`
					Values  map[string]any `json:"values"`
				} `json:"resources"`
			} `json:"root_module"`
		} `json:"values"`
	}
	if err := json.Unmarshal(state, &shown); err != nil {
		return nil, err
	}
	probes := map[string]any{}
	for _, r := range shown.Values.RootModule.Resources {
		probes[r.Address] = r.Values
	}
	return probes, nil
}

// startArenaBackground starts what the API does for the Arena besides answering
// requests.
func startArenaBackground(ctx context.Context) {
	initArcie()
	go arenaListen(ctx)
	go runArenaScheduler(ctx)
	if !strings.EqualFold(os.Getenv("ARENA_WORKER"), "off") {
		go runArenaWorker(ctx)
	}
}

// runArenaWorkerCommand is the arena-worker subcommand.
func runArenaWorkerCommand(args []string, out io.Writer) int {
	if len(args) != 0 {
		fmt.Fprintln(out, "usage: arena-worker")
		return 2
	}
	initArenaChecker()
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	go arenaListen(ctx)
	fmt.Fprintln(out, "arena-worker: waiting for runs")
	runArenaWorker(ctx)
	return 0
}
