import { describe, expect, it } from 'vitest';
import { blinkGap, gazeToward, nextIdleAction, placeFor } from '../arcieLogic';

describe('placeFor', () => {
  const spots = [
    { id: 'case' as const, top: 500, height: 240 },
    { id: 'how' as const, top: 900, height: 240 },
    { id: 'top' as const, top: 1300, height: 240 },
  ];

  it('keeps him in the hero at the top of the screen', () => {
    expect(placeFor(0, 2000, spots)).toBe('hero');
  });

  it('sends him to the last spot that is mostly in view', () => {
    expect(placeFor(100, 700, spots)).toBe('case');
    expect(placeFor(600, 1100, spots)).toBe('how');
    expect(placeFor(900, 1500, spots)).toBe('top');
  });

  it('stays in the hero until a spot is in view', () => {
    expect(placeFor(100, 600, spots)).toBe('hero');
  });
});

describe('idle actions', () => {
  it('never plays the same one twice running', () => {
    let previous = nextIdleAction(null, () => 0);
    for (const roll of [0, 0.3, 0.6, 0.99]) {
      const next = nextIdleAction(previous, () => roll);
      expect(next).not.toBe(previous);
      previous = next;
    }
  });
});

describe('eyes', () => {
  it('looks toward the cursor without leaving the eye', () => {
    const far = gazeToward(5000, -5000, 1440, 900);
    expect(far).toEqual({ x: 4, y: -3.5 });
    expect(gazeToward(0, 0, 1440, 900)).toEqual({ x: 0, y: 0 });
  });

  it('blinks every three to six seconds', () => {
    expect(blinkGap(() => 0)).toBe(3000);
    expect(blinkGap(() => 1)).toBe(6000);
  });
});
