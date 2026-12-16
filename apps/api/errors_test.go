package main

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

// errorTestMux has one route for each way a handler in this API reports an
// error.
func errorTestMux() *http.ServeMux {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /ok", func(w http.ResponseWriter, _ *http.Request) {
		writeJSONStatus(w, http.StatusOK, map[string]string{"status": "fine"})
	})
	mux.HandleFunc("GET /plain", func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, "Name is required", http.StatusBadRequest)
	})
	mux.HandleFunc("GET /coded", func(w http.ResponseWriter, _ *http.Request) {
		plainError(w, "Sign in first", http.StatusUnauthorized, codeAuthRequired)
	})
	mux.HandleFunc("GET /json", func(w http.ResponseWriter, _ *http.Request) {
		writeJSONError(w, http.StatusTooManyRequests, "Slow down.")
	})
	mux.HandleFunc("GET /extra", func(w http.ResponseWriter, _ *http.Request) {
		writeJSONStatus(w, http.StatusConflict, map[string]any{"error": "Not yet.", "blockers": []int{1}})
	})
	mux.HandleFunc("GET /message", func(w http.ResponseWriter, _ *http.Request) {
		// The canvas version conflict: a "message", no "error", no Content-Type.
		w.WriteHeader(http.StatusConflict)
		_ = json.NewEncoder(w).Encode(map[string]any{"message": "Version conflict.", "current_version": 7})
	})
	mux.HandleFunc("GET /array", func(w http.ResponseWriter, _ *http.Request) {
		writeJSONStatus(w, http.StatusBadRequest, []string{"a"})
	})
	mux.HandleFunc("GET /empty", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusForbidden)
	})
	mux.HandleFunc("GET /fail/{token}", func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, "Database error: disk on fire", http.StatusInternalServerError)
	})
	mux.HandleFunc("GET /panic", func(http.ResponseWriter, *http.Request) {
		panic("kaboom")
	})
	return mux
}

func serve(h http.Handler, method, path string, header http.Header) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, path, nil)
	for key, values := range header {
		r.Header[key] = values
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

var wantsJSON = http.Header{errorFormatHeader: {"json"}}

func decodeErrorBody(t *testing.T, w *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	if got := w.Header().Get("Content-Type"); got != "application/json" {
		t.Fatalf("Content-Type = %q, body %q", got, w.Body.String())
	}
	var body map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
		t.Fatalf("not JSON: %v: %q", err, w.Body.String())
	}
	return body
}

// expectError checks all five fields of an error body.
func expectError(t *testing.T, w *httptest.ResponseRecorder, status int, code, message string) map[string]any {
	t.Helper()
	if w.Code != status {
		t.Fatalf("status = %d, want %d: %s", w.Code, status, w.Body.String())
	}
	body := decodeErrorBody(t, w)
	if body["error"] != message || body["code"] != code || body["status"] != float64(status) {
		t.Fatalf("got %v, want error %q code %q status %d", body, message, code, status)
	}
	if body["request_id"] != w.Header().Get(requestIDHeader) {
		t.Fatalf("request_id %v does not match the header %q", body["request_id"], w.Header().Get(requestIDHeader))
	}
	if _, ok := body["details"].(map[string]any); !ok {
		t.Fatalf("details must be an object: %v", body)
	}
	return body
}

func captureLog(t *testing.T) *bytes.Buffer {
	t.Helper()
	var buf bytes.Buffer
	log.SetOutput(&buf)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })
	return &buf
}

func TestWriteError(t *testing.T) {
	w := httptest.NewRecorder()
	w.Header().Set(requestIDHeader, "req-1")
	writeError(w, http.StatusConflict, "TAKEN", "That name is taken.", map[string]any{"field": "name"})
	body := expectError(t, w, http.StatusConflict, "TAKEN", "That name is taken.")
	if !reflect.DeepEqual(body["details"], map[string]any{"field": "name"}) {
		t.Fatalf("details = %v", body["details"])
	}

	w = httptest.NewRecorder()
	writeError(w, http.StatusNotFound, "", "", nil)
	expectError(t, w, http.StatusNotFound, "NOT_FOUND", "Not Found")
}

func TestDefaultErrorCodes(t *testing.T) {
	for status, want := range map[int]string{
		400: "BAD_REQUEST", 401: "UNAUTHORIZED", 403: "FORBIDDEN", 404: "NOT_FOUND",
		405: "METHOD_NOT_ALLOWED", 409: "CONFLICT", 413: "PAYLOAD_TOO_LARGE",
		422: "UNPROCESSABLE", 429: "RATE_LIMITED", 500: "INTERNAL", 503: "UNAVAILABLE",
		418: "BAD_REQUEST", 599: "INTERNAL",
	} {
		if got := defaultErrorCode(status); got != want {
			t.Errorf("%d: %q, want %q", status, got, want)
		}
	}
}

// Older web screens read res.text(), so a request without the header must get
// what it got before the wrapper existed.
func TestErrorsAreUnchangedWithoutTheHeader(t *testing.T) {
	captureLog(t)
	mux := errorTestMux()
	before, after := CORSWrapper(mux), apiHandler(mux)

	requests := []struct{ method, path string }{
		{"GET", "/ok"}, {"GET", "/plain"}, {"GET", "/coded"}, {"GET", "/json"}, {"GET", "/extra"},
		{"GET", "/message"}, {"GET", "/array"}, {"GET", "/empty"}, {"GET", "/fail/x"},
		{"GET", "/no-such-route"}, {"POST", "/plain"},
	}
	for _, req := range requests {
		for _, header := range []http.Header{nil, {errorFormatHeader: {"text"}}} {
			was, is := serve(before, req.method, req.path, header), serve(after, req.method, req.path, header)
			is.Header().Del(requestIDHeader)
			is.Header().Del("Access-Control-Expose-Headers")
			if was.Code != is.Code || was.Body.String() != is.Body.String() || !reflect.DeepEqual(was.Header(), is.Header()) {
				t.Errorf("%s %s changed:\nwas %d %v %q\nis  %d %v %q", req.method, req.path,
					was.Code, was.Header(), was.Body.String(), is.Code, is.Header(), is.Body.String())
			}
		}
	}
}

func TestErrorsAreJSONWithTheHeader(t *testing.T) {
	captureLog(t)
	h := apiHandler(errorTestMux())
	get := func(path string) *httptest.ResponseRecorder { return serve(h, "GET", path, wantsJSON) }

	expectError(t, get("/plain"), 400, "BAD_REQUEST", "Name is required")
	expectError(t, get("/coded"), 401, "AUTH_REQUIRED", "Sign in first")
	expectError(t, get("/json"), 429, "RATE_LIMITED", "Slow down.")
	expectError(t, get("/empty"), 403, "FORBIDDEN", "Forbidden")
	expectError(t, get("/fail/x"), 500, "INTERNAL", "Database error: disk on fire")
	expectError(t, get("/no-such-route"), 404, "NOT_FOUND", "404 page not found")
	expectError(t, serve(h, "POST", "/plain", wantsJSON), 405, "METHOD_NOT_ALLOWED", "Method Not Allowed")

	// Existing JSON errors keep their own fields next to the new ones.
	if body := expectError(t, get("/extra"), 409, "CONFLICT", "Not yet."); body["blockers"] == nil {
		t.Fatalf("blockers were lost: %v", body)
	}
	if body := expectError(t, get("/message"), 409, "CONFLICT", "Version conflict."); body["current_version"] != float64(7) || body["message"] != "Version conflict." {
		t.Fatalf("the conflict fields were lost: %v", body)
	}
	if w := get("/array"); w.Code != 400 || strings.TrimSpace(w.Body.String()) != `["a"]` {
		t.Fatalf("an error that is not an object must pass through: %d %q", w.Code, w.Body.String())
	}
	if w := get("/ok"); w.Code != 200 || strings.TrimSpace(w.Body.String()) != `{"status":"fine"}` {
		t.Fatalf("success was touched: %d %q", w.Code, w.Body.String())
	}
}

func TestRequestIDsAndServerErrorLog(t *testing.T) {
	logs := captureLog(t)
	h := apiHandler(errorTestMux())

	first, second := serve(h, "GET", "/ok", nil), serve(h, "GET", "/plain", nil)
	a, b := first.Header().Get(requestIDHeader), second.Header().Get(requestIDHeader)
	if a == "" || b == "" || a == b {
		t.Fatalf("request ids %q and %q", a, b)
	}
	if first.Header().Get("Access-Control-Expose-Headers") != requestIDHeader {
		t.Fatal("a browser cannot read the request id")
	}
	if logs.Len() != 0 {
		t.Fatalf("a 2xx or 4xx was logged: %q", logs.String())
	}

	for _, header := range []http.Header{nil, wantsJSON} {
		logs.Reset()
		w := serve(h, "GET", "/fail/SECRET-TOKEN?token=ALSO-SECRET", header)
		line := logs.String()
		for _, want := range []string{"request_id=" + w.Header().Get(requestIDHeader), "500", "GET /fail/{token}", "disk on fire"} {
			if !strings.Contains(line, want) {
				t.Errorf("log %q lacks %q", line, want)
			}
		}
		if strings.Contains(line, "SECRET") {
			t.Errorf("the log carries a token: %q", line)
		}
	}
}

func TestPanicsBecomeInternalErrors(t *testing.T) {
	logs := captureLog(t)
	h := apiHandler(errorTestMux())

	w := serve(h, "GET", "/panic", wantsJSON)
	expectError(t, w, 500, "INTERNAL", "Something went wrong. Please try again.")
	if line := logs.String(); !strings.Contains(line, "kaboom") || !strings.Contains(line, "request_id="+w.Header().Get(requestIDHeader)) {
		t.Fatalf("log: %q", line)
	}

	w = serve(h, "GET", "/panic", nil)
	if w.Code != 500 || w.Body.String() != "Something went wrong. Please try again.\n" {
		t.Fatalf("plain: %d %q", w.Code, w.Body.String())
	}
}

// Once part of a response is out, the connection is dropped, as it was before.
func TestPanicAfterSendingDropsTheConnection(t *testing.T) {
	captureLog(t)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /half", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte("half"))
		w.(http.Flusher).Flush()
		panic("kaboom")
	})
	mux.HandleFunc("GET /abort", func(http.ResponseWriter, *http.Request) { panic(http.ErrAbortHandler) })
	server := httptest.NewServer(apiHandler(mux))
	defer server.Close()

	res, err := http.Get(server.URL + "/half")
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if body, err := io.ReadAll(res.Body); err == nil {
		t.Fatalf("a truncated response looked complete: %q", body)
	}
	if res, err := http.Get(server.URL + "/abort"); err == nil {
		res.Body.Close()
		t.Fatalf("ErrAbortHandler answered with %d", res.StatusCode)
	}
}

func TestErrorHandlingKeepsWebSocketsWorking(t *testing.T) {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /ws", func(w http.ResponseWriter, r *http.Request) {
		conn, err := (&websocket.Upgrader{}).Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer conn.Close()
		_ = conn.WriteMessage(websocket.TextMessage, []byte("hello"))
	})
	server := httptest.NewServer(apiHandler(mux))
	defer server.Close()

	conn, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(server.URL, "http")+"/ws", nil)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	if _, message, err := conn.ReadMessage(); err != nil || string(message) != "hello" {
		t.Fatalf("%q %v", message, err)
	}
}

func TestCORSAllowsTheErrorFormatHeader(t *testing.T) {
	w := serve(apiHandler(errorTestMux()), http.MethodOptions, "/plain", nil)
	if w.Code != 200 || !strings.Contains(w.Header().Get("Access-Control-Allow-Headers"), errorFormatHeader) {
		t.Fatalf("preflight: %d %q", w.Code, w.Header().Get("Access-Control-Allow-Headers"))
	}
}

func expiredToken(t *testing.T) string {
	t.Helper()
	encode := base64.RawURLEncoding.EncodeToString
	claims, err := json.Marshal(TokenClaims{ID: "usr_old", Exp: time.Now().Add(-time.Minute).Unix()})
	if err != nil {
		t.Fatal(err)
	}
	unsigned := encode([]byte(`{"alg":"HS256","typ":"JWT"}`)) + "." + encode(claims)
	mac := hmac.New(sha256.New, jwtSecret)
	mac.Write([]byte(unsigned))
	return unsigned + "." + encode(mac.Sum(nil))
}

func TestAuthMiddlewareErrorCodes(t *testing.T) {
	withTestDB(t)
	mux := http.NewServeMux()
	mux.Handle("GET /private", AuthMiddleware(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {})))
	h := apiHandler(mux)

	orphaned, err := GenerateToken("usr_gone", "gone@example.test", "Gone", true)
	if err != nil {
		t.Fatal(err)
	}
	tests := []struct {
		name, token, code, message string
	}{
		{"no token", "", "AUTH_REQUIRED", "Unauthorized: Authorization token is required"},
		{"bad token", "not-a-token", "SESSION_EXPIRED", "Unauthorized: invalid token format"},
		{"expired token", expiredToken(t), "SESSION_EXPIRED", "Unauthorized: token has expired"},
		{"deleted account", orphaned, "SESSION_EXPIRED", "Unauthorized: this account no longer exists"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			header := http.Header{}
			if tt.token != "" {
				header.Set("Authorization", "Bearer "+tt.token)
			}
			plain := serve(h, "GET", "/private", header)
			if plain.Code != 401 || plain.Body.String() != tt.message+"\n" {
				t.Fatalf("plain: %d %q", plain.Code, plain.Body.String())
			}
			header.Set(errorFormatHeader, "json")
			expectError(t, serve(h, "GET", "/private", header), 401, tt.code, tt.message)
		})
	}

	// The token query parameter, which WebSocket upgrades use, still counts.
	expectError(t, serve(h, "GET", "/private?token=bad", wantsJSON), 401, "SESSION_EXPIRED", "Unauthorized: invalid token format")
}
