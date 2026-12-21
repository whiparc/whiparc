import { describe, expect, it } from 'vitest';
import { closedLast, findUnlock, readStatuses, writeStatuses, type StatusMap } from '../unlockLogic';
import { SOLVED_KEY, markSampleSolved, readSampleSolved, withSampleSolved } from '../sampleProgress';
import { CASES } from '../arenaData';

const order = ['a', 'b', 'c'];

function memory() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
}

describe('findUnlock', () => {
  const before: StatusMap = { a: 'current', b: 'locked', c: 'locked' };

  it('finds the case that closed and the one that opened', () => {
    expect(findUnlock(before, { a: 'solved', b: 'current', c: 'locked' }, order)).toEqual({ closed: 'a', opened: 'b' });
  });

  it('is quiet on a first visit and when nothing changed', () => {
    expect(findUnlock(null, { a: 'solved', b: 'current', c: 'locked' }, order)).toBeUndefined();
    expect(findUnlock(before, before, order)).toBeUndefined();
  });

  it('has nothing to open after the last case', () => {
    const near: StatusMap = { a: 'solved', b: 'solved', c: 'current' };
    const done: StatusMap = { a: 'solved', b: 'solved', c: 'solved' };
    expect(findUnlock(near, done, order)).toBeUndefined();
    expect(closedLast(near, done, order)).toBe(true);
    expect(closedLast(done, done, order)).toBe(false);
  });
});

describe('status memory', () => {
  it('round-trips and ignores bad data', () => {
    const s = memory();
    expect(readStatuses(s)).toBeNull();
    writeStatuses(s, { a: 'solved' });
    expect(readStatuses(s)).toEqual({ a: 'solved' });
    s.setItem('whiparc-arena-archive-statuses', '{nope');
    expect(readStatuses(s)).toBeNull();
  });
});

describe('sample progress', () => {
  it('remembers a closed case and marks it solved over the sample', () => {
    const s = memory();
    const open = CASES.find((c) => !c.solved)!;
    markSampleSolved(s, open.slug);
    markSampleSolved(s, open.slug);
    expect(readSampleSolved(s)).toEqual([open.slug]);
    const merged = withSampleSolved(CASES, readSampleSolved(s));
    expect(merged.find((c) => c.slug === open.slug)?.solved).toBe(true);
    expect(withSampleSolved(CASES, [])).toBe(CASES);
  });

  it('survives garbage in storage', () => {
    const s = memory();
    s.setItem(SOLVED_KEY, '"x"');
    expect(readSampleSolved(s)).toEqual([]);
  });
});
