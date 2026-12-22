package main

import (
	"os"
	"slices"
	"strconv"
	"strings"
	"time"
)

// What a pass is worth beyond the case itself, and what a plan allows. The
// numbers are settings, read from the environment when they are used:
//
//	ARENA_DAILY_BONUS        50       once a day, for a passing Run on the daily case
//	ARENA_STREAK_BONUS       100      when the streak reaches a milestone
//	ARENA_STREAK_MILESTONES  7,14,30  in days
//	ARENA_HOSTED_MINUTES     120      free plan's hosted sandbox time a week
//	ARENA_RUNS_PER_DAY       10       hosted Runs a player may start a day; 0 is no limit
//
// A day is a UTC day, and the week starts on Monday 00:00 UTC.

func arenaSetting(name string, fallback int) int {
	n, err := strconv.Atoi(strings.TrimSpace(os.Getenv(name)))
	if err != nil || n < 0 {
		return fallback
	}
	return n
}

func arenaDailyBonus() int    { return arenaSetting("ARENA_DAILY_BONUS", 50) }
func arenaStreakBonus() int   { return arenaSetting("ARENA_STREAK_BONUS", 100) }
func arenaHostedMinutes() int { return arenaSetting("ARENA_HOSTED_MINUTES", 120) }
func arenaRunsPerDay() int    { return arenaSetting("ARENA_RUNS_PER_DAY", 10) }

func arenaStreakMilestones() []int {
	var out []int
	for _, part := range strings.Split(os.Getenv("ARENA_STREAK_MILESTONES"), ",") {
		if n, err := strconv.Atoi(strings.TrimSpace(part)); err == nil && n > 0 {
			out = append(out, n)
		}
	}
	if len(out) == 0 {
		return []int{7, 14, 30}
	}
	slices.Sort(out)
	return out
}

func arenaDayStart(t time.Time) time.Time {
	y, m, d := t.UTC().Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
}

// arenaWeekStart is the Monday 00:00 UTC that the week of t began.
func arenaWeekStart(t time.Time) time.Time {
	day := arenaDayStart(t)
	return day.AddDate(0, 0, -((int(day.Weekday()) + 6) % 7))
}

// arenaDailyCase is the case of the day: the live cases in play order, one a
// day, round and round. It needs no job to pick it.
func arenaDailyCase(cases []arenaCaseSummary, now time.Time) (arenaCaseSummary, bool) {
	if len(cases) == 0 {
		return arenaCaseSummary{}, false
	}
	return cases[int(arenaDayStart(now).Unix()/86400)%len(cases)], true
}

// arenaStreakNow is the streak as it stands: it is over once a whole day has
// gone by without a passing Run.
func arenaStreakNow(current int, lastPassDay string, now time.Time) int {
	if lastPassDay != arenaDay(now) && lastPassDay != arenaDay(now.AddDate(0, 0, -1)) {
		return 0
	}
	return current
}

/* --------------------------------------------------------------------- plan */

const (
	arenaPlanFree = "free"
	arenaPlanPro  = "pro"
)

// arenaPlan is the player's plan. Where plans are not enforced (self-hosting),
// everyone has everything.
func arenaPlan(userID string) string {
	if !planEnforcementEnabled() || planIsPaid(bestPlanForUser(userID)) {
		return arenaPlanPro
	}
	return arenaPlanFree
}

// arenaHosted is the free plan's hosted time.
type arenaHosted struct {
	MinutesLeft int       `json:"minutes_left"`
	MinutesCap  int       `json:"minutes_cap"`
	ResetsAt    time.Time `json:"resets_at"`
}

// arenaHostedTime is what is left of the week's hosted time, or nil for a
// player with no limit. A Run that ended in an error used none.
func arenaHostedTime(userID string) (*arenaHosted, error) {
	if arenaPlan(userID) == arenaPlanPro {
		return nil, nil
	}
	week := arenaWeekStart(arenaNow())
	var seconds int
	if err := db.QueryRow("SELECT COALESCE(SUM(seconds_used), 0) FROM arena_runs WHERE user_id = ? AND finished_at >= ?",
		userID, week).Scan(&seconds); err != nil {
		return nil, err
	}
	limit := arenaHostedMinutes()
	return &arenaHosted{
		MinutesLeft: max(0, limit-(seconds+59)/60),
		MinutesCap:  limit,
		ResetsAt:    week.AddDate(0, 0, 7),
	}, nil
}

/* ------------------------------------------------------------------ rewards */

type arenaAward struct {
	Kind   string `json:"kind"`
	Points int    `json:"points"`
}

// arenaAddBonusTx writes a daily or streak bonus, once a day, and moves the
// player's totals with it.
func arenaAddBonusTx(tx *dbTx, userID, kind, caseID string, points int, at time.Time) (bool, error) {
	if points <= 0 {
		return false, nil
	}
	var forCase any
	if caseID != "" {
		forCase = caseID
	}
	res, err := tx.Exec(`INSERT INTO arena_points (id, user_id, case_id, kind, points, season, day, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
		"pts_"+generateRandomHex(12), userID, forCase, kind, points, arenaSeason, arenaDay(at), arenaStamp(at))
	if err != nil {
		return false, err
	}
	if n, err := res.RowsAffected(); err != nil || n == 0 {
		return false, err
	}
	_, err = tx.Exec(`UPDATE arena_players SET points_total = points_total + ?, points_season = points_season + ?,
		points_reached_at = ?, updated_at = ? WHERE user_id = ?`, points, points, arenaStamp(at), arenaStamp(at), userID)
	return err == nil, err
}

// arenaPassTx records that the player passed a Run today: the day's count, the
// streak, and whatever bonuses that earns. daily says the case was the case of
// the day. The player's row must exist.
func arenaPassTx(tx *dbTx, userID, caseID string, daily bool, at time.Time) ([]arenaAward, error) {
	today := arenaDay(at)
	var awards []arenaAward
	if daily {
		ok, err := arenaAddBonusTx(tx, userID, arenaPointsDaily, caseID, arenaDailyBonus(), at)
		if err != nil {
			return nil, err
		}
		if ok {
			awards = append(awards, arenaAward{arenaPointsDaily, arenaDailyBonus()})
		}
	}
	if _, err := tx.Exec("UPDATE arena_daily SET passes = passes + 1 WHERE user_id = ? AND day = ?", userID, today); err != nil {
		return nil, err
	}

	var current, best int
	var last string
	if err := tx.QueryRow("SELECT streak_current, streak_best, COALESCE(last_pass_day, '') FROM arena_players WHERE user_id = ?", userID).
		Scan(&current, &best, &last); err != nil {
		return nil, err
	}
	if last == today {
		return awards, nil
	}
	current = arenaStreakNow(current, last, at) + 1
	if _, err := tx.Exec("UPDATE arena_players SET streak_current = ?, streak_best = ?, last_pass_day = ?, updated_at = ? WHERE user_id = ?",
		current, max(best, current), today, arenaStamp(at), userID); err != nil {
		return nil, err
	}
	if slices.Contains(arenaStreakMilestones(), current) {
		ok, err := arenaAddBonusTx(tx, userID, arenaPointsStreak, "", arenaStreakBonus(), at)
		if err != nil {
			return nil, err
		}
		if ok {
			awards = append(awards, arenaAward{arenaPointsStreak, arenaStreakBonus()})
		}
	}
	return awards, nil
}
