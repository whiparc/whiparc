package main

import "strings"

// Notes are the one place a model's free text reaches the user, as plain facts
// under "Not included". The second real run showed how that goes wrong: after one
// prompt instruction about notes, buildable answers carrying notes went from 16 to
// 50, and some described what was built, repeated that nothing was given, or
// claimed a value had been set when the server had blanked it.
//
// noisyNote is a rough, repeatable test for the two kinds the prompt now forbids.
// It is a heuristic and will miss some and flag a few fair ones, so the report
// shows it next to the count of notes and the notes themselves are still read by
// hand. Its use is comparing runs: apply it to a saved results file.

// topics are subjects a note must not raise unless the description did. Each
// lists the words that show up in a note and the words that show the description
// raised the subject.
var noteTopics = []struct {
	inNote, inPrompt []string
}{
	{[]string{"password", "passwd"}, []string{"password", "passwd"}},
	// A private repository implies credentials, so a prompt that says so has raised them.
	{[]string{"credential", "token", "secret"}, []string{"credential", "token", "secret", "private"}},
	{[]string{"ssh key", "private key"}, []string{"ssh key", "private key", "key pair"}},
	{[]string{"command", "script"}, []string{"command", "script", "run "}},
}

// bannedPhrases are the ways a note says a default was used, that a value was not
// given, that the model set one, or what it built.
var bannedPhrases = []string{
	"not specified", "not provided", "was not given", "were not given", "none was specified", "none were provided",
	"as none", "was assumed", "assumed for", "defaulted", "default port", "default was", "default value",
	"as requested", "copied as", "picked automatically", "was picked", "were provided", "was provided",
	"created a ", "created the ", "i built", "installs the", "can be added", "you can add",
}

// noisyNote reports whether a note on a buildable answer breaks the notes rule.
func noisyNote(prompt, note string) bool {
	n, p := strings.ToLower(note), strings.ToLower(prompt)
	for _, phrase := range bannedPhrases {
		if strings.Contains(n, phrase) {
			return true
		}
	}
	for _, t := range noteTopics {
		inNote, inPrompt := false, false
		for _, w := range t.inNote {
			inNote = inNote || strings.Contains(n, w)
		}
		for _, w := range t.inPrompt {
			inPrompt = inPrompt || strings.Contains(p, w)
		}
		if inNote && !inPrompt {
			return true
		}
	}
	return false
}
