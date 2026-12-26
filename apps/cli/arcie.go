package main

// Arcie, the Arena's guide, drawn as a small retro TV for the terminal. The
// drawing is a pure function of a face, so the animation on the home screen and
// the still pictures after a command come from the same place.

import (
	"math/rand/v2"
	"strings"
	"time"

	"github.com/charmbracelet/lipgloss"
)

type arcieFace struct {
	eyes  string // "open", "half", "closed", "happy" or "sad"
	look  int    // -1 left, 0 ahead, 1 right
	mouth string // "smile", "grin", "gasp" or "frown"
}

var arcieIdle = arcieFace{eyes: "open", mouth: "smile"}

// Arcie is solid: a filled cabinet around a lit screen, with his face in dark
// ink on it. The cabinet is block characters rather than a background colour, so
// he keeps his shape with colour switched off.
var (
	colorScreen = arenaColor("#FFE3CC", "#FFD4B0")
	colorFace   = arenaColor("#2A150B", "#2A150B")

	styleTVBody   = lipgloss.NewStyle().Foreground(colorTV)
	styleTVKnob   = lipgloss.NewStyle().Foreground(colorFace).Background(colorTV).Bold(true)
	styleTVEdge   = lipgloss.NewStyle().Foreground(colorTVEdge)
	styleTVFace   = lipgloss.NewStyle().Foreground(colorFace).Background(colorScreen).Bold(true)
	styleTVSignal = lipgloss.NewStyle().Foreground(colorAccent).Bold(true)
)

// The screen is eleven columns wide. Every row below is exactly that, so the
// cabinet stays square whatever he is doing.
var arcieEyes = map[string]string{
	"open":   "   ●   ●   ",
	"half":   "   ▄   ▄   ",
	"closed": "   ─   ─   ",
	"happy":  "   ^   ^   ",
	"sad":    "   •   •   ",
}

var arcieMouths = map[string]string{
	"smile": "   ╰───╯   ",
	"grin":  "   ╰▀▀▀╯   ",
	"gasp":  "     O     ",
	"frown": "   ╭───╮   ",
}

// His eyebrows follow the mouth: raised arches, or tipped up in the middle when
// he is sorry.
const (
	arcieBrows      = "  ╭─╮ ╭─╮  "
	arcieBrowsSorry = "   ╱   ╲   "
)

// shiftEyes moves the eyes a column left or right inside the screen.
func shiftEyes(row string, look int) string {
	runes := []rune(row)
	switch {
	case look < 0:
		return string(runes[1:]) + " "
	case look > 0:
		return " " + string(runes[:len(runes)-1])
	}
	return row
}

// arcieArt returns the drawing as lines of equal width.
func arcieArt(face arcieFace) []string {
	body, edge, screen := styleTVBody.Render, styleTVEdge.Render, styleTVFace.Render
	brows := arcieBrows
	if face.mouth == "frown" {
		brows = arcieBrowsSorry
	}
	row := func(inside, knob string) string {
		return body("██") + screen(inside) + styleTVKnob.Render(" "+knob+"  ")
	}
	return []string{
		"    " + styleTVSignal.Render("●") + "       " + styleTVSignal.Render("●") + "    ",
		"     " + edge("▀▄") + "   " + edge("▄▀") + "     ",
		body("▄███████████████▄"),
		row(shiftEyes(brows, face.look), "◉"),
		row(shiftEyes(arcieEyes[face.eyes], face.look), "◉"),
		row(arcieMouths[face.mouth], "≡"),
		body("▀███████████████▀"),
		"   " + edge("▀▀▀") + "     " + edge("▀▀▀") + "   ",
	}
}

// arcieSays draws him with a few lines of text at his side, or under him when
// the terminal is too narrow for both.
func arcieSays(face arcieFace, width int, text []string) string {
	art := arcieArt(face)
	const gap = 3
	side := width - lipgloss.Width(art[2]) - gap
	var b strings.Builder
	if side < 30 {
		for _, line := range append(art, text...) {
			b.WriteString(clip(line, width) + "\n")
		}
		return b.String()
	}
	top := max(0, (len(art)-len(text))/2)
	for i := range max(len(art), top+len(text)) {
		line := strings.Repeat(" ", lipgloss.Width(art[2]))
		if i < len(art) {
			line = art[i]
		}
		if t := i - top; t >= 0 && t < len(text) {
			line += strings.Repeat(" ", gap) + clip(text[t], side)
		}
		b.WriteString(line + "\n")
	}
	return b.String()
}

func clip(line string, width int) string {
	if width <= 0 || lipgloss.Width(line) <= width {
		return line
	}
	return lipgloss.NewStyle().MaxWidth(width).Render(line)
}

// arcieAnimator decides his face over time: a blink every few seconds, now and
// then a double one, and a glance to each side.
type arcieAnimator struct {
	frames []arcieFrame
	until  time.Time
	face   arcieFace
}

type arcieFrame struct {
	face arcieFace
	hold time.Duration
}

func blinkFrames() []arcieFrame {
	with := func(eyes string, ms int) arcieFrame {
		return arcieFrame{arcieFace{eyes: eyes, mouth: "smile"}, time.Duration(ms) * time.Millisecond}
	}
	return []arcieFrame{with("half", 60), with("closed", 90), with("half", 60)}
}

func glanceFrames() []arcieFrame {
	return []arcieFrame{
		{arcieFace{eyes: "open", look: -1, mouth: "smile"}, 700 * time.Millisecond},
		{arcieFace{eyes: "open", look: 1, mouth: "smile"}, 700 * time.Millisecond},
	}
}

// at returns the face for the moment, and whether it differs from the last one.
func (a *arcieAnimator) at(now time.Time) (arcieFace, bool) {
	if now.Before(a.until) {
		return a.face, false
	}
	next, hold := arcieIdle, time.Duration(1800+rand.IntN(2600))*time.Millisecond
	switch {
	case len(a.frames) > 0:
		next, hold, a.frames = a.frames[0].face, a.frames[0].hold, a.frames[1:]
	case a.until.IsZero():
		// The first look at him is always the resting face.
	case rand.IntN(5) == 0:
		a.frames = glanceFrames()
		next, hold = arcieIdle, 0
	case a.face == arcieIdle:
		a.frames = blinkFrames()
		if rand.IntN(5) == 0 {
			a.frames = append(append(a.frames, arcieFrame{arcieIdle, 120 * time.Millisecond}), blinkFrames()...)
		}
		next, hold = arcieIdle, 0
	}
	changed := next != a.face
	a.face, a.until = next, now.Add(hold)
	return next, changed
}
