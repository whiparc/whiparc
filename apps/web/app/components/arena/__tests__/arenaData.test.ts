import { describe, expect, it } from 'vitest';
import {
  CASES,
  CASE_WORKSPACES,
  caseNumber,
  caseStatus,
  filterCases,
  findCase,
  passedCount,
  ringOffset,
  slugify,
  solvedCount,
} from '../arenaData';

describe('arena sample data', () => {
  it('has fifteen cases with unique slugs', () => {
    expect(CASES).toHaveLength(15);
    expect(new Set(CASES.map((c) => c.slug)).size).toBe(15);
  });

  it('builds URL-safe slugs', () => {
    expect(slugify("The Pod That Wouldn't Die")).toBe('the-pod-that-wouldn-t-die');
    expect(slugify('DNS, Again')).toBe('dns-again');
  });

  it('finds a case by slug', () => {
    expect(findCase('the-pipeline-is-on-fire')?.num).toBe(7);
    expect(findCase('nope')).toBeUndefined();
  });

  it('pads case numbers to two digits', () => {
    expect(caseNumber(7)).toBe('07');
    expect(caseNumber(15)).toBe('15');
  });
});

describe('caseStatus', () => {
  it('marks solved cases, the first unsolved as current, the rest locked', () => {
    expect(solvedCount()).toBe(6);
    expect(caseStatus(CASES[0])).toBe('solved');
    expect(caseStatus(CASES[6])).toBe('current');
    expect(caseStatus(CASES[7])).toBe('locked');
  });
});

describe('filterCases', () => {
  it('returns everything for All with no query', () => {
    expect(filterCases('All', '')).toHaveLength(15);
  });

  it('filters by category and title, ignoring case', () => {
    expect(filterCases('Kubernetes', '').every((c) => c.category === 'Kubernetes')).toBe(true);
    expect(filterCases('All', 'PIPELINE').map((c) => c.num)).toEqual([7]);
    expect(filterCases('Security', 'pipeline')).toHaveLength(0);
  });
});

describe('ringOffset', () => {
  it('matches the design for 6 of 15', () => {
    expect(ringOffset(6, 15)).toBe(135.7);
  });

  it('clamps to empty and full', () => {
    expect(ringOffset(0, 15)).toBe(226.2);
    expect(ringOffset(20, 15)).toBe(0);
    expect(ringOffset(1, 0)).toBe(226.2);
  });
});

describe('case workspaces', () => {
  it('only exist for known cases', () => {
    for (const num of Object.keys(CASE_WORKSPACES)) {
      expect(CASES.some((c) => c.num === Number(num))).toBe(true);
    }
  });

  it('counts passed checks as in the design', () => {
    const ws = CASE_WORKSPACES[7];
    expect(passedCount(ws.criteria)).toBe(2);
    expect(passedCount(ws.output)).toBe(2);
    expect(ws.output).toHaveLength(3);
  });
});
