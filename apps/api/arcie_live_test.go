package main

import (
	"context"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"
)

// Measures a real model and voice server with the director's own prompts and
// guard. Skipped unless pointed at them:
//
//	ARCIE_LIVE_MODEL_URL=http://127.0.0.1:18081 \
//	ARCIE_LIVE_VOICE_URL=http://127.0.0.1:18082 go test -run ArcieLive -v
func TestArcieLive(t *testing.T) {
	modelURL, voiceURL := os.Getenv("ARCIE_LIVE_MODEL_URL"), os.Getenv("ARCIE_LIVE_VOICE_URL")
	if modelURL == "" {
		t.Skip("ARCIE_LIVE_MODEL_URL not set")
	}
	scenes := []struct {
		moment arcieMoment
		scene  arcieScene
	}{
		{arcieMoment{Screen: "challenges", Kind: "open"}, arcieScene{Mood: "steady"}},
		{arcieMoment{Screen: "console", Kind: "open"}, arcieScene{Title: "The VPC That Cried Wolf", Mood: "steady"}},
		{arcieMoment{Screen: "console", Kind: "validate_failed"}, arcieScene{Title: "The VPC That Cried Wolf", Stuck: "The subnet is inside the VPC", Times: 3, Mood: "struggling"}},
		{arcieMoment{Screen: "console", Kind: "run_passed"}, arcieScene{Title: "The VPC That Cried Wolf", Mood: "on a streak"}},
		{arcieMoment{Screen: "console", Kind: "idle"}, arcieScene{Title: "The VPC That Cried Wolf", Mood: "steady"}},
		{arcieMoment{Screen: "profile", Kind: "open"}, arcieScene{Mood: "on a streak"}},
	}
	model := llamaServer{modelURL}
	var total, slowest time.Duration
	asked, passed := 0, 0
	for round := 1; round <= 4; round++ {
		for _, s := range scenes {
			system, user := arciePrompt(s.moment, s.scene)
			ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
			start := time.Now()
			line, err := model.Line(ctx, system, user)
			took := time.Since(start)
			cancel()
			asked++
			total += took
			slowest = max(slowest, took)
			if err != nil {
				t.Logf("%s/%s %.1fs no line: %v", s.moment.Screen, s.moment.Kind, took.Seconds(), err)
				continue
			}
			checked, err := guardArcieLine(line)
			if err != nil {
				t.Logf("%s/%s %.1fs REFUSED (%v): %q", s.moment.Screen, s.moment.Kind, took.Seconds(), err, line.Line)
				continue
			}
			if arcieEchoes(checked, user, s.scene.Title) {
				t.Logf("%s/%s %.1fs ECHO: %q", s.moment.Screen, s.moment.Kind, took.Seconds(), checked)
				continue
			}
			passed++
			spoke := ""
			if voiceURL != "" && round == 1 {
				begin := time.Now()
				wav, err := piperServer{voiceURL}.Say(context.Background(), checked)
				if err != nil {
					spoke = " voice: " + err.Error()
				} else {
					// 16-bit mono at 22050 Hz, after the 44 byte header.
					spoke = " voice " + time.Since(begin).Round(100*time.Millisecond).String() +
						" for " + (time.Duration(len(wav)-44) * time.Second / 44100).Round(100*time.Millisecond).String() + " of audio"
				}
			}
			t.Logf("%s/%s %.1fs [%s,%s] %q%s", s.moment.Screen, s.moment.Kind, took.Seconds(), line.Arms, line.Face, checked, spoke)
		}
	}
	t.Logf("%d of %d lines passed the guard; %.1fs each on average, slowest %.1fs", passed, asked, total.Seconds()/float64(asked), slowest.Seconds())
}

// The whole path with real servers: an event comes in, the director has a line
// written and voiced, and the audio can be fetched.
func TestArcieLivePath(t *testing.T) {
	modelURL, voiceURL := os.Getenv("ARCIE_LIVE_MODEL_URL"), os.Getenv("ARCIE_LIVE_VOICE_URL")
	if modelURL == "" || voiceURL == "" {
		t.Skip("ARCIE_LIVE_MODEL_URL and ARCIE_LIVE_VOICE_URL not set")
	}
	_, token := setupArcie(t)
	arcie = newArcieDirector(llamaServer{modelURL}, piperServer{voiceURL})
	t.Setenv("ARCIE_LINE_GAP_SECONDS", "0")
	decodeArena[arcieSettings](t, arenaDo(t, "PATCH", "/api/arcie/settings", token, `{"voice_on":true}`), http.StatusOK)

	for i, screen := range []string{"challenges", "archive", "profile", "challenges", "archive", "profile", "challenges", "archive"} {
		start := time.Now()
		arcieSend(t, token, `{"screen":"`+screen+`","events":[{"kind":"open"}]}`)
		line := pendingArcieLine(t, "u1")
		if line.Line == "" {
			t.Logf("try %d: nothing passed the guard", i+1)
			continue
		}
		w := arenaDo(t, "GET", "/api/arcie/audio/"+line.Audio, "", "")
		if w.Code != http.StatusOK || !strings.HasPrefix(w.Body.String(), "RIFF") {
			t.Fatalf("audio for %q: %d", line.Line, w.Code)
		}
		t.Logf("try %d after %.1fs: %q, %d KB of audio", i+1, time.Since(start).Seconds(), line.Line, w.Body.Len()/1024)
		return
	}
	t.Fatal("no line in any try")
}
