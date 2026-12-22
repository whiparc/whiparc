import { describe, expect, it } from 'vitest';
import { SCREEN_IDLE_AFTER_MS, SCREEN_IDLE_STEP_MS, idleTurn } from '../arcieLogic';
import {
  BADGES,
  CASES,
  CASE_WORKSPACES,
  PLAYER,
  PROBLEM_OF_THE_DAY,
  passedCount,
  solvedCount,
} from '../arenaData';
import { archiveScript, caseScript, challengesScript, profileScript, words, workspaceScript } from '../screenScripts';

describe('screen idle round', () => {
  it('starts after seven seconds and takes each action in order', () => {
    expect(idleTurn(SCREEN_IDLE_AFTER_MS - 1, 3)).toBeNull();
    const turns = [0, 1, 2, 3].map((n) => idleTurn(SCREEN_IDLE_AFTER_MS + n * SCREEN_IDLE_STEP_MS, 3));
    expect(turns).toEqual([0, 1, 2, 0]);
  });
});

describe('lines built from the screen data', () => {
  it('spells counts out', () => {
    expect([words(6), words(15), words(40), words(62), words(184)]).toEqual([
      'six',
      'fifteen',
      'forty',
      'sixty-two',
      '184',
    ]);
  });

  // The wording approved on the script board, for today's data.
  it('matches the script board', () => {
    const challenges = challengesScript({
      total: CASES.length,
      solved: solvedCount(),
      resetsIn: PROBLEM_OF_THE_DAY.resetsIn,
    });
    expect(challenges.moments.arrive.line).toBe(
      "Fifteen cases, six closed. I'm not keeping score. I'm a TV, I keep everything.",
    );
    expect(challenges.moments.potd.line).toBe('Resets in six hours. Like my patience, but more reliable.');
    expect(challenges.moments.closed.line).toContain('of fifteen. Look at you');

    const archive = archiveScript({ total: 15, solved: 6, next: { num: '07', onFire: true } });
    expect(archive.moments.next.line).toBe("Case 07 is next. It's on fire. That's the title, not a warning. Mostly.");
    expect(archive.moments.progress.line).toBe(
      'Forty percent of the timeline is holding. The other sixty is being dramatic.',
    );

    const ws = CASE_WORKSPACES[7];
    const workspace = workspaceScript({
      passed: passedCount(ws.output),
      total: ws.output.length,
      failing: ws.resources.find((r) => r.state === 'fail')?.label,
    });
    expect(workspace.moments.checks.line).toBe('Two out of three. The ECS service still disagrees with you.');

    const profile = profileScript({
      rank: PLAYER.rank,
      percentile: PLAYER.percentile,
      streakDays: PLAYER.streakDays,
      badges: BADGES.length,
    });
    expect(profile.moments.arrive.line).toBe("Rank 161. Top 8 percent. I'd clap, but the gloves muffle it.");
    expect(profile.moments.streak.line).toBe("Twelve days in a row. Don't break it. I've grown attached.");
  });

  it('only offers the console and the pipeline joke where they are true', () => {
    const open = caseScript({ num: '07', title: 'The pipeline is on fire', onFire: true, hasConsole: true });
    expect(open.tour).toEqual(['arrive', 'reading', 'enter']);

    const other = caseScript({ num: '09', title: 'Who deleted prod?', onFire: false, hasConsole: false });
    expect(other.tour).toEqual(['arrive']);
    expect(other.moments.arrive.line).toBe('Case 09. Who deleted prod? Check the logs.');
  });

  it('keeps quiet while idling in the console', () => {
    const script = workspaceScript({ passed: 0, total: 3 });
    expect(script.idle.every((m) => m.line === '')).toBe(true);
    expect(script.tour).toEqual(['ready']);
  });
});
