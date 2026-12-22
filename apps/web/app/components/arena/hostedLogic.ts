// Hosted time for free players: the meter beside Run, the one-time warning and
// the "used up" answer. The minutes are sample data (arenaSample.ts HOSTED)
// until GET /api/arena/me carries them.

import { HOSTED } from './arenaSample';

export type MeterLevel = 'ok' | 'amber' | 'red';

export function meterLevel(minutesLeft: number): MeterLevel {
  if (minutesLeft <= 0) return 'red';
  return minutesLeft > HOSTED.amberBelowMinutes ? 'ok' : 'amber';
}

export const METER_COLOR: Record<MeterLevel, string> = { ok: '#22C55E', amber: '#F59E0B', red: '#EF4444' };

/** "1 H 48 M LEFT" above an hour, "9 MIN LEFT" below it. */
export function meterLabel(minutesLeft: number): string {
  const m = Math.max(0, Math.round(minutesLeft));
  if (m >= 60) return `${Math.floor(m / 60)} H ${m % 60} M LEFT`;
  return `${m} MIN LEFT`;
}

/** Share of the allowance left, 0 to 1, for the bar. */
export function meterFill(minutesLeft: number): number {
  return Math.min(1, Math.max(0, minutesLeft / HOSTED.capMinutes));
}

/** True once, when the time left falls from above the warning line to at or below it. */
export function crossedWarning(before: number, after: number): boolean {
  return before > HOSTED.warnAtMinutes && after <= HOSTED.warnAtMinutes && after > 0;
}

/** Whether a case is one the free plan runs in the browser. */
export function isHostedFree(caseNum: number): boolean {
  return HOSTED.freeCaseNums.includes(caseNum);
}

/**
 * Minutes left from the sample, or from a `?hosted=` value on the console URL
 * (a number of minutes). A bad value falls back to the sample.
 */
export function minutesFromQuery(value: string | null | undefined): number {
  if (value == null || value === '') return HOSTED.sampleMinutesLeft;
  const n = Number(value);
  if (!Number.isFinite(n)) return HOSTED.sampleMinutesLeft;
  return Math.min(HOSTED.capMinutes, Math.max(0, Math.round(n)));
}

/** The local-play states a player can be in once the CLI is set up. */
export type LocalState = 'off' | 'connected' | 'quiet';
