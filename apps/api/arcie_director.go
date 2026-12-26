package main

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/google/uuid"
)

// arcieMoment is what the player just did.
type arcieMoment struct {
	Screen string
	Case   string
	Kind   string
}

// arcieLine is what goes out on the socket, with his pose from the web app's
// own list (arciePoses.ts).
type arcieLine struct {
	Type  string `json:"type"`
	Kind  string `json:"kind"`
	Line  string `json:"line"`
	Arms  string `json:"arms"`
	Face  string `json:"face"`
	Audio string `json:"audio,omitempty"`
}

type arcieDirector struct {
	model arcieModel
	voice arcieVoice
	// slots bounds how much work the model server is given at once. A moment
	// that finds no slot keeps its written line.
	slots chan struct{}
	work  sync.WaitGroup
}

func newArcieDirector(model arcieModel, voice arcieVoice) *arcieDirector {
	return &arcieDirector{model: model, voice: voice, slots: make(chan struct{}, max(1, arenaSetting("ARCIE_CONCURRENCY", 1)))}
}

// arcie is replaced at startup by initArcie and by tests.
var arcie = newArcieDirector(nil, nil)

func initArcie() {
	arcie = newArcieDirector(arcieModelFromEnv(), arcieVoiceFromEnv())
	if arcie.model != nil {
		log.Printf("[ARCIE] AI lines on, voice %t", arcie.voice != nil)
	}
}

// arcieGap is the least time between two AI lines for one player.
func arcieGap() int64 { return int64(arenaSetting("ARCIE_LINE_GAP_SECONDS", 60)) }

// consider decides whether the moment gets a line and, if it does, makes it in
// the background. The player's minute is claimed with one conditional update, so
// two requests cannot both win it.
func (d *arcieDirector) consider(userID string, m arcieMoment) {
	if d.model == nil {
		return
	}
	select {
	case d.slots <- struct{}{}:
	default:
		return
	}
	now := arenaNow().Unix()
	res, err := db.Exec("UPDATE arcie_profiles SET last_line_at = ? WHERE user_id = ? AND last_line_at <= ?",
		now, userID, now-arcieGap())
	if err == nil {
		if n, _ := res.RowsAffected(); n == 0 {
			<-d.slots
			return
		}
	} else {
		log.Printf("[ARCIE] claim: %v", err)
		<-d.slots
		return
	}
	d.work.Add(1)
	go func() {
		defer d.work.Done()
		defer func() { <-d.slots }()
		ctx, cancel := context.WithTimeout(context.Background(), time.Duration(arenaSetting("ARCIE_TIMEOUT_SECONDS", 20))*time.Second)
		defer cancel()
		if err := d.speak(ctx, userID, m); err != nil {
			log.Printf("[ARCIE] %s on %s: %v", m.Kind, m.Screen, err)
		}
	}()
}

// arcieScene is everything the model is told. It holds only what the player can
// already see: never the case's checks, hints or answer, and never a name, an
// email or the handle, which is filled in afterwards.
type arcieScene struct {
	Title string
	Stuck string // the label of the first check that failed
	Times int    // how often this player has failed it
	Mood  string
}

func (d *arcieDirector) scene(userID string, m arcieMoment, p *arcieProfile) (arcieScene, string, error) {
	s := arcieScene{Mood: "steady"}
	var streak int
	err := db.QueryRow("SELECT streak_current FROM arena_players WHERE user_id = ?", userID).Scan(&streak)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return s, "", err
	}
	if streak >= 3 {
		s.Mood = "on a streak"
	}
	stuckID := ""
	if m.Case != "" {
		var caseID string
		err := db.QueryRow("SELECT id, title FROM arena_cases WHERE slug = ? AND status = ?", m.Case, arenaStatusLive).
			Scan(&caseID, &s.Title)
		if errors.Is(err, sql.ErrNoRows) {
			return s, "", nil
		}
		if err != nil {
			return s, "", err
		}
		if strings.HasSuffix(m.Kind, "_failed") {
			stuckID, s.Stuck, err = lastFailedCheck(userID, caseID)
			if err != nil {
				return s, "", err
			}
			if stuckID != "" {
				key := m.Case + "/" + stuckID
				p.Struggles[key]++
				s.Times = p.Struggles[key]
				if s.Times >= 3 {
					s.Mood = "struggling"
				}
			}
		}
	}
	return s, stuckID, nil
}

// lastFailedCheck names the first check that failed the player's last grading of
// a case, by its public label.
func lastFailedCheck(userID, caseID string) (string, string, error) {
	var results string
	err := db.QueryRow(`SELECT c.results_json FROM arena_check_results c JOIN arena_attempts a ON a.id = c.attempt_id
		WHERE c.user_id = ? AND a.case_id = ? ORDER BY c.created_at DESC LIMIT 1`, userID, caseID).Scan(&results)
	if errors.Is(err, sql.ErrNoRows) {
		return "", "", nil
	}
	if err != nil {
		return "", "", err
	}
	var outcomes []struct {
		ID     string `json:"id"`
		Label  string `json:"label"`
		Status string `json:"status"`
	}
	if err := json.Unmarshal([]byte(results), &outcomes); err != nil {
		return "", "", fmt.Errorf("stored check results: %w", err)
	}
	for _, o := range outcomes {
		if o.Status == "fail" {
			return o.ID, arcieLabel(o.Label, 80), nil
		}
	}
	return "", "", nil
}

// arcieKey names a moment: players in the same place and mood share its lines.
func arcieKey(m arcieMoment, stuckID, mood string) string {
	return strings.Join([]string{m.Screen, m.Kind, m.Case, stuckID, mood}, "|")
}

// speak makes one line for the player and leaves it for their socket.
func (d *arcieDirector) speak(ctx context.Context, userID string, m arcieMoment) error {
	p, err := loadArcieProfile(userID)
	if err != nil {
		return err
	}
	scene, stuckID, err := d.scene(userID, m, &p)
	if err != nil {
		return err
	}
	key := arcieKey(m, stuckID, scene.Mood)
	id, line, err := d.cached(key, p.Recent)
	if err != nil {
		return err
	}
	if id == "" {
		id, line, err = d.write(ctx, key, m, scene)
		if err != nil {
			return err
		}
	}

	out := arcieLine{Type: "line", Kind: m.Kind, Arms: line.Arms, Face: line.Face}
	out.Line, err = fillArcieLine(userID, line.Line)
	if err != nil {
		return err
	}
	if p.VoiceOn && d.voice != nil {
		// A line without its voice is still a line.
		// The voice has its own limit, so a slow model leaves it time to speak.
		vctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), arcieVoiceLimit)
		defer cancel()
		if out.Audio, err = d.sayAloud(vctx, out.Line); err != nil {
			log.Printf("[ARCIE] voice: %v", err)
		}
	}

	message, err := json.Marshal(out)
	if err != nil {
		return err
	}
	p.Recent = append(p.Recent, id)
	if len(p.Recent) > arcieRecentLines {
		p.Recent = p.Recent[len(p.Recent)-arcieRecentLines:]
	}
	recent, _ := json.Marshal(p.Recent)
	struggles, _ := json.Marshal(p.Struggles)
	// The settings may have changed while the model was writing.
	res, err := db.Exec(`UPDATE arcie_profiles SET recent_json = ?, struggles_json = ?, pending_json = ?, pending_at = ?, updated_at = ?
		WHERE user_id = ? AND ai_on = ?`,
		string(recent), string(struggles), string(message), arenaNow().UnixMilli()+1, arenaStamp(arenaNow()), userID, true)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n > 0 {
		arenaNotify(arcieSocketPrefix + userID)
	}
	if m.Kind == "open" && m.Case != "" {
		return d.ahead(ctx, m.Case, scene)
	}
	return nil
}

// ahead writes the lines a player of this case is likely to need next, so they
// are ready when the moment comes.
func (d *arcieDirector) ahead(ctx context.Context, slug string, s arcieScene) error {
	for _, kind := range []string{"validate_passed", "run_passed"} {
		m := arcieMoment{Screen: "console", Case: slug, Kind: kind}
		key := arcieKey(m, "", s.Mood)
		var have int
		if err := db.QueryRow("SELECT COUNT(*) FROM arcie_lines WHERE cache_key = ?", key).Scan(&have); err != nil {
			return err
		}
		if have == 0 {
			if _, _, err := d.write(ctx, key, m, s); err != nil {
				return err
			}
		}
	}
	return nil
}

// cached picks a line this player has not heard, once the moment has enough of
// them. Until then a new one is written, so a spot does not repeat itself.
func (d *arcieDirector) cached(key string, heard []string) (string, modelLine, error) {
	rows, err := db.Query("SELECT id, line, arms, face FROM arcie_lines WHERE cache_key = ? ORDER BY created_at, id", key)
	if err != nil {
		return "", modelLine{}, err
	}
	defer rows.Close()
	total, pickID := 0, ""
	var pick modelLine
	for rows.Next() {
		var id string
		var l modelLine
		if err := rows.Scan(&id, &l.Line, &l.Arms, &l.Face); err != nil {
			return "", modelLine{}, err
		}
		total++
		if pickID == "" && !slices.Contains(heard, id) {
			pickID, pick = id, l
		}
	}
	if total < max(1, arenaSetting("ARCIE_VARIANTS", 3)) {
		return "", modelLine{}, rows.Err()
	}
	return pickID, pick, rows.Err()
}

// write asks the model for a line, checks it and keeps it for the next player.
func (d *arcieDirector) write(ctx context.Context, key string, m arcieMoment, s arcieScene) (string, modelLine, error) {
	system, user := arciePrompt(m, s)
	line, err := d.model.Line(ctx, system, user)
	if err != nil {
		return "", line, err
	}
	if line.Line, err = guardArcieLine(line); err != nil {
		return "", line, err
	}
	if arcieEchoes(line.Line, user, s.Title) {
		return "", line, errors.New("the line repeats what the model was told")
	}
	id := uuid.NewString()
	_, err = db.Exec("INSERT INTO arcie_lines (id, cache_key, line, arms, face, created_at) VALUES (?, ?, ?, ?, ?, ?)",
		id, key, line.Line, line.Arms, line.Face, arenaNow().Unix())
	return id, line, err
}

var arcieMoments = map[string]string{
	"open":            "The player just arrived at %s.",
	"validate_failed": "The player pressed Validate and a check failed.",
	"validate_passed": "Every check passed Validate. The player has not pressed Run yet.",
	"run_failed":      "The player pressed Run and a check failed.",
	"run_passed":      "The player pressed Run, everything passed and the case is closed.",
	"idle":            "The player has been sitting still for a while.",
}

var arcieScreenNames = map[string]string{
	"challenges": "the list of cases", "archive": "the case archive", "case": "a case file",
	"console": "the repair console", "profile": "their profile",
}

// The model is small, so it is told little, in plain words, and shown what a
// good answer looks like. The story of a case is left out: it gets read back.
const arcieCharacter = "You are Arcie, a little talking TV who cheers on players fixing broken cloud servers. " +
	"You are dry, warm and funny. Reply with one new short sentence spoken to the player. Never repeat what you are told."

// arcieExample is one worked answer shown to the model before the real moment.
type arcieExample struct{ told, line, arms, face string }

var arcieExamples = []arcieExample{
	{"The player just arrived at the leaderboard.", "Look who is climbing, {handle}. I have popcorn and no hands.", "wave", "smile"},
	{"The player pressed Validate and a check failed.", "Ooh, a red mark. Relax, I have seen far worse on daytime television.", "talk", "wide"},
	{"The player pressed Run, everything passed and the case is closed.", "Case closed! Take a bow, {handle}, I am saving this episode.", "stretch", "happy"},
	{"The player has been sitting still for a while.", "Still there? My screen is warm and my patience is in high definition.", "knob", "curious"},
}

func arciePrompt(m arcieMoment, s arcieScene) (string, string) {
	told := arcieMoments[m.Kind]
	if m.Kind == "open" {
		told = fmt.Sprintf(told, arcieScreenNames[m.Screen])
	}
	if s.Title != "" {
		told += fmt.Sprintf(" The case is called %s.", s.Title)
	}
	if s.Stuck != "" {
		told += fmt.Sprintf(" The failed check: %s.", s.Stuck)
		if s.Times > 1 {
			told += " It has failed before."
		}
	}
	switch s.Mood {
	case "struggling":
		told += " Be encouraging."
	case "on a streak":
		told += " They are on a day streak."
	}
	return arcieCharacter, told
}

// arcieEchoes reports whether a line only reads back what the model was given,
// which a small model likes to do: an example, or five words in a row of the
// moment itself. The case's name is worth saying, so it does not count.
func arcieEchoes(line, told, title string) bool {
	words := func(s string) []string {
		return strings.FieldsFunc(strings.ToLower(s), func(r rune) bool {
			return !unicode.IsLetter(r) && !unicode.IsDigit(r)
		})
	}
	join := func(w []string) string { return " " + strings.Join(w, " ") + " " }
	said := words(line)
	for _, e := range arcieExamples {
		if join(said) == join(words(e.line)) || join(said) == join(words(e.told)) {
			return true
		}
	}
	if name := join(words(title)); title != "" {
		told = strings.ReplaceAll(join(words(told)), name, " . ")
		said = words(strings.ReplaceAll(join(said), name, " "))
	}
	given := join(words(told))
	if len(said) < 5 {
		return strings.Contains(given, join(said))
	}
	for i := 0; i+5 <= len(said); i++ {
		if strings.Contains(given, join(said[i:i+5])) {
			return true
		}
	}
	return false
}

// arcieVoiceLimit is how long one line may take to be spoken. The first one has
// been seen to take over 20 seconds on a single core.
const arcieVoiceLimit = 60 * time.Second

const (
	arcieMaxWords = 28
	arcieMaxRunes = 170
)

var (
	// arcieLinks matches anything that reads as an address.
	arcieLinks       = regexp.MustCompile(`(?i)(https?:|www\.|://|@|\b[a-z0-9-]+\.(com|net|org|io|dev|app|co|ai|gg|ly|sh|me|xyz)\b)`)
	arciePlaceholder = regexp.MustCompile(`\{[^{}]*\}`)
	arcieBlocked     = regexp.MustCompile(`(?i)\b(fuck\w*|shit\w*|bitch\w*|bastard|asshole|dick|cunt|slut|whore|nigg\w*|fag\w*|retard\w*|kill yourself|idiot|stupid|moron|dumb\w*|password|api key|secret key)\b`)
)

// guardArcieLine is the last word on what a player may be shown.
func guardArcieLine(l modelLine) (string, error) {
	line := strings.Join(strings.Fields(l.Line), " ")
	line = strings.TrimSpace(strings.Trim(line, `"`))
	switch {
	case line == "" || strings.HasPrefix(line, ".") || strings.HasPrefix(line, "…"):
		return "", errors.New("the model wrote nothing")
	case len(strings.Fields(line)) > arcieMaxWords || len([]rune(line)) > arcieMaxRunes:
		return "", errors.New("the line is too long")
	case arcieLinks.MatchString(line):
		return "", errors.New("the line has a link or an address")
	case arcieBlocked.MatchString(line):
		return "", errors.New("the line has a blocked word")
	case strings.ContainsAny(line, "<>`\\#*"):
		return "", errors.New("the line has markup")
	case !slices.Contains(arcieArms, l.Arms) || !slices.Contains(arcieFaces, l.Face):
		return "", errors.New("the pose is not one he has")
	}
	rest := line
	for _, p := range arciePlaceholder.FindAllString(line, -1) {
		if p != "{handle}" && p != "{streak}" {
			return "", errors.New("the line has an unknown placeholder")
		}
		rest = strings.Replace(rest, p, "", 1)
	}
	if strings.ContainsAny(rest, "{}[]") {
		return "", errors.New("the line has stray brackets")
	}
	return line, nil
}

// fillArcieLine puts in the parts that are about one player, without the model.
func fillArcieLine(userID, line string) (string, error) {
	var handle string
	var streak int
	err := db.QueryRow("SELECT COALESCE(handle, ''), streak_current FROM arena_players WHERE user_id = ?", userID).Scan(&handle, &streak)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return "", err
	}
	if handle == "" {
		handle = "detective"
	}
	return strings.NewReplacer("{handle}", handle, "{streak}", fmt.Sprint(streak)).Replace(line), nil
}

// The voice cache: one WAV file per line text, named by its hash, so a shared
// line is spoken once.

var arcieHashPattern = regexp.MustCompile(`^[0-9a-f]{64}$`)

func arcieAudioDir() string {
	if dir := os.Getenv("ARCIE_AUDIO_DIR"); dir != "" {
		return dir
	}
	return filepath.Join("data", "arcie-audio")
}

func (d *arcieDirector) sayAloud(ctx context.Context, text string) (string, error) {
	sum := sha256.Sum256([]byte(text))
	hash := hex.EncodeToString(sum[:])
	path := filepath.Join(arcieAudioDir(), hash+".wav")
	if _, err := os.Stat(path); err == nil {
		return hash, nil
	}
	wav, err := d.voice.Say(ctx, text)
	if err != nil {
		return "", err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return "", err
	}
	// Written aside and renamed, so a half file is never served.
	tmp, err := os.CreateTemp(filepath.Dir(path), "*.part")
	if err != nil {
		return "", err
	}
	defer os.Remove(tmp.Name())
	_, err = tmp.Write(wav)
	if closeErr := tmp.Close(); err == nil {
		err = closeErr
	}
	if err == nil {
		err = os.Rename(tmp.Name(), path)
	}
	return hash, err
}

// handleArcieAudio serves a line's voice. It needs no session, because an audio
// element cannot send one; the name is the hash of the line itself.
func handleArcieAudio(w http.ResponseWriter, r *http.Request) {
	hash := r.PathValue("hash")
	if !arcieHashPattern.MatchString(hash) {
		http.NotFound(w, r)
		return
	}
	f, err := os.Open(filepath.Join(arcieAudioDir(), hash+".wav"))
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	w.Header().Set("Content-Type", "audio/wav")
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	http.ServeContent(w, r, "", time.Time{}, f)
}
