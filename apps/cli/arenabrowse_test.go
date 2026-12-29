package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	tea "github.com/charmbracelet/bubbletea"
	"github.com/charmbracelet/lipgloss"
)

const arenaMeBody = `{"handle":"night_owl","plan":"free","points":{"season":10,"total":130},"rank":null,"solved":1,"streak":2,
"hosted":{"minutes_left":0,"minutes_cap":120},"runs":{"used":3,"limit":10},
"daily":{"slug":"vpc","bonus":20,"resets_at":"2030-01-01T00:00:00Z"},
"cases":[{"slug":"bucket","num":1,"title":"Who Deleted the Bucket?","difficulty":"Easy","points":100,"status":"solved"},
{"slug":"vpc","num":2,"title":"The VPC That Cried Wolf","difficulty":"Medium","points":150,"status":"current"}],
"web_url":"https://whiparc.test/ignored"}`

// pairedWith signs a temporary home in to a server that answers with body.
func pairedWith(t *testing.T, status int, body string) *[]string {
	t.Helper()
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/arena/cli/me" || r.Header.Get("Authorization") != "Bearer arena-token" {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		w.WriteHeader(status)
		_, _ = io.WriteString(w, body)
	}))
	opened := &[]string{}
	oldURL, oldOpen := apiURLFlag, openBrowser
	t.Cleanup(func() {
		server.Close()
		apiURLFlag, openBrowser = oldURL, oldOpen
	})
	apiURLFlag = server.URL
	openBrowser = func(address string) error {
		*opened = append(*opened, address)
		return nil
	}
	path, err := arenaLoginPath()
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(home+"/.whiparc", 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(`{"api_url":"`+server.URL+`","token":"arena-token"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	return opened
}

func TestArenaOpenByNumber(t *testing.T) {
	opened := pairedWith(t, 200, arenaMeBody)
	if err := arenaOpenNamed("02"); err != nil {
		t.Fatal(err)
	}
	if len(*opened) != 1 || (*opened)[0] != "https://whiparc.test/arena/archive/vpc" {
		t.Fatalf("opened %v", *opened)
	}
	if err := arenaOpenNamed("9"); err == nil {
		t.Fatal("opened a case that is not there")
	}
}

func TestArenaRefusesOddWebAddress(t *testing.T) {
	for _, web := range []string{"", "file:///etc/passwd", "javascript:alert(1)", `C:\Windows`} {
		if address, err := (arenaMe{WebURL: web}).caseURL("vpc"); err == nil {
			t.Fatalf("%q became %q", web, address)
		}
	}
}

func TestArenaNeedsSignIn(t *testing.T) {
	pairedWith(t, 401, `{"error":"no"}`)
	if err := arenaShowTop(arenaTop); err != errArenaSignedOut {
		t.Fatalf("got %v", err)
	}
	if err := arenaLogout(); err != nil {
		t.Fatal(err)
	}
	if err := arenaShowDaily(false); err != errArenaSignedOut {
		t.Fatalf("got %v", err)
	}
}

func key(m homeModel, name string) homeModel {
	msg := tea.KeyMsg{Type: tea.KeyRunes, Runes: []rune(name)}
	switch name {
	case "enter":
		msg = tea.KeyMsg{Type: tea.KeyEnter}
	case "esc":
		msg = tea.KeyMsg{Type: tea.KeyEsc}
	}
	next, _ := m.Update(msg)
	return next.(homeModel)
}

func TestHomeScreen(t *testing.T) {
	opened := pairedWith(t, 200, arenaMeBody)
	next, _ := newHome().Update(loadHome())
	m := next.(homeModel)
	next, _ = m.Update(tea.WindowSizeMsg{Width: 90})
	m = next.(homeModel)

	view := m.View()
	t.Log("\n" + view)
	for _, want := range []string{"night_owl", "7 of 10 Runs left today", "Problem of the day", "out of Runs"} {
		if !strings.Contains(view, want) {
			t.Errorf("no %q on the screen", want)
		}
	}
	for _, width := range []int{40, 60, 90} {
		next, _ = m.Update(tea.WindowSizeMsg{Width: width})
		if got := lipgloss.Width(next.(homeModel).View()); got > width {
			t.Errorf("%d columns wide in a terminal of %d", got, width)
		}
	}

	m = key(m, "enter") // the problem of the day
	if len(*opened) != 1 {
		t.Fatalf("opened %v", *opened)
	}
	m = key(key(m, "j"), "enter") // into the Top 15
	if !m.inCases {
		t.Fatal("did not list the cases")
	}
	t.Log("\n" + m.View())
	m = key(key(m, "j"), "p")
	if m.action != (homeAction{"play", "vpc"}) {
		t.Fatalf("action %+v", m.action)
	}
	if m = key(m, "esc"); m.inCases {
		t.Fatal("did not go back")
	}
}

func TestArcieKeepsHisShape(t *testing.T) {
	want := 0
	for eyes := range arcieEyes {
		for mouth := range arcieMouths {
			for _, look := range []int{-1, 0, 1} {
				for _, line := range arcieArt(arcieFace{eyes: eyes, mouth: mouth, look: look}) {
					if want == 0 {
						want = lipgloss.Width(line)
					}
					if got := lipgloss.Width(line); got != want {
						t.Fatalf("%s %s %d: line %q is %d wide, not %d", eyes, mouth, look, line, got, want)
					}
				}
			}
		}
	}
}

func TestArcieBlinks(t *testing.T) {
	var a arcieAnimator
	now := time.Now()
	seen := map[string]bool{}
	for range 400 {
		face, _ := a.at(now)
		seen[face.eyes] = true
		now = a.until.Add(time.Millisecond)
	}
	if !seen["open"] || !seen["closed"] {
		t.Fatalf("saw %v", seen)
	}
}

func TestArenaSessionKeepsThePairingsServer(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	old := apiURLFlag
	t.Cleanup(func() { apiURLFlag = old })

	dir := filepath.Join(home, ".whiparc")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	write := func(name, body string) {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	write("config.json", `{"api_url":"https://api.whiparc.com"}`)
	write("arena.json", `{"api_url":"http://localhost:8080","token":"t"}`)

	apiURLFlag = ""
	login, err := arenaSession()
	if err != nil || login.APIURL != "http://localhost:8080" {
		t.Fatalf("saved config must not override the pairing: %q, %v", login.APIURL, err)
	}
	apiURLFlag = "http://localhost:8080/"
	if _, err := arenaSession(); err != nil {
		t.Fatalf("the pairing's own server: %v", err)
	}
	apiURLFlag = "https://elsewhere.example"
	if _, err := arenaSession(); err == nil {
		t.Fatal("another server named with --api-url must be refused")
	}
}

func TestArenaLogoutRevokesThenForgets(t *testing.T) {
	for _, status := range []int{http.StatusNoContent, http.StatusUnauthorized, http.StatusInternalServerError} {
		home := t.TempDir()
		t.Setenv("HOME", home)
		t.Setenv("USERPROFILE", home)
		var asked string
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			asked = r.Method + " " + r.URL.Path + " " + r.Header.Get("Authorization")
			w.WriteHeader(status)
		}))
		dir := filepath.Join(home, ".whiparc")
		if err := os.MkdirAll(dir, 0o700); err != nil {
			t.Fatal(err)
		}
		path := filepath.Join(dir, "arena.json")
		if err := os.WriteFile(path, []byte(`{"api_url":"`+server.URL+`","token":"t"}`), 0o600); err != nil {
			t.Fatal(err)
		}
		if err := arenaLogout(); err != nil {
			t.Fatalf("%d: %v", status, err)
		}
		server.Close()
		if asked != "DELETE /api/arena/cli/session Bearer t" {
			t.Fatalf("%d: asked %q", status, asked)
		}
		if _, err := os.Stat(path); !os.IsNotExist(err) {
			t.Fatalf("%d: the token file is still there", status)
		}
	}
}
