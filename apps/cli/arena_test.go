package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

func TestArenaLoginThenPlay(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)

	polls := 0
	var sent map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		answer := func(status int, body string) {
			w.WriteHeader(status)
			_, _ = io.WriteString(w, body)
		}
		switch r.URL.Path {
		case "/api/arena/cli/device-code":
			answer(200, `{"device_code":"dev","user_code":"AAAA-BBBB","expires_in":60,"interval":1,"verify_url":"x"}`)
		case "/api/arena/cli/token":
			if polls++; polls == 1 {
				answer(202, `{"status":"pending"}`)
				return
			}
			answer(200, `{"token":"arena-token","handle":"night_owl"}`)
		case "/":
			answer(200, `<imageId>ami-0123456789</imageId>`)
		case "/api/arena/cases":
			answer(200, `{"cases":[{"slug":"bucket","num":2}]}`)
		case "/api/arena/cases/bucket/bundle":
			if r.Header.Get("Authorization") != "Bearer arena-token" {
				answer(401, `{"error":"Sign in"}`)
				return
			}
			answer(200, `{"attempt_id":"att_1","canvas_version":3,"case":{"num":2,"title":"Bucket"},"main_tf":"resource \"aws_instance\" \"a\" {\n  ami           = \"ami-785db401\"\n}\n","needs_instance":true}`)
		case "/api/arena/attempts/att_1/local-results":
			if err := json.NewDecoder(r.Body).Decode(&sent); err != nil {
				t.Error(err)
			}
			answer(200, `{"events":[{"type":"check","data":{"label":"Up","status":"pass"}},{"type":"result","data":{"status":"passed","points_gained":100}}]}`)
		default:
			answer(404, `{"error":"no"}`)
		}
	}))
	defer server.Close()

	oldURL, oldTF, oldBox, oldPause := apiURLFlag, arenaTerraform, arenaSandbox, arenaPause
	defer func() { apiURLFlag, arenaTerraform, arenaSandbox, arenaPause = oldURL, oldTF, oldBox, oldPause }()
	arenaSandbox = func() (string, string, error) { return server.URL, "http://sandbox:4566", nil }
	apiURLFlag, arenaPause = server.URL, func(time.Duration) {}

	var ran []string
	var mainTf, dir string
	arenaTerraform = func(at string, out io.Writer, args ...string) error {
		ran, dir = append(ran, args[0]), at
		switch args[0] {
		case "apply":
			raw, err := os.ReadFile(filepath.Join(at, "main.tf"))
			mainTf = string(raw)
			return err
		case "show":
			_, err := io.WriteString(out, `{"values":{}}`)
			return err
		}
		return nil
	}

	if err := arenaPlay("02"); err == nil {
		t.Fatal("played without signing in")
	}
	if err := arenaPair(); err != nil {
		t.Fatal(err)
	}
	if err := arenaPlay("02"); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(ran, []string{"init", "apply", "show", "destroy"}) {
		t.Fatalf("terraform ran %v", ran)
	}
	if !strings.Contains(mainTf, `"ami-0123456789"`) {
		t.Fatalf("image not set: %s", mainTf)
	}
	if sent["canvas_version"] != float64(3) || sent["state"] == nil {
		t.Fatalf("sent %v", sent)
	}
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Fatal("the work folder stayed behind")
	}

	apiURLFlag = "http://elsewhere.invalid"
	if err := arenaPlay("02"); err == nil {
		t.Fatal("sent the token to another server")
	}
}
