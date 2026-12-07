package aigen

import (
	"strings"
	"unicode"
	"unicode/utf8"
)

// TypedInPrompt reports whether value appears in the user's description as a
// whole token. It is the provenance rule for catalog params marked FromPrompt
// (a repository, a branch, a path, a start command, a port): a model may carry
// such a value from the description to the node, and nothing else.
//
// A plain substring test is not enough. From "https://github.com/acme/app-staging"
// a model could return "https://github.com/acme/app", a different repository that
// is a substring of the one the user typed. So the characters on both sides of a
// match must separate tokens. The match is case-sensitive and exact.
func TypedInPrompt(prompt, value string) bool {
	if value == "" {
		return false
	}
	for from := 0; ; {
		i := strings.Index(prompt[from:], value)
		if i < 0 {
			return false
		}
		start := from + i
		end := start + len(value)
		if startsToken(prompt[:start], value) && endsToken(prompt[end:]) {
			return true
		}
		from = start + 1
	}
}

// startsToken reports whether a match preceded by before begins a token.
func startsToken(before, value string) bool {
	if before == "" {
		return true
	}
	r, _ := utf8.DecodeLastRuneInString(before)
	switch {
	case unicode.IsSpace(r), strings.ContainsRune("\"'`([{<=,", r):
		return true
	case r == ':':
		// "port:8080" is a value after a label. "https://host/x" is not the path
		// "//host/x".
		return !strings.HasPrefix(value, "/")
	}
	return isQuotePunct(r)
}

// endsToken reports whether a match followed by after ends a token.
func endsToken(after string) bool {
	if after == "" {
		return true
	}
	r, size := utf8.DecodeRuneInString(after)
	switch {
	case unicode.IsSpace(r), strings.ContainsRune("\"'`)]}>,;!?", r):
		return true
	case r == '.' || r == ':':
		// Sentence punctuation only: "repo.git." ends the repository, while
		// "repo.git" does not end "repo".
		next, _ := utf8.DecodeRuneInString(after[size:])
		return after[size:] == "" || unicode.IsSpace(next) || strings.ContainsRune("\"'`)]}>", next)
	}
	return isQuotePunct(r)
}

// isQuotePunct covers the typographic quotes and dashes that editors and phones
// substitute for plain ones.
func isQuotePunct(r rune) bool {
	return strings.ContainsRune("‘’“”«»–—", r)
}
