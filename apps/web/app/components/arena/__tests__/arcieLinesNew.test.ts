import { describe, expect, it } from 'vitest';
import { nudgeAt } from '../arcieLogic';
import { CLI_SCRIPT, CONSOLE_NUDGE_MS, archiveScript, profileScript, withCardIdle, workspaceScript } from '../screenScripts';

// Arcie's lines for the failed Validate, the console nudges, the card idle
// lines, the bonus idle lines and the CLI page.

describe('nudgeAt', () => {
  const nudges = [
    { afterMs: 2000, moment: 'a' },
    { afterMs: 4000, moment: 'b' },
  ];
  it('is null before the first nudge, then the latest one due', () => {
    expect(nudgeAt(1999, nudges)).toBeNull();
    expect(nudgeAt(2000, nudges)).toBe(0);
    expect(nudgeAt(3999, nudges)).toBe(0);
    expect(nudgeAt(4000, nudges)).toBe(1);
    expect(nudgeAt(99999, nudges)).toBe(1);
    expect(nudgeAt(5000, undefined)).toBeNull();
  });
});

describe('console lines', () => {
  const w = workspaceScript({ passed: 1, total: 3 });

  it('has the failed Validate lines and the fixed line', () => {
    for (const key of ['valFail', 'valFailAgain', 'valFailMany', 'fixed']) expect(w.moments[key]?.line, key).toBeTruthy();
  });

  it('nudges at two and four minutes, and idles silently in between', () => {
    expect(CONSOLE_NUDGE_MS).toEqual([120000, 240000]);
    expect(w.nudges?.map((n) => n.afterMs)).toEqual([120000, 240000]);
    expect(w.nudges?.[0].moment.line).toContain('Thinking is allowed');
    expect(w.nudges?.[1].moment.line).toContain('incident log');
    expect(w.idle.every((m) => !m.line)).toBe(true);
  });

  it('gives hosted, CLI and local cards one spoken line, once', () => {
    for (const key of ['used', 'cli', 'local']) {
      const s = withCardIdle(w, key);
      const spoken = s.idle.filter((m) => m.line);
      expect(spoken, key).toHaveLength(1);
      expect(spoken[0].once, key).toBe(true);
    }
    expect(withCardIdle(w, 'valPass')).toBe(w);
  });
});

describe('page idle lines', () => {
  const base = { rank: 12, percentile: 'Top 8%', streakDays: 12, badges: 3, dailyBonus: 50 };
  it('says the streak lines on the profile only while today is open', () => {
    const open = profileScript({ ...base, dailyDone: false }).idle.filter((m) => m.line);
    const done = profileScript({ ...base, dailyDone: true }).idle.filter((m) => m.line);
    expect(open.map((m) => m.arms)).toEqual(['tune', 'stretch']);
    expect(done).toHaveLength(1);
    expect(done[0].line).toContain('flame');
  });

  it('talks about the opened case on the Archive while it is unsolved', () => {
    const s = archiveScript({ total: 15, solved: 7, opened: { num: '08' } });
    expect(s.idle.some((m) => m.line.includes('08'))).toBe(true);
  });
});

describe('CLI page', () => {
  it('has a line for each state of the page', () => {
    for (const key of ['arrive', 'os', 'copied', 'noDocker', 'code', 'paired', 'denied', 'expired']) {
      expect(CLI_SCRIPT.moments[key]?.line, key).toBeTruthy();
    }
    expect(CLI_SCRIPT.idle.map((m) => m.arms)).toEqual(['tune', 'stretch']);
  });
});
