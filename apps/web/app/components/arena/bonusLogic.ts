// Daily and streak bonus text: what the streak card says about the next
// milestone, and how the points log reads. Sizes and rules are placeholders in
// arenaSample.ts.

import { BONUS, nextMilestone } from './arenaSample';

/** "14 days: +100 streak bonus · 2 days to go", or null past the last milestone. */
export function streakLine(days: number): { milestone: number; bonus: number; toGo: number } | null {
  const milestone = nextMilestone(days);
  if (milestone === undefined) return null;
  return { milestone, bonus: BONUS.streak, toGo: milestone - days };
}

export function daysToGo(toGo: number): string {
  return `${toGo} ${toGo === 1 ? 'day' : 'days'} to go`;
}

export function signed(points: number): string {
  return `${points >= 0 ? '+' : '-'}${Math.abs(points).toLocaleString('en-US')}`;
}

/** The leaderboard's points column: the total, with today's gain on your row. */
export function formatPoints(points: number): string {
  return points.toLocaleString('en-US');
}
