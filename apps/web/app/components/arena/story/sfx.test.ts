import { describe, expect, it } from 'vitest';
import { audio, fromEar, hear, loudness } from './sfx';

describe('story sound', () => {
  it('fades with distance and is gone at the reach', () => {
    expect(loudness(0, 4)).toBe(1);
    expect(loudness(2, 4)).toBeCloseTo(0.25);
    expect(loudness(9, 4)).toBe(0);
  });

  it('measures from where you stand', () => {
    hear(1, 1);
    expect(fromEar([1, 1], 3)).toBe(1);
    expect(fromEar([4, 5], 3)).toBe(0);
  });

  it('makes nothing until sound is turned on', () => {
    expect(audio()).toBeNull();
  });
});
