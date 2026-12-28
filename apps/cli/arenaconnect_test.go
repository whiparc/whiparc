package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// connectOnce serves one job to `arena connect` and returns the last report it
// sent, once the CLI has asked for work again.
func connectOnce(t *testing.T, applyFails bool) map[string]any {
	t.Helper()
	return connectJobs(t, 1, func() {}, func(_ string, out io.Writer, args ...string) error {
		switch args[0] {
		case "apply":
			if applyFails {
				_, _ = out.(interface{ Errs() io.Writer }).Errs().Write([]byte("Error: InvalidSubnet.Range\n"))
				return errors.New("exit status 1")
			}
		case "show":
			_, _ = out.Write([]byte("{\"values\":{}}\n"))
		}
		return nil
	})
}

// connectJobs serves that many jobs, one for each time the CLI asks, and stops
// it the next time. asked is called on each ask after the first.
func connectJobs(t *testing.T, jobs int, asked func(), terraform func(string, io.Writer, ...string) error) map[string]any {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	polls, disconnected := 0, false
	var last map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodDelete:
			disconnected = true
			w.WriteHeader(http.StatusNoContent)
		case r.URL.Path == "/api/arena/cli/jobs":
			if polls++; polls > 1 {
				asked()
			}
			if polls <= jobs {
				_, _ = w.Write([]byte(`{"run_id":"arun_cli_1","case":{"num":2,"title":"Two"},"main_tf":"resource \"aws_vpc\" \"main\" {}"}`))
				return
			}
			cancel()
			w.WriteHeader(http.StatusNoContent)
		case r.URL.Path == "/api/arena/cli/jobs/arun_cli_1":
			// Every job has this id: the test only counts them.
			last = map[string]any{}
			_ = json.NewDecoder(r.Body).Decode(&last)
			w.WriteHeader(http.StatusNoContent)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer server.Close()

	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	oldURL, oldTF, oldBox := apiURLFlag, arenaTerraform, arenaSandbox
	defer func() { apiURLFlag, arenaTerraform, arenaSandbox = oldURL, oldTF, oldBox }()
	apiURLFlag = server.URL
	arenaSandbox = func() (string, string, error) { return server.URL, "http://sandbox:4566", nil }
	arenaTerraform = terraform
	raw, err := json.Marshal(arenaLogin{APIURL: server.URL, Token: "tok"})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(home, ".whiparc"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(home, ".whiparc", "arena.json"), raw, 0o600); err != nil {
		t.Fatal(err)
	}

	if err := arenaConnect(ctx); err != nil {
		t.Fatal(err)
	}
	if !disconnected {
		t.Fatal("it did not say it was leaving")
	}
	return last
}

func TestArenaConnectSendsTheState(t *testing.T) {
	sent := connectOnce(t, false)
	if _, ok := sent["state"].(map[string]any); !ok || sent["failed"] != nil || sent["error"] != nil {
		t.Fatalf("report: %v", sent)
	}
}

func TestArenaConnectSaysWhyAnApplyFailed(t *testing.T) {
	sent := connectOnce(t, true)
	if why, _ := sent["failed"].(string); !strings.Contains(why, "InvalidSubnet.Range") || sent["state"] != nil {
		t.Fatalf("report: %v", sent)
	}
}

// Cleaning up takes minutes. The website must still see this computer then, and
// the next run must not start in a sandbox that is still being emptied.
func TestArenaConnectAsksForWorkWhileItCleansUp(t *testing.T) {
	asked := make(chan struct{}, 8)
	var mu sync.Mutex
	var order []string
	note := func(what string) {
		mu.Lock()
		defer mu.Unlock()
		order = append(order, what)
	}
	connectJobs(t, 2, func() { asked <- struct{}{} }, func(_ string, out io.Writer, args ...string) error {
		switch args[0] {
		case "apply":
			note("apply")
		case "show":
			_, _ = out.Write([]byte("{}"))
		case "destroy":
			select {
			case <-asked:
				note("asked")
			case <-time.After(10 * time.Second):
				note("silent")
			}
			time.Sleep(200 * time.Millisecond)
			note("destroyed")
		}
		return nil
	})
	if got, want := strings.Join(order[:4], " "), "apply asked destroyed apply"; got != want {
		t.Fatalf("got %q, want %q (all: %v)", got, want, order)
	}
}

func TestArenaBuildDestroysOnlyWhatWasCreated(t *testing.T) {
	oldTF := arenaTerraform
	defer func() { arenaTerraform = oldTF }()
	for _, created := range []bool{false, true} {
		var dir string
		destroyed := false
		arenaTerraform = func(at string, _ io.Writer, args ...string) error {
			dir = at
			switch args[0] {
			case "apply":
				if created {
					if err := os.WriteFile(filepath.Join(at, "terraform.tfstate"), []byte("{}"), 0o600); err != nil {
						return err
					}
				}
				return errors.New("exit status 1")
			case "destroy":
				destroyed = true
			}
			return nil
		}
		_, cleanup, err := arenaBuild("", "", "", false, io.Discard, func(string) {})
		cleanup()
		if !errors.Is(err, errArenaApply) || destroyed != created {
			t.Fatalf("created %v: destroyed %v, err %v", created, destroyed, err)
		}
		if _, err := os.Stat(dir); !errors.Is(err, os.ErrNotExist) {
			t.Fatalf("created %v: %s was left behind", created, dir)
		}
	}
}

func TestArenaBuildLeavesNothingWhenInitFails(t *testing.T) {
	oldTF := arenaTerraform
	defer func() { arenaTerraform = oldTF }()
	var dir string
	arenaTerraform = func(at string, _ io.Writer, _ ...string) error {
		dir = at
		return errors.New("exit status 1")
	}
	_, cleanup, err := arenaBuild("", "", "", false, io.Discard, func(string) {})
	cleanup()
	if err == nil {
		t.Fatal("a failed init was accepted")
	}
	if _, err := os.Stat(dir); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("%s was left behind", dir)
	}
}
