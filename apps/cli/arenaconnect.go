package main

// `arena connect` lends this computer to the website's Run button. Once the free
// hosted allowance is used up, a Run pressed on the website is queued for the
// connected computer: it asks for work, applies the case in its own sandbox and
// sends the Terraform state back to be graded. It only ever asks; nothing
// connects to this computer.

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/spf13/cobra"
)

const (
	arenaPollEvery   = 3 * time.Second
	arenaReportEvery = 2 * time.Second
	arenaReportLines = 200
)

type arenaJob struct {
	RunID string `json:"run_id"`
	Case  struct {
		Num   int    `json:"num"`
		Title string `json:"title"`
	} `json:"case"`
	MainTf        string `json:"main_tf"`
	NeedsInstance bool   `json:"needs_instance"`
}

func arenaConnectCmd() *cobra.Command {
	return &cobra.Command{
		Use:   "connect",
		Short: "Let the website's Run button use this computer",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			return arenaConnectUntilInterrupted()
		},
	}
}

func arenaConnectUntilInterrupted() error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	return arenaConnect(ctx)
}

// arenaConnect does the website's Runs on this computer until ctx ends.
func arenaConnect(ctx context.Context) error {
	login, err := arenaSession()
	if err != nil {
		return err
	}
	// Fail now, not on the first Run, if Docker is not there.
	if _, _, err := arenaSandbox(); err != nil {
		return err
	}
	machine, _ := os.Hostname()
	jobs := login.APIURL + "/api/arena/cli/jobs"
	connected, lost := false, false
	// Closed once the last run's resources are gone. Destroying them takes
	// minutes, so it happens while this loop keeps asking: a computer that goes
	// quiet is taken to be disconnected.
	cleaned := make(chan struct{})
	close(cleaned)
	// However this ends, the resources are destroyed first.
	defer func() { <-cleaned }()
	for ctx.Err() == nil {
		var job arenaJob
		status, err := arenaCall(http.MethodPost, jobs, login.Token,
			map[string]string{"machine": machine, "os": runtime.GOOS}, &job)
		switch {
		case status == http.StatusUnauthorized:
			return errArenaSignedOut
		case status == http.StatusNotFound:
			return errors.New("this server is older than your CLI: it cannot use your computer for Runs yet")
		case err != nil:
			if !lost {
				printWarn("Cannot reach Whiparc (%v). Still trying.", err)
				lost = true
			}
		default:
			lost = false
			if !connected {
				connected = true
				printSuccess("Connected. Press Run on the website and it runs here. Ctrl+C disconnects.")
				fmt.Println(styleMuted.Render("Runs use our sandbox while your free allowance lasts, then this computer."))
			}
			if status == http.StatusOK && job.RunID != "" {
				cleanup := arenaDoJob(ctx, login, job, cleaned)
				done := make(chan struct{})
				go func() {
					defer close(done)
					cleanup()
				}()
				cleaned = done
				continue
			}
		}
		select {
		case <-ctx.Done():
		case <-time.After(arenaPollEvery):
		}
	}
	// Leave before cleaning up, so no Run is queued for a CLI that is closing.
	_, _ = arenaCall(http.MethodDelete, jobs, login.Token, nil, nil)
	select {
	case <-cleaned:
	default:
		printInfo("Cleaning up the last run. This can take a few minutes.")
		<-cleaned
	}
	printInfo("Disconnected.")
	return nil
}

// arenaReport collects what a run prints, to be sent on to the website.
type arenaReport struct {
	mu            sync.Mutex
	stage, sent   string
	partial       string
	lines, errors []string
}

func (r *arenaReport) Write(p []byte) (int, error) {
	_, _ = os.Stdout.Write(p)
	r.mu.Lock()
	defer r.mu.Unlock()
	parts := strings.Split(r.partial+string(p), "\n")
	r.partial = parts[len(parts)-1]
	r.lines = arenaLast(append(r.lines, parts[:len(parts)-1]...), arenaReportLines)
	return len(p), nil
}

// Errs takes what Terraform writes to stderr: why an apply was refused.
func (r *arenaReport) Errs() io.Writer { return arenaErrors{r} }

type arenaErrors struct{ r *arenaReport }

func (e arenaErrors) Write(p []byte) (int, error) {
	_, _ = os.Stderr.Write(p)
	e.r.mu.Lock()
	defer e.r.mu.Unlock()
	for _, line := range strings.Split(string(p), "\n") {
		if line = strings.TrimSpace(line); line != "" {
			e.r.errors = arenaLast(append(e.r.errors, line), 20)
		}
	}
	return len(p), nil
}

func arenaLast(lines []string, n int) []string { return lines[max(0, len(lines)-n):] }

func (r *arenaReport) setStage(stage string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.stage = stage
}

// news is what has happened since the last report.
func (r *arenaReport) news() map[string]any {
	r.mu.Lock()
	defer r.mu.Unlock()
	body := map[string]any{}
	if r.stage != r.sent {
		body["stage"], r.sent = r.stage, r.stage
	}
	if len(r.lines) > 0 {
		body["lines"], r.lines = r.lines, nil
	}
	return body
}

func (r *arenaReport) why() string {
	r.mu.Lock()
	defer r.mu.Unlock()
	return strings.Join(r.errors, " ")
}

// arenaDoJob runs one of the website's Runs here, once the sandbox is clean, and
// reports how it went. The caller runs cleanup to destroy what it created.
func arenaDoJob(ctx context.Context, login arenaLogin, job arenaJob, cleaned <-chan struct{}) (cleanup func()) {
	printInfo("Run from the website: case %02d, %s", job.Case.Num, job.Case.Title)
	address := login.APIURL + "/api/arena/cli/jobs/" + url.PathEscape(job.RunID)
	send := func(body map[string]any) error {
		_, err := arenaCall(http.MethodPost, address, login.Token, body, nil)
		return err
	}

	report := &arenaReport{}
	stop, stopped := make(chan struct{}), make(chan struct{})
	go func() {
		defer close(stopped)
		tick := time.NewTicker(arenaReportEvery)
		defer tick.Stop()
		for {
			select {
			case <-stop:
				return
			case <-tick.C:
				// Also the heartbeat: the run is ended if this computer goes quiet.
				_ = send(report.news())
			}
		}
	}()

	var state []byte
	cleanup = func() {}
	// After the heartbeat has started: the wait can be minutes.
	<-cleaned
	sandbox, inside, err := arenaSandbox()
	if err == nil {
		state, cleanup, err = arenaBuild(sandbox, inside, job.MainTf, job.NeedsInstance, report, report.setStage)
	}
	close(stop)
	<-stopped

	body := report.news()
	switch {
	case ctx.Err() != nil:
		body["error"] = "It was disconnected."
	case errors.Is(err, errArenaApply):
		body["failed"] = report.why()
		if body["failed"] == "" {
			body["failed"] = err.Error()
		}
	case err != nil:
		body["error"] = err.Error() + "."
	default:
		body["state"] = json.RawMessage(bytes.TrimSpace(state))
	}
	if err := send(body); err != nil {
		printError("Could not send the result: %v", err)
		return cleanup
	}
	printSuccess("Sent. The result is on the website.")
	return cleanup
}
