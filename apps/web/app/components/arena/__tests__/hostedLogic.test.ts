import { describe, expect, it } from 'vitest';
import { crossedWarning, isHostedFree, meterFill, meterLabel, meterLevel, minutesFromQuery } from '../hostedLogic';
import { HOSTED } from '../arenaSample';

describe('hosted time meter', () => {
  it('goes green, amber and red as time runs out', () => {
    expect(meterLevel(108)).toBe('ok');
    expect(meterLevel(HOSTED.amberBelowMinutes)).toBe('amber');
    expect(meterLevel(1)).toBe('amber');
    expect(meterLevel(0)).toBe('red');
  });

  it('labels hours and minutes, then plain minutes', () => {
    expect(meterLabel(108)).toBe('1 H 48 M LEFT');
    expect(meterLabel(9)).toBe('9 MIN LEFT');
    expect(meterLabel(-4)).toBe('0 MIN LEFT');
  });

  it('keeps the bar between empty and full', () => {
    expect(meterFill(HOSTED.capMinutes * 2)).toBe(1);
    expect(meterFill(-1)).toBe(0);
    expect(meterFill(HOSTED.capMinutes / 2)).toBe(0.5);
  });

  it('warns once, when time falls to the warning line', () => {
    expect(crossedWarning(14, 2)).toBe(true);
    expect(crossedWarning(9, 5)).toBe(false);
    expect(crossedWarning(14, 0)).toBe(false);
    expect(crossedWarning(100, 90)).toBe(false);
  });

  it('only the first two cases run free in the browser', () => {
    expect(isHostedFree(1)).toBe(true);
    expect(isHostedFree(2)).toBe(true);
    expect(isHostedFree(7)).toBe(false);
  });

  it('reads ?hosted= and falls back to the sample on anything odd', () => {
    expect(minutesFromQuery('0')).toBe(0);
    expect(minutesFromQuery('14')).toBe(14);
    expect(minutesFromQuery('9999')).toBe(HOSTED.capMinutes);
    expect(minutesFromQuery('nope')).toBe(HOSTED.sampleMinutesLeft);
    expect(minutesFromQuery(null)).toBe(HOSTED.sampleMinutesLeft);
  });
});
