package main

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"errors"
	"fmt"
	"log"
	"net/http"
	"net/smtp"
	"os"
	"strconv"
	"strings"
	"time"
)

// The four Arena emails, their preferences, and the scheduler that sends them.
//
//	GET   /api/arena/me/email-prefs
//	PATCH /api/arena/me/email-prefs     {streak_reminder?: bool, ...}
//	POST  /api/arena/unsubscribe        {token, subscribe?}
//
// Nothing is sent unless ARENA_EMAILS=on. Times are UTC:
// ARENA_REMINDER_HOUR (17) for the streak reminder, ARENA_MORNING_HOUR (8) for
// the rest.

const (
	emailStreakReminder = "streak-reminder"
	emailStreakLost     = "streak-lost"
	emailCaseUnlocked   = "case-unlocked"
	emailWeeklySummary  = "weekly-summary"

	arenaUnsubscribeFor = 60 * 24 * time.Hour
)

var arenaEmailColumns = map[string]string{
	emailStreakReminder: "streak_reminder",
	emailStreakLost:     "streak_lost",
	emailCaseUnlocked:   "case_unlocked",
	emailWeeklySummary:  "weekly_summary",
}

// arenaMailer is what a mailer needs to send Arena email. The content holds no
// text that came from a request.
type arenaMailer interface {
	SendArenaEmail(to, subject string, e brandedEmail, text, unsubscribeLink string) error
}

func (c *ConsoleMailer) SendArenaEmail(to, subject string, _ brandedEmail, text, unsubscribeLink string) error {
	log.Printf("\n[EMAIL DISPATCH - LOCAL/DEV CONSOLE MODE]\nTo: %s\nSubject: %s\n\n%s\nUnsubscribe: %s\n",
		sanitizeHeaderField(to), subject, text, unsubscribeLink)
	return nil
}

func (r *ResendMailer) SendArenaEmail(to, subject string, e brandedEmail, text, unsubscribeLink string) error {
	return r.post(map[string]any{
		"from": r.from, "to": []string{sanitizeHeaderField(to)}, "subject": subject,
		"html": renderBrandedEmail(e), "text": text + "\n\nUnsubscribe: " + unsubscribeLink + "\n",
		"headers": map[string]string{"List-Unsubscribe": "<" + unsubscribeLink + ">"},
	})
}

func (s *SMTPMailer) SendArenaEmail(to, subject string, _ brandedEmail, text, unsubscribeLink string) error {
	from, envelope := s.senderIdentity()
	var auth smtp.Auth
	if s.user != "" && s.pass != "" {
		auth = smtp.PlainAuth("", s.user, s.pass, s.host)
	}
	recipient := sanitizeHeaderField(to)
	if !safeEmailAddressPattern.MatchString(recipient) {
		return errors.New("not an address")
	}
	return s.sendMail(fmt.Sprintf("%s:%d", s.host, s.port), auth, envelope, []string{recipient},
		buildPlainMessage(from, subject, text+"\n\nUnsubscribe: "+unsubscribeLink+"\n"))
}

func arenaFrontendURL() string {
	if v := strings.TrimRight(os.Getenv("FRONTEND_URL"), "/"); v != "" {
		return v
	}
	return "http://localhost:3000"
}

/* ------------------------------------------------- preferences and tokens */

type arenaEmailPrefs struct {
	StreakReminder bool `json:"streak_reminder"`
	StreakLost     bool `json:"streak_lost"`
	CaseUnlocked   bool `json:"case_unlocked"`
	WeeklySummary  bool `json:"weekly_summary"`
}

func loadArenaEmailPrefs(userID string) (arenaEmailPrefs, error) {
	p := arenaEmailPrefs{true, true, true, true}
	err := db.QueryRow("SELECT streak_reminder, streak_lost, case_unlocked, weekly_summary FROM arena_email_prefs WHERE user_id = ?", userID).
		Scan(&p.StreakReminder, &p.StreakLost, &p.CaseUnlocked, &p.WeeklySummary)
	if errors.Is(err, sql.ErrNoRows) {
		err = nil
	}
	return p, err
}

// setArenaEmail turns one kind on or off. The column comes from the fixed map.
func setArenaEmail(userID, kind string, on bool) error {
	column, ok := arenaEmailColumns[kind]
	if !ok {
		return fmt.Errorf("unknown email %q", kind)
	}
	if _, err := db.Exec("INSERT INTO arena_email_prefs (user_id) VALUES (?) ON CONFLICT (user_id) DO NOTHING", userID); err != nil {
		return err
	}
	_, err := db.Exec("UPDATE arena_email_prefs SET "+column+" = ? WHERE user_id = ?", on, userID)
	return err
}

func arenaUnsubscribeSig(payload string) string {
	mac := hmac.New(sha256.New, jwtSecret)
	mac.Write([]byte("unsubscribe|" + payload))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

func arenaUnsubscribeToken(userID, kind string, now time.Time) string {
	payload := base64.RawURLEncoding.EncodeToString([]byte(userID + "|" + kind + "|" + strconv.FormatInt(now.Add(arenaUnsubscribeFor).Unix(), 10)))
	return payload + "." + arenaUnsubscribeSig(payload)
}

func readArenaUnsubscribeToken(token string) (userID, kind string, expired, ok bool) {
	payload, sig, found := strings.Cut(token, ".")
	if !found || !hmac.Equal([]byte(sig), []byte(arenaUnsubscribeSig(payload))) {
		return "", "", false, false
	}
	raw, err := base64.RawURLEncoding.DecodeString(payload)
	parts := strings.Split(string(raw), "|")
	if err != nil || len(parts) != 3 {
		return "", "", false, false
	}
	until, err := strconv.ParseInt(parts[2], 10, 64)
	return parts[0], parts[1], arenaNow().Unix() > until, err == nil
}

func registerArenaEmailRoutes(mux *http.ServeMux) {
	mux.Handle("GET /api/arena/me/email-prefs", AuthMiddleware(http.HandlerFunc(handleArenaEmailPrefs)))
	mux.Handle("PATCH /api/arena/me/email-prefs", AuthMiddleware(http.HandlerFunc(handleArenaEmailPrefs)))
	mux.HandleFunc("POST /api/arena/unsubscribe", enableCORS(handleArenaUnsubscribe))
}

func handleArenaEmailPrefs(w http.ResponseWriter, r *http.Request) {
	user, _ := GetUserFromContext(r)
	if r.Method == http.MethodPatch {
		var in struct {
			StreakReminder *bool `json:"streak_reminder"`
			StreakLost     *bool `json:"streak_lost"`
			CaseUnlocked   *bool `json:"case_unlocked"`
			WeeklySummary  *bool `json:"weekly_summary"`
		}
		if !decodeArenaBody(w, r, 1<<10, &in) {
			return
		}
		for kind, on := range map[string]*bool{emailStreakReminder: in.StreakReminder, emailStreakLost: in.StreakLost,
			emailCaseUnlocked: in.CaseUnlocked, emailWeeklySummary: in.WeeklySummary} {
			if on == nil {
				continue
			}
			if err := setArenaEmail(user.ID, kind, *on); err != nil {
				writeArenaAttemptError(w, "save email preference", err)
				return
			}
		}
	}
	prefs, err := loadArenaEmailPrefs(user.ID)
	if err != nil {
		writeArenaAttemptError(w, "email preferences", err)
		return
	}
	writeArenaJSON(w, r, http.StatusOK, prefs)
}

func handleArenaUnsubscribe(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Token     string `json:"token"`
		Subscribe bool   `json:"subscribe"`
	}
	if !decodeArenaBody(w, r, 4<<10, &in) {
		return
	}
	userID, kind, expired, ok := readArenaUnsubscribeToken(in.Token)
	if !ok || arenaEmailColumns[kind] == "" {
		writeError(w, http.StatusBadRequest, "UNSUBSCRIBE_INVALID", "This link is not valid.", nil)
		return
	}
	// An old link may still stop email, but not start it again.
	if expired && in.Subscribe {
		writeError(w, http.StatusGone, "UNSUBSCRIBE_EXPIRED", "This link has expired. Sign in to change your emails.", nil)
		return
	}
	if err := setArenaEmail(userID, kind, in.Subscribe); err != nil {
		writeArenaAttemptError(w, "unsubscribe", err)
		return
	}
	writeArenaJSON(w, r, http.StatusOK, map[string]any{"kind": kind, "subscribed": in.Subscribe})
}

/* --------------------------------------------------------------- scheduler */

// claimArenaJob is true for one process only, once per job and period.
func claimArenaJob(job, period string) bool {
	res, err := db.Exec("INSERT INTO arena_jobs (job, period) VALUES (?, ?) ON CONFLICT DO NOTHING", job, period)
	if err != nil {
		log.Printf("[ARENA] claim job %s: %v", job, err)
		return false
	}
	n, err := res.RowsAffected()
	return err == nil && n == 1
}

type arenaRecipient struct {
	userID, email string
	streak        int
	points        int
}

// arenaRecipients are verified players who have the kind turned on and match.
func arenaRecipients(kind, where string, args ...any) ([]arenaRecipient, error) {
	column := arenaEmailColumns[kind]
	rows, err := db.Query(`SELECT u.id, u.email, p.streak_current, p.points_season FROM arena_players p
		JOIN users u ON u.id = p.user_id LEFT JOIN arena_email_prefs e ON e.user_id = p.user_id
		WHERE u.email_verified = TRUE AND COALESCE(e.`+column+`, TRUE) = TRUE AND `+where, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []arenaRecipient
	for rows.Next() {
		var x arenaRecipient
		if err := rows.Scan(&x.userID, &x.email, &x.streak, &x.points); err != nil {
			return nil, err
		}
		out = append(out, x)
	}
	return out, rows.Err()
}

func sendArenaEmail(kind string, to arenaRecipient, title, body, cta string, now time.Time) {
	mailer, ok := emailSender.(arenaMailer)
	if !ok {
		return
	}
	link := arenaFrontendURL() + "/arena/challenges"
	unsubscribe := arenaFrontendURL() + "/arena/unsubscribe?token=" + arenaUnsubscribeToken(to.userID, kind, now)
	err := mailer.SendArenaEmail(to.email, title, brandedEmail{
		Kicker: "Arena", Title: title, Paragraphs: []string{body}, CTALabel: cta, CTALink: link,
		Footer: "You get this because it is turned on in your Arena email settings. Unsubscribe: " + unsubscribe,
	}, body+"\n\n"+link, unsubscribe)
	if err != nil {
		log.Printf("[ARENA] send %s: %v", kind, err)
	}
}

// runArenaJobs does whatever is due at now.
func runArenaJobs(now time.Time) {
	now = now.UTC()
	today := arenaDay(now)
	if claimArenaJob("prune", today) {
		pruneArena(now)
		pruneArcie(now)
	}
	if !strings.EqualFold(os.Getenv("ARENA_EMAILS"), "on") {
		return
	}
	due := func(kind string, hour int, period string) bool {
		return now.Hour() >= hour && claimArenaJob(kind, period)
	}
	send := func(kind, title, cta, where string, body func(arenaRecipient) string, args ...any) {
		people, err := arenaRecipients(kind, where, args...)
		if err != nil {
			log.Printf("[ARENA] %s: %v", kind, err)
			return
		}
		for _, p := range people {
			sendArenaEmail(kind, p, title, body(p), cta, now)
		}
	}
	morning := arenaSetting("ARENA_MORNING_HOUR", 8)
	if due(emailStreakReminder, arenaSetting("ARENA_REMINDER_HOUR", 17), today) {
		send(emailStreakReminder, "Your streak is waiting", "Play today", "p.streak_current > 0 AND p.last_pass_day = ?",
			func(p arenaRecipient) string {
				return fmt.Sprintf("You have a %d day streak and have not passed a case today. It ends at midnight UTC.", p.streak)
			}, arenaDay(now.AddDate(0, 0, -1)))
	}
	if due(emailStreakLost, morning, today) {
		send(emailStreakLost, "Your streak ended", "Start a new one", "p.streak_current > 1 AND p.last_pass_day = ?",
			func(p arenaRecipient) string {
				return fmt.Sprintf("Your %d day streak ended. One passing run starts the next one.", p.streak)
			}, arenaDay(now.AddDate(0, 0, -2)))
	}
	if now.Weekday() == time.Monday && due(emailWeeklySummary, morning, today) {
		since := arenaStamp(now.AddDate(0, 0, -7))
		send(emailWeeklySummary, "Your week in the Arena", "See the leaderboard",
			"p.user_id IN (SELECT user_id FROM arena_points WHERE created_at >= ?)",
			func(p arenaRecipient) string {
				var gained, closed int
				_ = db.QueryRow(`SELECT COALESCE(SUM(points), 0), COALESCE(SUM(CASE WHEN kind = 'solve' THEN 1 ELSE 0 END), 0)
					FROM arena_points WHERE user_id = ? AND created_at >= ?`, p.userID, since).Scan(&gained, &closed)
				return fmt.Sprintf("Last week: %d points and %d cases closed. Season total: %d points.", gained, closed, p.points)
			}, since)
	}
	if due(emailCaseUnlocked, morning, today) {
		sendArenaUnlocked(now)
	}
}

// sendArenaUnlocked tells players who had solved everything that a case added
// in the last day is now open to them. A case a player unlocks by solving needs
// no email: they are on the screen when it happens.
func sendArenaUnlocked(now time.Time) {
	var num int
	var title string
	err := db.QueryRow("SELECT num, title FROM arena_cases WHERE status = ? AND created_at >= ? ORDER BY num LIMIT 1",
		arenaStatusLive, arenaStamp(now.AddDate(0, 0, -1))).Scan(&num, &title)
	if errors.Is(err, sql.ErrNoRows) {
		return
	}
	if err != nil {
		log.Printf("[ARENA] new cases: %v", err)
		return
	}
	people, err := arenaRecipients(emailCaseUnlocked,
		`(SELECT COUNT(*) FROM arena_cases c WHERE c.status = ? AND c.num < ? AND NOT EXISTS
			(SELECT 1 FROM arena_points s WHERE s.user_id = p.user_id AND s.case_id = c.id AND s.kind = 'solve')) = 0 AND p.solved > 0`,
		arenaStatusLive, num)
	if err != nil {
		log.Printf("[ARENA] %s: %v", emailCaseUnlocked, err)
		return
	}
	for _, p := range people {
		sendArenaEmail(emailCaseUnlocked, p, "A new case is open", "Case File "+strconv.Itoa(num)+", "+title+", is open to you.", "Open the case", now)
	}
}

// pruneArena drops what has served its purpose.
func pruneArena(now time.Time) {
	for _, q := range []struct {
		sql string
		arg any
	}{
		{"DELETE FROM arena_run_events WHERE run_id IN (SELECT id FROM arena_runs WHERE finished_at < ?)", arenaStamp(now.AddDate(0, 0, -7))},
		{"DELETE FROM auth_sessions WHERE expires_at < ?", now.Unix()},
		{"DELETE FROM arena_device_codes WHERE expires_at < ?", now.Unix()},
	} {
		if _, err := db.Exec(q.sql, q.arg); err != nil {
			log.Printf("[ARENA] prune: %v", err)
		}
	}
}

func runArenaScheduler(ctx context.Context) {
	tick := time.NewTicker(time.Minute)
	defer tick.Stop()
	for {
		runArenaJobs(arenaNow())
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}
