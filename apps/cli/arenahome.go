package main

// The home screen: `whiparc` or `whiparc arena` in a terminal. Arcie sits at the
// top and blinks; below are the problem of the day, the case list and the
// sandbox. Anything that prints as it goes (pairing, a local run) leaves the
// screen, runs, and comes back.

import (
	"bufio"
	"errors"
	"fmt"
	"os"
	"strings"
	"time"

	tea "github.com/charmbracelet/bubbletea"
	"github.com/charmbracelet/lipgloss"
	"golang.org/x/term"
)

type homeAction struct {
	kind string // "", "login", "logout", "play", "connect", "sandbox-up", "sandbox-down"
	slug string
}

type homeLoaded struct {
	me       arenaMe
	signedIn bool
	problem  string
}

type (
	homeSandbox string
	homeTick    time.Time
)

type homeModel struct {
	homeLoaded
	loading bool
	sandbox string
	arcie   arcieAnimator
	face    arcieFace
	inCases bool
	cursor  int
	note    string
	width   int
	action  homeAction
}

func newHome() homeModel {
	return homeModel{loading: true, face: arcieIdle}
}

func loadHome() tea.Msg {
	me, err := arenaFetch()
	switch {
	case errors.Is(err, errArenaSignedOut):
		return homeLoaded{}
	case err != nil:
		// Signed in, as far as anyone knows: the server just could not say.
		_, noSession := arenaSession()
		return homeLoaded{signedIn: noSession == nil, problem: err.Error()}
	}
	return homeLoaded{me: me, signedIn: true}
}

// tickAfter wakes the screen when Arcie's face is next due to change.
func tickAfter(until time.Time) tea.Cmd {
	return tea.Tick(max(10*time.Millisecond, time.Until(until)), func(t time.Time) tea.Msg { return homeTick(t) })
}

func (m homeModel) Init() tea.Cmd {
	return tea.Batch(loadHome,
		func() tea.Msg { return homeSandbox(arenaSandboxState()) },
		func() tea.Msg { return homeTick(time.Now()) })
}

type homeItem struct {
	id, label, detail string
}

func (m homeModel) items() []homeItem {
	quit := homeItem{id: "quit", label: "Quit"}
	if m.loading {
		return []homeItem{quit}
	}
	if !m.signedIn {
		return []homeItem{{"login", "Sign in", "pair this computer with your Arena account"}, quit}
	}
	var items []homeItem
	if c, ok := m.me.daily(); ok {
		items = append(items, homeItem{"daily", "Problem of the day", fmt.Sprintf("%02d %s", c.Num, c.Title)})
	}
	items = append(items, homeItem{"top", "Whiparc Top 15", fmt.Sprintf("%d open", len(m.me.Cases))})
	switch m.sandbox {
	case "running":
		items = append(items, homeItem{"sandbox-down", "Stop local sandbox", "running"})
	case "stopped":
		items = append(items, homeItem{"sandbox-up", "Start local sandbox", "stopped"})
	case "no docker":
		items = append(items, homeItem{"nodocker", "Local sandbox", "start Docker to play on this computer"})
	default:
		items = append(items, homeItem{"checking", "Local sandbox", "checking"})
	}
	connect := homeItem{"connect", "Connect for web Runs", "the website's Run uses this computer"}
	return append(items, connect, homeItem{id: "logout", label: "Sign out"}, quit)
}

func (m homeModel) rows() int {
	if m.inCases {
		return min(arenaTop, len(m.me.Cases))
	}
	return len(m.items())
}

// chosen is the case under the cursor, if it is on one.
func (m homeModel) chosen() (arenaCase, bool) {
	if m.inCases {
		if m.cursor < len(m.me.Cases) {
			return m.me.Cases[m.cursor], true
		}
		return arenaCase{}, false
	}
	if items := m.items(); m.cursor < len(items) && items[m.cursor].id == "daily" {
		return m.me.daily()
	}
	return arenaCase{}, false
}

func (m homeModel) Update(msg tea.Msg) (tea.Model, tea.Cmd) {
	switch msg := msg.(type) {
	case tea.WindowSizeMsg:
		m.width = msg.Width
	case homeLoaded:
		m.homeLoaded, m.loading, m.cursor, m.inCases = msg, false, 0, false
	case homeSandbox:
		m.sandbox = string(msg)
	case homeTick:
		m.face, _ = m.arcie.at(time.Time(msg))
		return m, tickAfter(m.arcie.until)
	case tea.KeyMsg:
		return m.key(msg.String())
	}
	return m, nil
}

func (m homeModel) key(key string) (tea.Model, tea.Cmd) {
	switch key {
	case "ctrl+c", "q":
		return m, tea.Quit
	case "esc", "left", "h":
		if m.inCases {
			m.inCases, m.cursor, m.note = false, 0, ""
		} else if key == "esc" {
			return m, tea.Quit
		}
	case "up", "k":
		n := max(m.rows(), 1)
		m.cursor = (m.cursor + n - 1) % n
	case "down", "j":
		m.cursor = (m.cursor + 1) % max(m.rows(), 1)
	case "p":
		if c, ok := m.chosen(); ok {
			m.action = homeAction{"play", c.Slug}
			return m, tea.Quit
		}
	case "enter", "right", "l":
		if c, ok := m.chosen(); ok {
			said, err := m.me.open(c)
			if err != nil {
				said = err.Error()
			}
			m.note = said
			return m, nil
		}
		items := m.items()
		if m.inCases || m.cursor >= len(items) {
			return m, nil
		}
		switch id := items[m.cursor].id; id {
		case "top":
			if len(m.me.Cases) > 0 {
				m.inCases, m.cursor, m.note = true, 0, ""
			}
		case "login", "logout", "connect", "sandbox-up", "sandbox-down":
			m.action = homeAction{kind: id}
			return m, tea.Quit
		case "quit":
			return m, tea.Quit
		}
	}
	return m, nil
}

// line is what Arcie says.
func (m homeModel) line() string {
	switch {
	case m.loading:
		return "Warming up the tube."
	case m.problem != "":
		return m.problem
	case !m.signedIn:
		return "I can't see who you are from here. Sign in and I'll pull your file."
	case m.me.outOfHosted():
		return "The website is out of Runs for you. Your own machine isn't. Press p on a case."
	case m.sandbox == "no docker":
		return "Start Docker and you can run cases right here."
	}
	return "Pick a case. Enter opens it in your browser, p runs it on this machine."
}

func (m homeModel) header(width int) string {
	facts := []string{styleAccent.Render("WHIPARC ARENA") + styleMuted.Render("  "+version)}
	switch {
	case m.loading:
		facts = append(facts, styleMuted.Render("Loading your case files"))
	case !m.signedIn:
		facts = append(facts, styleMuted.Render("Not signed in"))
	case m.problem == "":
		facts = append(facts,
			styleInk.Render(m.me.name())+styleMuted.Render("  "+m.me.Plan+" plan"),
			styleInk.Render(m.me.standing()),
			styleMuted.Render("Web: "+m.me.limits()))
	}
	// What he says, wrapped to the room beside him.
	said := lipgloss.NewStyle().Foreground(colorInk2).Width(max(30, width-26)).Render(m.line())
	facts = append(facts, "")
	facts = append(facts, strings.Split(said, "\n")...)

	face := m.face
	if m.problem != "" {
		face.mouth = "frown"
	}
	return lipgloss.NewStyle().Border(lipgloss.RoundedBorder()).BorderForeground(colorBorder).
		Padding(0, 1).Width(width - 2).Render(strings.TrimRight(arcieSays(face, width-4, facts), "\n"))
}

func (m homeModel) View() string {
	width := m.width
	if width <= 0 {
		width = 80
	}
	width = min(width, 90)

	var b strings.Builder
	b.WriteString(m.header(width) + "\n\n")

	cursor := func(i int) string {
		if i == m.cursor {
			return styleAccent.Render(" ▸ ")
		}
		return "   "
	}
	pick := func(i int, s string) string {
		if i == m.cursor {
			return styleAccent.Render(s)
		}
		return styleInk.Render(s)
	}
	keys := "↑↓ move   enter choose   p play here   q quit"
	if m.inCases {
		b.WriteString(" " + styleAccent.Render("* WHIPARC TOP 15 *") + "\n")
		for i, c := range m.me.Cases[:m.rows()] {
			mark := " "
			if c.Status == "solved" {
				mark = styleSuccess.Render("✓")
			}
			detail := fmt.Sprintf("  %s · %d", c.Difficulty, c.Points)
			if c.Status == "locked" {
				detail += " · locked"
			}
			row := cursor(i) + mark + " " + pick(i, fmt.Sprintf("%02d  %s", c.Num, c.Title)) + styleMuted.Render(detail)
			b.WriteString(clip(row, width) + "\n")
		}
		keys = "↑↓ move   enter open in browser   p play here   esc back   q quit"
	} else {
		for i, item := range m.items() {
			row := cursor(i) + pick(i, padCell(item.label, 22)) + styleMuted.Render(item.detail)
			b.WriteString(clip(row, width) + "\n")
		}
	}
	if m.note != "" {
		b.WriteString("\n " + styleInfo.Render(m.note) + "\n")
	}
	b.WriteString("\n " + clip(styleMuted.Render(keys), width-1) + "\n")
	return b.String()
}

// interactive says whether there is a person at a terminal to show a screen to.
func interactive() bool {
	return term.IsTerminal(int(os.Stdin.Fd())) && term.IsTerminal(int(os.Stdout.Fd()))
}

// runHome shows the home screen until the player quits it.
func runHome() error {
	for {
		got, err := tea.NewProgram(newHome(), tea.WithAltScreen()).Run()
		if err != nil {
			return err
		}
		action := got.(homeModel).action
		switch action.kind {
		case "":
			return nil
		case "login":
			err = arenaPair()
		case "logout":
			err = arenaLogout()
		case "play":
			err = arenaPlay(action.slug)
		case "connect":
			err = arenaConnectUntilInterrupted()
		case "sandbox-up":
			err = arenaSandboxUp()
		case "sandbox-down":
			err = arenaSandboxDown()
		}
		if err != nil {
			printError("%v", err)
		}
		fmt.Print(styleMuted.Render("\nPress Enter to go back. "))
		if _, err := bufio.NewReader(os.Stdin).ReadString('\n'); err != nil {
			return nil
		}
	}
}
