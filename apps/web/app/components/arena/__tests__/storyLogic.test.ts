import { describe, expect, it } from 'vitest';
import {
  ARCIE_HOME,
  ARCIE_SECTOR,
  CASE_01,
  HOTSPOTS,
  clampToWalkable,
  followCamera,
  isWalkable,
  lineSeconds,
  pathBetween,
  pressLine,
  stepAlong,
  zoneOf,
} from '../story/storyLogic';
import { findCase } from '../arenaData';

describe('story floor plan', () => {
  it('keeps points inside the rooms and pulls others back', () => {
    expect(isWalkable(ARCIE_HOME)).toBe(true);
    expect(isWalkable(ARCIE_SECTOR)).toBe(true);
    expect(clampToWalkable({ x: 3, z: -8 })).toEqual({ x: 1.2, z: -8 });
    expect(clampToWalkable({ x: 0, z: 1 })).toEqual({ x: 0, z: 1 });
  });

  it('routes through both doorways in either direction without leaving the floor', () => {
    for (const [from, to] of [
      [ARCIE_HOME, ARCIE_SECTOR],
      [ARCIE_SECTOR, ARCIE_HOME],
    ]) {
      let pos = from;
      let path = pathBetween(from, to);
      for (let i = 0; i < 1000 && path.length > 0; i += 1) {
        ({ pos, path } = stepAlong(pos, path, 0.1));
        expect(isWalkable(pos)).toBe(true);
      }
      expect(pos).toEqual(to);
    }
  });

  it('walks straight within one room', () => {
    expect(pathBetween({ x: 0, z: 0 }, { x: 2, z: 2 })).toEqual([{ x: 2, z: 2 }]);
  });

  it('lets the player stand at every object', () => {
    for (const spot of HOTSPOTS) expect(isWalkable(spot.stand)).toBe(true);
  });

  it('names the three areas', () => {
    expect([zoneOf(ARCIE_HOME), zoneOf({ x: 0, z: -9 }), zoneOf(ARCIE_SECTOR)]).toEqual([0, 1, 2]);
  });
});

describe('follow camera', () => {
  it('sits behind Arcie, and beside him when he talks', () => {
    const arcie = { x: 0, z: 1 };
    expect(followCamera(arcie, 0, false)).toMatchObject({ x: 0, z: -2.2 });
    expect(followCamera(arcie, 0, true)).toMatchObject({ x: 1.7, z: 3.6 });
  });

  it('takes the other side when a wall is in the way', () => {
    expect(followCamera({ x: 4.5, z: 2.9 }, 0, true)).toMatchObject({ x: 2.8, z: 4.7 });
  });

  it('never goes through the corridor walls', () => {
    const at = followCamera({ x: 0, z: -9 }, Math.PI, true);
    expect(isWalkable(at)).toBe(true);
  });
});

describe('case 01 story', () => {
  it('belongs to the real case', () => {
    expect(findCase(CASE_01.slug)?.title).toBe(CASE_01.title);
  });

  it('finishes a line on the first press and moves on with the next', () => {
    const lines = CASE_01.learnings.slice(0, 2);
    const first = pressLine({ lines, index: 0, chars: 3 });
    expect(first).toMatchObject({ index: 0, chars: lines[0].text.length });
    expect(pressLine(first!)).toMatchObject({ index: 1, chars: 0 });
    expect(pressLine({ lines, index: 1, chars: lines[1].text.length })).toBeNull();
  });

  it('gives longer lines more time, within limits', () => {
    expect(lineSeconds('Hi.')).toBe(2.2);
    expect(lineSeconds(CASE_01.briefing[0].text)).toBeGreaterThan(5);
    expect(lineSeconds('x'.repeat(500))).toBe(7);
  });
});
