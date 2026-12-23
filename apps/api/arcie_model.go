package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
)

// The two servers behind AI Arcie, each in its own container: llama.cpp writes
// the line and Piper speaks it. Either address left empty turns that part off.

var (
	arcieArms  = []string{"rest", "point", "peek", "talk", "stretch", "tune", "knob", "wave"}
	arcieFaces = []string{"smile", "happy", "talk", "wide", "curious", "focused", "half", "wink"}
)

// modelLine is the model's whole answer.
type modelLine struct {
	Line string `json:"line"`
	Arms string `json:"arms"`
	Face string `json:"face"`
}

type arcieModel interface {
	Line(ctx context.Context, system, user string) (modelLine, error)
}

type arcieVoice interface {
	Say(ctx context.Context, text string) ([]byte, error)
}

func arcieModelFromEnv() arcieModel {
	if url := strings.TrimRight(os.Getenv("ARCIE_MODEL_URL"), "/"); url != "" {
		return llamaServer{url}
	}
	return nil
}

func arcieVoiceFromEnv() arcieVoice {
	if url := strings.TrimRight(os.Getenv("ARCIE_VOICE_URL"), "/"); url != "" {
		return piperServer{url}
	}
	return nil
}

// arciePost sends JSON and returns at most limit bytes of a 200 answer.
func arciePost(ctx context.Context, url string, body any, limit int64) ([]byte, error) {
	raw, err := json.Marshal(body)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("%s answered %s", url, res.Status)
	}
	out, err := io.ReadAll(io.LimitReader(res.Body, limit+1))
	if err == nil && int64(len(out)) > limit {
		err = errors.New("the answer is too large")
	}
	return out, err
}

type llamaServer struct{ url string }

// Line asks for one line. The schema makes the server write that shape and no
// other, so a pose outside the list cannot come back.
func (s llamaServer) Line(ctx context.Context, system, user string) (modelLine, error) {
	var line modelLine
	messages := []map[string]string{{"role": "system", "content": system}}
	for _, e := range arcieExamples {
		answer, err := json.Marshal(modelLine{Line: e.line, Arms: e.arms, Face: e.face})
		if err != nil {
			return line, err
		}
		messages = append(messages, map[string]string{"role": "user", "content": e.told},
			map[string]string{"role": "assistant", "content": string(answer)})
	}
	body := map[string]any{
		"messages":    append(messages, map[string]string{"role": "user", "content": user}),
		"max_tokens":  80,
		"temperature": 0.8,
		"response_format": map[string]any{
			"type": "json_schema",
			"json_schema": map[string]any{
				"name": "arcie_line", "strict": true,
				"schema": map[string]any{
					"type": "object",
					"properties": map[string]any{
						"line": map[string]any{"type": "string", "maxLength": arcieMaxRunes},
						"arms": map[string]any{"type": "string", "enum": arcieArms},
						"face": map[string]any{"type": "string", "enum": arcieFaces},
					},
					"required":             []string{"line", "arms", "face"},
					"additionalProperties": false,
				},
			},
		},
	}
	raw, err := arciePost(ctx, s.url+"/v1/chat/completions", body, 64<<10)
	if err != nil {
		return line, err
	}
	var answer struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
	}
	if err := json.Unmarshal(raw, &answer); err != nil || len(answer.Choices) == 0 {
		return line, errors.New("the model server answered without a line")
	}
	if err := json.Unmarshal([]byte(answer.Choices[0].Message.Content), &line); err != nil {
		return line, fmt.Errorf("the model's line is not JSON: %w", err)
	}
	return line, nil
}

type piperServer struct{ url string }

// Say returns the line as WAV.
func (s piperServer) Say(ctx context.Context, text string) ([]byte, error) {
	wav, err := arciePost(ctx, s.url+"/synthesize", map[string]string{"text": text}, 8<<20)
	if err == nil && !bytes.HasPrefix(wav, []byte("RIFF")) {
		err = errors.New("the voice server did not answer with WAV")
	}
	return wav, err
}
