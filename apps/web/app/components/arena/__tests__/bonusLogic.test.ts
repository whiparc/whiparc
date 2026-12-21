import { describe, expect, it } from 'vitest';
import { daysToGo, formatPoints, signed, streakLine } from '../bonusLogic';
import { BONUS, DAILY_CASE, STREAK } from '../arenaSample';

describe('streak card', () => {
  it('points at the next milestone from 12 days', () => {
    expect(streakLine(STREAK.current)).toEqual({ milestone: 14, bonus: BONUS.streak, toGo: 2 });
  });

  it('walks through 7, 14 and 30, then stops', () => {
    expect(streakLine(0)?.milestone).toBe(7);
    expect(streakLine(14)?.milestone).toBe(30);
    expect(streakLine(30)).toBeNull();
  });

  it('says day or days', () => {
    expect(daysToGo(1)).toBe('1 day to go');
    expect(daysToGo(2)).toBe('2 days to go');
  });
});

describe('points text', () => {
  it('signs and groups points', () => {
    expect(signed(500)).toBe('+500');
    expect(signed(-50)).toBe('-50');
    expect(formatPoints(2340)).toBe('2,340');
  });

  it('the sample bonuses are the designed ones', () => {
    expect(BONUS.solveHard).toBe(500);
    expect(BONUS.daily).toBe(50);
    expect(BONUS.streak).toBe(100);
    expect(BONUS.streakMilestones).toEqual([7, 14, 30]);
    expect(DAILY_CASE.caseNum).toBeGreaterThan(0);
  });
});
