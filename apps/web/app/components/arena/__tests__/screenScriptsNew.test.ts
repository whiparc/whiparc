import { describe, expect, it } from 'vitest';
import { HANDLE_SCRIPT, PLANS_SCRIPT, archiveScript, profileScript, workspaceScript } from '../screenScripts';

// The moments added for the six screens: handle, plans, console results,
// hosted time, daily and streak, case unlocked.

describe('new Arcie moments', () => {
  it('has a line for every handle state, and says a line when it idles', () => {
    expect(Object.keys(HANDLE_SCRIPT.moments).sort()).toEqual(['bad', 'pick', 'saved', 'taken']);
    for (const m of Object.values(HANDLE_SCRIPT.moments)) expect(m.line.length).toBeGreaterThan(10);
    expect(HANDLE_SCRIPT.idle.map((m) => m.label)).toEqual(['IDLE · TUNE', 'IDLE · PEEK', 'IDLE · STRETCH']);
  });

  it('has a line for Plans and for a Pro player', () => {
    expect(Object.keys(PLANS_SCRIPT.moments).sort()).toEqual(['main', 'pro']);
    expect(PLANS_SCRIPT.tour).toEqual(['main']);
  });

  it('adds the unlock moments to the Archive only while one plays', () => {
    const quiet = archiveScript({ total: 15, solved: 6 });
    expect(quiet.moments.closing).toBeUndefined();
    const playing = archiveScript({ total: 15, solved: 7, unlock: { openedNum: '08', openedTitle: 'Who Deleted Prod?' } });
    for (const key of ['closing', 'unsealing', 'ready']) expect(playing.moments[key]?.line).toBeTruthy();
    expect(playing.moments.ready.label).toContain('08');
  });

  it('gives the console hosted and local moments', () => {
    const w = workspaceScript({ passed: 2, total: 3 });
    for (const key of ['valPass', 'replay', 'used', 'cli', 'connected', 'local', 'ready', 'running', 'passed']) {
      expect(w.moments[key], key).toBeDefined();
    }
    expect(w.tour).toEqual(['ready']);
  });
});

describe('profile tour', () => {
  it('visits the daily case only when a bonus was earned', () => {
    const plain = profileScript({ rank: 184, percentile: 'Top 8%', streakDays: 12, badges: 0 });
    expect(plain.tour).not.toContain('daily');
    const earned = profileScript({ rank: 184, percentile: 'Top 8%', streakDays: 12, badges: 0, dailyBonus: 50 });
    expect(earned.tour).toContain('daily');
    expect(earned.moments.daily.line).toBeTruthy();
  });
});
