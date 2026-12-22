'use client';

// SAMPLE progress. The cases' solved flags live in arenaData.ts and do not
// move, so a case closed in the console is remembered here, in this browser,
// until GET /api/arena/cases and the real solve flow replace it. The Archive,
// the case file and Challenges merge it over the sample so the next case opens.

import { useState } from 'react';
import { CASES, type ArenaCase } from './arenaData';

export const SOLVED_KEY = 'whiparc-arena-sample-solved';

export function readSampleSolved(storage: Pick<Storage, 'getItem'>): string[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(SOLVED_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function markSampleSolved(storage: Pick<Storage, 'getItem' | 'setItem'>, slug: string): void {
  const solved = new Set(readSampleSolved(storage));
  solved.add(slug);
  try {
    storage.setItem(SOLVED_KEY, JSON.stringify([...solved]));
  } catch {
    // Storage blocked: the next case simply stays sealed in the sample.
  }
}

/** The sample cases with the ones closed in this browser marked solved. */
export function withSampleSolved(cases: ArenaCase[], solved: string[]): ArenaCase[] {
  if (solved.length === 0) return cases;
  const set = new Set(solved);
  return cases.map((c) => (set.has(c.slug) && !c.solved ? { ...c, solved: true } : c));
}

/** The cases as this browser knows them. Only call it on screens that render after the session loads. */
export function useSampleCases(): ArenaCase[] {
  const [cases] = useState(() =>
    typeof window === 'undefined' ? CASES : withSampleSolved(CASES, readSampleSolved(window.localStorage)),
  );
  return cases;
}
