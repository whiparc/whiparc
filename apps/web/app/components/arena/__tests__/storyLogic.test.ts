import { describe, expect, it } from 'vitest';
import {
  ARCIE_HOME,
  ARCIE_SECTOR,
  CASE_01,
  HOTSPOTS,
  PLAYER_SPAWN,
  ROOMS,
  aimAt,
  clampToWalkable,
  isWalkable,
  lineSeconds,
  pathBetween,
  personalise,
  pressLine,
  roomOf,
  roomsSeenFrom,
  stepAlong,
  walkStep,
  zoneOf,
  type RoomId,
} from '../story/storyLogic';
import { NPCS, greetings } from '../story/people';
import { findCase } from '../arenaData';

describe('story floor plan', () => {
  it('keeps points inside the rooms and pulls others back', () => {
    expect(isWalkable(ARCIE_HOME)).toBe(true);
    expect(isWalkable(ARCIE_SECTOR)).toBe(true);
    expect(clampToWalkable({ x: 3, z: -8 }).x).toBeCloseTo(-1.5);
    expect(clampToWalkable({ x: 0, z: 1 })).toEqual({ x: 0, z: 1 });
  });

  /** Walks a route a small step at a time, never leaving the floor. */
  function follow(from: { x: number; z: number }, to: { x: number; z: number }) {
    let pos = from;
    let path = pathBetween(from, to);
    for (let i = 0; i < 2000 && path.length > 0; i += 1) {
      ({ pos, path } = stepAlong(pos, path, 0.1));
      expect(isWalkable(pos)).toBe(true);
    }
    expect(pos).toEqual(to);
  }

  it('routes through both doorways in either direction without leaving the floor', () => {
    follow(ARCIE_HOME, ARCIE_SECTOR);
    follow(ARCIE_SECTOR, ARCIE_HOME);
  });

  it('routes between every pair of rooms through their doorways', () => {
    const middle = (id: RoomId) => {
      const { x0, x1, z0, z1 } = ROOMS[id].rect;
      return { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
    };
    const ids = Object.keys(ROOMS) as RoomId[];
    for (const a of ids) {
      expect(roomOf(middle(a))).toBe(a);
      for (const b of ids) follow(middle(a), middle(b));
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

describe('walking on your own', () => {
  it('stops at a wall and slides along it', () => {
    expect(walkStep({ x: 3.1, z: 0 }, 0.1, 0.1)).toEqual({ x: 3.1, z: 0.1 });
  });

  it('goes round the desk, not through it', () => {
    expect(walkStep({ x: 0, z: 2.7 }, 0, -0.1)).toEqual({ x: 0, z: 2.7 });
    expect(walkStep({ x: 0, z: 2 }, 0, 0.1)).toEqual({ x: 0, z: 2.1 });
  });

  it('reaches the wing but stays out of locked rooms', () => {
    let at = { x: -2.45, z: 0 };
    for (let i = 0; i < 300; i += 1) at = walkStep(at, 0, -0.1);
    expect(roomOf(at)).toBe('wing');
    let door = { x: 2.45, z: 0 };
    for (let i = 0; i < 100; i += 1) door = walkStep(door, 0, -0.1);
    expect(door.z).toBeCloseTo(-2.7);
  });

  it('walks through the side doors', () => {
    let at = { x: 0, z: 4.9 };
    for (let i = 0; i < 60; i += 1) at = walkStep(at, -0.1, 0);
    expect(roomOf(at)).toBe('records');
    at = { x: 0, z: 4.3 };
    for (let i = 0; i < 60; i += 1) at = walkStep(at, 0, 0.1);
    expect(roomOf(at)).toBe('scorers');
  });

  it('draws only the rooms a doorway lets you see', () => {
    expect([...roomsSeenFrom('records')].sort()).toEqual(['office', 'records']);
    expect(roomsSeenFrom('scorers').has('map')).toBe(true);
    expect(roomsSeenFrom('wing').has('records')).toBe(false);
  });
});

describe('aiming', () => {
  const targets = [
    { id: 'ahead', at: [0, 1.65, -2] as [number, number, number] },
    { id: 'aside', at: [2, 1.65, -2] as [number, number, number] },
  ];

  it('picks what the dot is on', () => {
    expect(aimAt([0, 1.65, 0], 0, 0, targets)).toBe('ahead');
    expect(aimAt([0, 1.65, 0], -Math.PI / 4, 0, targets)).toBe('aside');
  });

  it('picks nothing when looking away or too far off', () => {
    expect(aimAt([0, 1.65, 0], Math.PI, 0, targets)).toBeNull();
    expect(aimAt([0, 1.65, 9], 0, 0, targets)).toBeNull();
  });
});

describe('the player\'s handle and the clerks', () => {
  it('puts the handle into every line Arcie says', () => {
    for (const line of [...CASE_01.walk, ...CASE_01.briefing, CASE_01.win, ...CASE_01.learnings]) {
      expect(line.text).toContain('{handle}');
      expect(personalise(line, 'neo').text).not.toContain('{handle}');
    }
  });

  it('greets by the hour, always by name', () => {
    expect(greetings(9)[0]).toContain('morning');
    expect(greetings(14)[0]).toContain('afternoon');
    expect(greetings(20)[0]).toContain('evening');
    for (const hour of [2, 9, 14, 20, 23]) for (const line of greetings(hour)) expect(line).toContain('{handle}');
  });

  it('keeps every clerk and porter on the floor of their own room', () => {
    expect(NPCS.length).toBeGreaterThanOrEqual(6);
    for (const npc of NPCS) {
      for (const point of npc.path) {
        expect(isWalkable(point)).toBe(true);
        expect(roomOf(point)).toBe(npc.room);
      }
    }
    expect(isWalkable(PLAYER_SPAWN)).toBe(true);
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
