import { describe, expect, it } from 'vitest';
import {
  beginRun,
  checkRows,
  criterionStates,
  finishRun,
  footerFor,
  isClosed,
  mmss,
  ordinal,
  outputHeading,
  passedChecks,
  runStartFailed,
  runWillNotStart,
  startState,
  validate,
  validateNote,
} from '../consoleLogic';
import { SAMPLE_CHECKS } from '../arenaSample';

describe('console results', () => {
  it('starts with nothing checked and no rows', () => {
    const s = startState();
    expect(s.phase).toBe('start');
    expect(passedChecks(s)).toBe(0);
    expect(checkRows(s)).toEqual([]);
    expect(criterionStates(s).every((c) => c === 'pending')).toBe(true);
  });

  it('Validate fails the security group twice, then passes', () => {
    const first = validate(startState());
    expect(first.phase).toBe('val_fail');
    expect(first.results.sg).toBe('fail');
    expect(first.results.vpc).toBe('pass');
    const rows = checkRows(first);
    expect(rows).toHaveLength(SAMPLE_CHECKS.length);
    expect(rows.find((r) => r.def.live)?.status).toBe('onrun');

    const second = validate(first);
    expect(second.phase).toBe('val_fail');
    expect(second.results.sg).toBe('fail');

    const third = validate(second);
    expect(third.phase).toBe('val_pass');
    expect(third.results.sg).toBe('pass');
    expect(footerFor(third)?.tone).toBe('pass');
  });

  it('tells a first fail from the same check failing again, and from a fix', () => {
    const first = validate(startState());
    const second = validate(first);
    const third = validate(second);
    expect([first.note, second.note, third.note]).toEqual(['fail', 'again', 'fixed']);
    expect(first.failed).toEqual(['sg']);
    expect([first.failStreak, second.failStreak, third.failStreak]).toEqual([1, 2, 0]);
    expect(validate(startState(true)).note).toBe('pass');
  });

  it('words the output for each Validate on the failed-Validate board', () => {
    const first = validate(startState());
    const second = validate(first);
    const third = validate(second);
    expect(outputHeading(first)).toEqual({ kick: 'VALIDATE · STATIC CHECKS', sub: '0.3 S · NO SANDBOX USED' });
    expect(outputHeading(second).kick).toBe('VALIDATE · STATIC CHECKS · 2ND TRY');
    expect(outputHeading(third)).toEqual({ kick: 'VALIDATE · STATIC CHECKS', sub: '0.4 S · NO SANDBOX USED' });
    expect(footerFor(first)?.headline).toBe('1 of 2 static checks pass');
    expect(footerFor(second)?.headline).toBe('Still 1 of 2 static checks pass');
    expect(footerFor(second)?.note).toContain('Same rule, same result');
    expect(footerFor(third)?.headline).toBe('2 of 2 static checks pass · fixed since the last Validate');
  });

  it('a Run with a failing security group fails the whole Run', () => {
    const run = finishRun(beginRun(validate(startState())));
    expect(run.phase).toBe('run_fail');
    expect(run.results.sg).toBe('fail');
  });

  it('the first Run fails on the live check, the next one solves', () => {
    const ready = validate(validate(validate(startState())));
    const failed = finishRun(beginRun(ready));
    expect(failed.phase).toBe('run_fail');
    expect(failed.results.ecs).toBe('fail');
    expect(footerFor(failed)?.tone).toBe('fail');

    const solved = finishRun(beginRun(failed));
    expect(solved.phase).toBe('solved');
    expect(passedChecks(solved)).toBe(SAMPLE_CHECKS.length);
    expect(isClosed(solved)).toBe(true);
  });

  it('shows the live check as running while a Run is in progress', () => {
    const running = beginRun(validate(validate(validate(startState()))));
    expect(running.phase).toBe('running');
    expect(criterionStates(running).filter((c) => c === 'running')).toHaveLength(1);
    expect(checkRows(running).find((r) => r.def.live)?.status).toBe('waiting');
  });

  it('a replay of a closed case never fails and pays nothing', () => {
    const replay = validate(startState(true));
    expect(replay.phase).toBe('val_pass');
    expect(finishRun(beginRun(replay)).phase).toBe('solved');
    expect(isClosed(replay)).toBe(true);
  });

  it('a Run that cannot start keeps the results and is retryable', () => {
    const before = validate(validate(validate(startState())));
    const err = runStartFailed(before);
    expect(err.phase).toBe('run_error');
    expect(err.results).toEqual(before.results);
    expect(runWillNotStart(1)).toBe(false);
  });
});

describe('validate notes', () => {
  it('names a fail, a repeat, a lot of red and a fix', () => {
    expect(validateNote([], ['sg'])).toBe('fail');
    expect(validateNote(['sg'], ['sg'])).toBe('again');
    expect(validateNote(['sg'], ['vpc'])).toBe('fail');
    expect(validateNote([], ['vpc', 'sg', 'ecs'])).toBe('many');
    expect(validateNote(['sg'], [])).toBe('fixed');
    expect(validateNote([], [])).toBe('pass');
  });

  it('writes the try as an ordinal', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal)).toEqual(['1ST', '2ND', '3RD', '4TH', '11TH', '12TH', '13TH', '21ST', '22ND']);
  });
});

describe('mmss', () => {
  it('formats seconds as a clock', () => {
    expect(mmss(0)).toBe('00:00');
    expect(mmss(82)).toBe('01:22');
  });
});
