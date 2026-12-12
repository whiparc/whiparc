package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// A bad file path is rejected before the handler touches the database or
// records a run, so neither handler needs any set-up here.
func TestDeployAndPlanRejectUnsafeFilePaths(t *testing.T) {
	handlers := map[string]http.HandlerFunc{"deploy": handleDeploy, "plan": handlePlan}

	for name, handler := range handlers {
		t.Run(name, func(t *testing.T) {
			body := `{"files":[{"path":"../../../escaped.txt","content":"harmless test content"}]}`
			req := httptest.NewRequest(http.MethodPost, "/api/projects/p1/"+name, strings.NewReader(body))
			req.SetPathValue("id", "p1")
			w := httptest.NewRecorder()

			handler(w, req)

			if w.Code != http.StatusBadRequest {
				t.Fatalf("status = %d, want 400: %s", w.Code, w.Body.String())
			}
			if !strings.Contains(w.Body.String(), "invalid file path") {
				t.Fatalf("body = %q, want it to name the invalid file path", w.Body.String())
			}
		})
	}
}
