package main

// Looking around the Arena from the terminal once this computer is paired: the
// player's standing and limits, the case list, the problem of the day, opening
// a case in the browser, and the sandbox that local play runs in.

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/spf13/cobra"
)

const arenaTop = 15

type arenaCase struct {
	Slug       string `json:"slug"`
	Num        int    `json:"num"`
	Title      string `json:"title"`
	Category   string `json:"category"`
	Difficulty string `json:"difficulty"`
	Points     int    `json:"points"`
	// Status is "solved", "current" or "locked".
	Status string `json:"status"`
}

// arenaMe is GET /api/arena/cli/me: the open cases and where the player stands.
type arenaMe struct {
	Handle *string `json:"handle"`
	Plan   string  `json:"plan"`
	Points struct {
		Season int `json:"season"`
		Total  int `json:"total"`
	} `json:"points"`
	Rank   *int `json:"rank"`
	Solved int  `json:"solved"`
	Streak int  `json:"streak"`
	// Hosted is nil for a player with no hosted time limit.
	Hosted *struct {
		MinutesLeft int `json:"minutes_left"`
		MinutesCap  int `json:"minutes_cap"`
	} `json:"hosted"`
	// Runs are the website's. A Limit of 0 means there is none.
	Runs struct {
		Used  int `json:"used"`
		Limit int `json:"limit"`
	} `json:"runs"`
	Daily *struct {
		Slug     string    `json:"slug"`
		Bonus    int       `json:"bonus"`
		Done     bool      `json:"done"`
		ResetsAt time.Time `json:"resets_at"`
	} `json:"daily"`
	Cases  []arenaCase `json:"cases"`
	WebURL string      `json:"web_url"`
}

// find takes a case's number or slug.
func (m arenaMe) find(name string) (arenaCase, bool) {
	num, err := strconv.Atoi(name)
	for _, c := range m.Cases {
		if c.Slug == name || err == nil && c.Num == num {
			return c, true
		}
	}
	return arenaCase{}, false
}

func (m arenaMe) daily() (arenaCase, bool) {
	if m.Daily == nil {
		return arenaCase{}, false
	}
	return m.find(m.Daily.Slug)
}

func (m arenaMe) name() string {
	if m.Handle == nil || *m.Handle == "" {
		return "no handle yet"
	}
	return *m.Handle
}

func (m arenaMe) standing() string {
	rank := "unranked"
	if m.Rank != nil {
		rank = fmt.Sprintf("rank %d", *m.Rank)
	}
	return fmt.Sprintf("%d points · %s · %d solved · streak %d", m.Points.Total, rank, m.Solved, m.Streak)
}

// outOfHosted says whether the website has no Run left to give this player.
func (m arenaMe) outOfHosted() bool {
	return m.Runs.Limit > 0 && m.Runs.Used >= m.Runs.Limit || m.Hosted != nil && m.Hosted.MinutesLeft == 0
}

// limits is what is left on the website, in words.
func (m arenaMe) limits() string {
	said := "no daily Run limit"
	if m.Runs.Limit > 0 {
		said = fmt.Sprintf("%d of %d Runs left today", max(0, m.Runs.Limit-m.Runs.Used), m.Runs.Limit)
	}
	if m.Hosted != nil {
		said += fmt.Sprintf(" · %d of %d hosted minutes left", m.Hosted.MinutesLeft, m.Hosted.MinutesCap)
	}
	return said
}

const arenaLocalHint = "This computer has no limit: whiparc arena play <case>, or whiparc arena connect for the website's Run"

var errArenaSignedOut = errors.New("sign in first with: whiparc arena login")

// arenaSession is this computer's pairing, with the server it was made for.
func arenaSession() (arenaLogin, error) {
	var login arenaLogin
	path, err := arenaLoginPath()
	if err != nil {
		return login, err
	}
	raw, err := os.ReadFile(path)
	if err != nil || json.Unmarshal(raw, &login) != nil || login.Token == "" {
		return arenaLogin{}, errArenaSignedOut
	}
	// The token goes only to the server that issued it, so the pairing decides
	// which server is used. The saved config may name another one (the installed
	// CLI writes its own), and only an explicit --api-url argues with the pairing.
	if api := strings.TrimRight(apiURLFlag, "/"); api != "" && api != login.APIURL {
		return arenaLogin{}, fmt.Errorf("you are signed in to %s: run whiparc arena login again for %s", login.APIURL, api)
	}
	return login, nil
}

// arenaFetch gets the signed-in player's view of the Arena.
func arenaFetch() (arenaMe, error) {
	var me arenaMe
	login, err := arenaSession()
	if err != nil {
		return me, err
	}
	status, err := arenaCall(http.MethodGet, login.APIURL+"/api/arena/cli/me", login.Token, nil, &me)
	switch status {
	case http.StatusUnauthorized:
		return me, errArenaSignedOut
	case http.StatusNotFound:
		return me, errors.New("this server is older than your CLI: it has no case list for it yet")
	}
	return me, err
}

// caseURL is the case's page on the website. The address comes from the server,
// so only a web address is ever handed to the system to open.
func (m arenaMe) caseURL(slug string) (string, error) {
	web, err := url.Parse(m.WebURL)
	if err != nil || web.Scheme != "https" && web.Scheme != "http" || web.Host == "" {
		return "", errors.New("the server gave no website address")
	}
	return web.Scheme + "://" + web.Host + "/arena/archive/" + url.PathEscape(slug), nil
}

// openBrowser is replaced in tests.
var openBrowser = func(address string) error {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", address)
	case "darwin":
		cmd = exec.Command("open", address)
	default:
		cmd = exec.Command("xdg-open", address)
	}
	if err := cmd.Start(); err != nil {
		return err
	}
	go func() { _ = cmd.Wait() }()
	return nil
}

// open opens a case in the browser and says where it went. The address is
// printed either way, for a computer with no browser to open.
func (m arenaMe) open(c arenaCase) (string, error) {
	address, err := m.caseURL(c.Slug)
	if err != nil {
		return "", err
	}
	if err := openBrowser(address); err != nil {
		return "Open this in your browser: " + address, nil
	}
	return "Opened in your browser: " + address, nil
}

// arenaSandboxState is "running", "stopped" or "no docker".
func arenaSandboxState() string {
	if err := exec.Command("docker", "version").Run(); err != nil {
		return "no docker"
	}
	out, _ := exec.Command("docker", "inspect", "-f", "{{.State.Running}}", arenaLocalStack).Output()
	if strings.TrimSpace(string(out)) == "true" {
		return "running"
	}
	return "stopped"
}

// arenaSandboxDown removes the Arena's own LocalStack and nothing else.
func arenaSandboxDown() error {
	switch arenaSandboxState() {
	case "no docker":
		return errors.New("Docker not found: start Docker and run this again")
	case "stopped":
		printInfo("The sandbox is not running.")
		return nil
	}
	if out, err := exec.Command("docker", "rm", "-f", arenaLocalStack).CombinedOutput(); err != nil {
		return fmt.Errorf("stopping the sandbox: %s", out)
	}
	printSuccess("Sandbox stopped.")
	return nil
}

func arenaSandboxUp() error {
	host, _, err := arenaSandbox()
	if err != nil {
		return err
	}
	printSuccess("Sandbox ready at %s", host)
	return nil
}

// arenaLogout ends the token on the server, then forgets it here. The local
// copy goes even when the server cannot be told, and the player is told so.
func arenaLogout() error {
	path, err := arenaLoginPath()
	if err != nil {
		return err
	}
	var login arenaLogin
	var revokeErr error
	if raw, err := os.ReadFile(path); err == nil && json.Unmarshal(raw, &login) == nil && login.Token != "" {
		// The token goes only to the server that issued it, whatever --api-url says.
		status, err := arenaCall(http.MethodDelete, login.APIURL+"/api/arena/cli/session", login.Token, nil, nil)
		if status != http.StatusUnauthorized { // already expired or signed out
			revokeErr = err
		}
	}
	if err := os.Remove(path); err != nil && !os.IsNotExist(err) {
		return err
	}
	if revokeErr != nil {
		printWarn("Signed out on this computer only: %v", revokeErr)
		printInfo("To end the sign-in on the server too, sign this device out from your account page.")
		return nil
	}
	printSuccess("This computer is signed out of the Arena.")
	return nil
}

func arenaShowStatus() error {
	me, err := arenaFetch()
	if err != nil {
		return err
	}
	fmt.Println(styleAccent.Render(me.name()) + styleMuted.Render("  "+me.Plan+" plan"))
	fmt.Printf("%s · %d points this season\n", me.standing(), me.Points.Season)
	fmt.Println("On the website: " + me.limits())
	if me.outOfHosted() {
		printWarn("Our sandbox has no Run left for you. Start whiparc arena connect to keep pressing Run.")
	}
	fmt.Println(styleMuted.Render(arenaLocalHint))
	return nil
}

var arenaMarks = map[string]string{"solved": "✓ solved", "current": "open", "locked": "locked"}

func arenaShowTop(n int) error {
	me, err := arenaFetch()
	if err != nil {
		return err
	}
	if len(me.Cases) == 0 {
		printInfo("No case is open yet.")
		return nil
	}
	var rows [][]string
	for _, c := range me.Cases[:min(n, len(me.Cases))] {
		rows = append(rows, []string{fmt.Sprintf("%02d", c.Num), c.Title, c.Category, c.Difficulty, strconv.Itoa(c.Points), arenaMarks[c.Status]})
	}
	fmt.Println(styleAccent.Render("* WHIPARC TOP 15 *"))
	printTable([]string{"#", "CASE", "CATEGORY", "DIFFICULTY", "POINTS", "YOU"}, rows)
	fmt.Println(styleMuted.Render("Open one in your browser: whiparc open <#>   Play it here: whiparc arena play <#>"))
	return nil
}

func arenaShowDaily(open bool) error {
	me, err := arenaFetch()
	if err != nil {
		return err
	}
	c, ok := me.daily()
	if !ok {
		printInfo("There is no problem of the day yet.")
		return nil
	}
	done := ""
	if me.Daily.Done {
		done = " · done today"
	}
	fmt.Println(styleAccent.Render("* PROBLEM OF THE DAY *"))
	fmt.Printf("%02d  %s\n", c.Num, styleHeading.Render(c.Title))
	fmt.Println(styleMuted.Render(fmt.Sprintf("%s · %s · %d points + %d bonus · resets in %s%s",
		c.Category, c.Difficulty, c.Points, me.Daily.Bonus, untilText(time.Until(me.Daily.ResetsAt)), done)))
	if !open {
		fmt.Println(styleMuted.Render(fmt.Sprintf("Open it: whiparc open %d   Play it here: whiparc arena play %d", c.Num, c.Num)))
		return nil
	}
	said, err := me.open(c)
	if err != nil {
		return err
	}
	printInfo("%s", said)
	return nil
}

func untilText(d time.Duration) string {
	m := max(0, int(d.Minutes()))
	return fmt.Sprintf("%d h %d m", m/60, m%60)
}

func arenaOpenNamed(name string) error {
	me, err := arenaFetch()
	if err != nil {
		return err
	}
	c, ok := me.find(name)
	if !ok {
		return fmt.Errorf("there is no open case %q: see whiparc top", name)
	}
	said, err := me.open(c)
	if err != nil {
		return err
	}
	printInfo("%s", said)
	return nil
}

// arenaBrowseCmds are the commands offered both under `whiparc arena` and at the
// top level. Each call gives fresh ones: a command has one parent.
func arenaBrowseCmds() []*cobra.Command {
	top := &cobra.Command{
		Use:   "top [count]",
		Short: "List the Whiparc Top 15",
		Args:  cobra.MaximumNArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			n := arenaTop
			if len(args) == 1 {
				got, err := strconv.Atoi(args[0])
				if err != nil || got < 1 {
					return fmt.Errorf("count must be a number above 0, not %q", args[0])
				}
				n = got
			}
			return arenaShowTop(n)
		},
	}
	daily := &cobra.Command{
		Use:     "daily",
		Aliases: []string{"potd"},
		Short:   "Show the problem of the day",
		Args:    cobra.NoArgs,
	}
	daily.Flags().Bool("open", false, "Open it in the browser")
	daily.RunE = func(cmd *cobra.Command, args []string) error {
		open, _ := cmd.Flags().GetBool("open")
		return arenaShowDaily(open)
	}
	open := &cobra.Command{
		Use:   "open <case number or slug>",
		Short: "Open a case in your browser",
		Args:  cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			return arenaOpenNamed(args[0])
		},
	}
	return []*cobra.Command{top, daily, open}
}

// arenaAccountCmds live only under `whiparc arena`: `whiparc logout` and
// `whiparc sandbox` already mean the project session and the Sandbox Agent.
func arenaAccountCmds() []*cobra.Command {
	simple := func(use, short string, run func() error) *cobra.Command {
		return &cobra.Command{Use: use, Short: short, Args: cobra.NoArgs,
			RunE: func(cmd *cobra.Command, args []string) error { return run() }}
	}
	sandbox := &cobra.Command{Use: "sandbox", Short: "Manage the sandbox that local play runs in"}
	sandbox.AddCommand(
		simple("up", "Start the sandbox", arenaSandboxUp),
		simple("down", "Stop and remove the sandbox", arenaSandboxDown),
		simple("status", "Say whether the sandbox is running", func() error {
			printInfo("Sandbox: %s", arenaSandboxState())
			return nil
		}),
	)
	return []*cobra.Command{
		simple("status", "Show your points and what is left on the website", arenaShowStatus),
		simple("logout", "Sign this computer out of the Arena", arenaLogout),
		sandbox,
	}
}
