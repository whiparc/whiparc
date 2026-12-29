package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"log"
	"net"
	"net/http"
	"runtime/debug"
	"strings"
)

// How the API reports errors.
//
// Handlers written before error codes existed answer with a plain-text sentence
// (http.Error), and older web screens show that text as it is. So the JSON form
// is opt-in: a request that sends "X-Whiparc-Errors: json" gets every error as
//
//	{"error": "...", "code": "...", "status": 404, "request_id": "...", "details": {}}
//
// and any other request gets exactly the body it always did. The conversion is
// done by ErrorHandling, around the whole mux, so handlers need no changes.
//
// A handler with no older callers writes JSON directly with writeError. One that
// must keep its plain-text body but wants a specific code uses plainError.

const (
	requestIDHeader   = "X-Request-Id"
	errorFormatHeader = "X-Whiparc-Errors"
)

const (
	codeAuthRequired   = "AUTH_REQUIRED"
	codeSessionExpired = "SESSION_EXPIRED"
	codeCaseLocked     = "CASE_LOCKED"
	codeCaseNotFound   = "CASE_NOT_FOUND"
	codeHandleInvalid  = "HANDLE_INVALID"
	codeHandleTaken    = "HANDLE_TAKEN"

	codeAttemptNotFound = "ATTEMPT_NOT_FOUND"
	codeCanvasInvalid   = "CANVAS_INVALID"
	codeCanvasConflict  = "CANVAS_CONFLICT"
	codeAttemptClosed   = "ATTEMPT_CLOSED"
	codeChecksBusy      = "CHECKS_BUSY"
	codeCaseNotPlayable = "CASE_NOT_PLAYABLE"
	codePlanRequired    = "PLAN_REQUIRED"
	codeHostedTimeUsed  = "HOSTED_TIME_USED"
	codeRunLimit        = "RUN_LIMIT"
	codeRunInProgress   = "RUN_IN_PROGRESS"
	codeHintLimit       = "HINT_LIMIT"
	codeInternal        = "INTERNAL"
)

// maxLoggedErrorBytes bounds how much of a 5xx body is copied into the log.
const maxLoggedErrorBytes = 500

// defaultErrorCode is the code for an error whose handler did not name one.
func defaultErrorCode(status int) string {
	switch status {
	case http.StatusBadRequest:
		return "BAD_REQUEST"
	case http.StatusUnauthorized:
		return "UNAUTHORIZED"
	case http.StatusPaymentRequired:
		return "PAYMENT_REQUIRED"
	case http.StatusForbidden:
		return "FORBIDDEN"
	case http.StatusNotFound:
		return "NOT_FOUND"
	case http.StatusMethodNotAllowed:
		return "METHOD_NOT_ALLOWED"
	case http.StatusConflict:
		return "CONFLICT"
	case http.StatusGone:
		return "GONE"
	case http.StatusRequestEntityTooLarge:
		return "PAYLOAD_TOO_LARGE"
	case http.StatusUnsupportedMediaType:
		return "UNSUPPORTED_MEDIA_TYPE"
	case http.StatusUnprocessableEntity:
		return "UNPROCESSABLE"
	case http.StatusTooManyRequests:
		return "RATE_LIMITED"
	case http.StatusInternalServerError:
		return codeInternal
	case http.StatusNotImplemented:
		return "NOT_IMPLEMENTED"
	case http.StatusBadGateway:
		return "BAD_GATEWAY"
	case http.StatusServiceUnavailable:
		return "UNAVAILABLE"
	case http.StatusGatewayTimeout:
		return "GATEWAY_TIMEOUT"
	}
	if status >= 500 {
		return codeInternal
	}
	return "BAD_REQUEST"
}

type errorBody struct {
	Error     string `json:"error"`
	Code      string `json:"code"`
	Status    int    `json:"status"`
	RequestID string `json:"request_id"`
	Details   any    `json:"details"`
}

// writeError writes the JSON error body, whatever the request asked for. An
// empty code or message is filled in from the status.
func writeError(w http.ResponseWriter, status int, code, message string, details any) {
	if code == "" {
		code = defaultErrorCode(status)
	}
	if message == "" {
		message = http.StatusText(status)
	}
	if details == nil {
		details = map[string]any{}
	}
	h := w.Header()
	h.Del("Content-Length")
	h.Set("X-Content-Type-Options", "nosniff")
	writeJSONStatus(w, status, errorBody{
		Error:     message,
		Code:      code,
		Status:    status,
		RequestID: h.Get(requestIDHeader),
		Details:   details,
	})
}

// plainError is http.Error with a code attached: the plain-text body is
// unchanged, and a caller that asked for JSON gets code instead of the status's
// default.
func plainError(w http.ResponseWriter, message string, status int, code string) {
	if ew, ok := w.(*errorResponseWriter); ok {
		ew.code = code
	}
	http.Error(w, message, status)
}

// errorResponseWriter watches a response go past. When the caller asked for
// JSON errors it holds an error response back until the handler returns, so
// finish can rewrite it; everything else passes straight through.
type errorResponseWriter struct {
	http.ResponseWriter
	asJSON   bool
	code     string        // set by plainError
	status   int           // 0 until the handler writes the header
	held     *bytes.Buffer // non-nil while an error response is held back
	excerpt  []byte        // start of a 5xx body, for the log
	sent     bool          // the header has gone to the client
	hijacked bool
}

func (w *errorResponseWriter) WriteHeader(status int) {
	if status >= 100 && status < 200 && status != http.StatusSwitchingProtocols {
		w.ResponseWriter.WriteHeader(status)
		return
	}
	if w.held != nil {
		return
	}
	if w.status == 0 {
		w.status = status
		if w.asJSON && status >= 400 && rewritableContentType(w.Header().Get("Content-Type")) {
			w.held = &bytes.Buffer{}
			return
		}
	}
	w.sent = true
	w.ResponseWriter.WriteHeader(status)
}

func (w *errorResponseWriter) Write(b []byte) (int, error) {
	if w.status == 0 {
		w.WriteHeader(http.StatusOK)
	}
	if w.status >= 500 {
		if room := maxLoggedErrorBytes - len(w.excerpt); room > 0 {
			w.excerpt = append(w.excerpt, b[:min(room, len(b))]...)
		}
	}
	if w.held != nil {
		return w.held.Write(b)
	}
	return w.ResponseWriter.Write(b)
}

// Flush, Hijack and Unwrap keep what the underlying writer can do visible
// through the wrapper; the WebSocket upgrader needs Hijack.
func (w *errorResponseWriter) Flush() {
	if w.held != nil {
		return
	}
	if f, ok := w.ResponseWriter.(http.Flusher); ok {
		if w.status == 0 {
			w.WriteHeader(http.StatusOK)
		}
		f.Flush()
	}
}

func (w *errorResponseWriter) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	h, ok := w.ResponseWriter.(http.Hijacker)
	if !ok {
		return nil, nil, errors.New("the response writer cannot be hijacked")
	}
	conn, rw, err := h.Hijack()
	if err == nil {
		w.hijacked = true
	}
	return conn, rw, err
}

func (w *errorResponseWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }

func rewritableContentType(contentType string) bool {
	return contentType == "" ||
		strings.HasPrefix(contentType, "text/plain") ||
		strings.HasPrefix(contentType, "application/json")
}

// finish sends a held error response as JSON. A body that is already a JSON
// object keeps all its fields and only gains the ones it is missing, so
// responses that carry extra data (blockers, notes, current_version) still do.
func (w *errorResponseWriter) finish() {
	if w.held == nil {
		return
	}
	raw := w.held.Bytes()
	w.held = nil
	w.sent = true
	out := w.ResponseWriter

	var obj map[string]any
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	if err := dec.Decode(&obj); err != nil || obj == nil {
		if strings.HasPrefix(out.Header().Get("Content-Type"), "application/json") {
			// JSON, but not an object: there is nowhere to add fields.
			out.WriteHeader(w.status)
			_, _ = out.Write(raw)
			return
		}
		writeError(out, w.status, w.code, strings.TrimSpace(string(raw)), nil)
		return
	}

	_, hasCode := obj["code"]
	_, hasRequestID := obj["request_id"]
	if hasCode && hasRequestID {
		out.WriteHeader(w.status)
		_, _ = out.Write(raw)
		return
	}

	message := http.StatusText(w.status)
	if m, ok := obj["message"].(string); ok && m != "" {
		message = m
	}
	code := w.code
	if code == "" {
		code = defaultErrorCode(w.status)
	}
	for key, value := range map[string]any{
		"error":      message,
		"code":       code,
		"status":     w.status,
		"request_id": out.Header().Get(requestIDHeader),
		"details":    map[string]any{},
	} {
		if _, present := obj[key]; !present {
			obj[key] = value
		}
	}
	out.Header().Del("Content-Length")
	writeJSONStatus(out, w.status, obj)
}

// ErrorHandling wraps the mux: it gives each request an id, converts errors to
// JSON for callers that ask, turns a panic into a 500, and logs every 5xx with
// the request id. It does not change the status of any response a handler wrote.
//
// The log names the matched route rather than the URL, because some paths and
// query strings carry tokens.
func ErrorHandling(next http.Handler) http.Handler {
	return http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		requestID := generateRandomHex(8)
		rw.Header().Set(requestIDHeader, requestID)
		rw.Header().Set("Access-Control-Expose-Headers", requestIDHeader)
		w := &errorResponseWriter{
			ResponseWriter: rw,
			asJSON:         strings.EqualFold(r.Header.Get(errorFormatHeader), "json"),
		}

		defer func() {
			p := recover()
			if p == nil {
				return
			}
			if p == http.ErrAbortHandler {
				panic(p)
			}
			log.Printf("[HTTP] panic request_id=%s method=%s route=%q: %v\n%s", requestID, r.Method, r.Pattern, p, debug.Stack())
			switch {
			case w.hijacked:
			case w.sent:
				// Part of another response is already out. Drop the connection so
				// the client does not take it for a complete one.
				panic(http.ErrAbortHandler)
			case w.asJSON:
				writeError(rw, http.StatusInternalServerError, codeInternal, "Something went wrong. Please try again.", nil)
			default:
				http.Error(rw, "Something went wrong. Please try again.", http.StatusInternalServerError)
			}
		}()

		next.ServeHTTP(w, r)
		w.finish()
		if w.status >= 500 {
			log.Printf("[HTTP] %d request_id=%s method=%s route=%q: %q", w.status, requestID, r.Method, r.Pattern, bytes.TrimSpace(w.excerpt))
		}
	})
}
