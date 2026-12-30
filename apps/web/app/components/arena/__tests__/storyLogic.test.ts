import { describe, expect, it } from 'vitest';
import {
  ARCIE_HOME,
  ARCIE_SECTOR,
  BRIEF_SPOT,
  CABINET_SPOT,
  CASE_01,
  DESK_WAY,
  DOORS,
  HOTSPOTS,
  PLAYER_SPAWN,
  RIDES,
  ROOMS,
  ROOM_IDS,
  SOLIDS,
  aimAt,
  clampToWalkable,
  clearLine,
  floorY,
  inFurniture,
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
} from '../story/storyLogic';
import { BOARDS, CAT_SPOTS, NOTICES, POKES, SEATS, TOKENS } from '../story/things';
import { NPCS, greetings } from '../story/people';
import { findCase } from '../arenaData';

describe('story floor plan', () => {
  it('keeps points inside the rooms and pulls others back', () => {
    expect(isWalkable(ARCIE_HOME)).toBe(true);
    expect(isWalkable(ARCIE_SECTOR)).toBe(true);
    expect(clampToWalkable({ x: 3, z: -8 }).x).toBeCloseTo(-1.5);
    expect(clampToWalkable({ x: 0, z: 1 })).toEqual({ x: 0, z: 1 });
  });

  const middle = (p: { x0: number; x1: number; z0: number; z1: number }) => ({ x: (p.x0 + p.x1) / 2, z: (p.z0 + p.z1) / 2 });
  /** Somewhere open near the middle of a space, whatever stands in the middle. */
  const spotIn = (id: (typeof ROOM_IDS)[number]) => {
    const c = middle(ROOMS[id].rect);
    const tries = [0, 1.5, -1.5, 3, -3, 4.5, -4.5].flatMap((dx) => [0, 1.5, -1.5, 3, -3].map((dz) => ({ x: c.x + dx, z: c.z + dz })));
    return tries.find((p) => isWalkable(p) && !inFurniture(p) && roomOf(p) === id)!;
  };

  /** Walks a route a small step at a time, never leaving the floor. */
  function follow(from: { x: number; z: number }, to: { x: number; z: number }) {
    let pos = from;
    let path = pathBetween(from, to);
    expect(path.length).toBeGreaterThan(0);
    for (let i = 0; i < 3000 && path.length > 0; i += 1) {
      ({ pos, path } = stepAlong(pos, path, 0.1));
      // A path may shave a doorway corner by less than the 2 cm it is sampled at.
      const onFloor = clampToWalkable(pos);
      expect(Math.hypot(onFloor.x - pos.x, onFloor.z - pos.z)).toBeLessThan(0.02);
    }
    expect(pos).toEqual(to);
  }

  it('has twelve spaces and the corridor, none of them overlapping', () => {
    expect(ROOM_IDS).toHaveLength(13);
    for (const a of ROOM_IDS) {
      expect(roomOf(middle(ROOMS[a].rect))).toBe(a);
      for (const b of ROOM_IDS) {
        if (a >= b) continue;
        const [p, q] = [ROOMS[a].rect, ROOMS[b].rect];
        expect(p.x0 < q.x1 && q.x0 < p.x1 && p.z0 < q.z1 && q.z0 < p.z1).toBe(false);
      }
    }
  });

  it('walks from your desk to Arcie at the sector and back', () => {
    follow(DESK_WAY[1], ARCIE_SECTOR);
    follow(ARCIE_SECTOR, DESK_WAY[1]);
  });

  it('walks between every pair of ground spaces', () => {
    const ground = ROOM_IDS.filter((id) => ROOMS[id].level === 0);
    for (const a of ground) follow(spotIn(a), spotIn('office'));
    for (const b of ground) follow(spotIn('office'), spotIn(b));
  });

  it('reaches the upper spaces only by riding', () => {
    for (const id of ['review', 'observatory'] as const) {
      expect(pathBetween(spotIn('office'), spotIn(id))).toEqual([]);
      expect(RIDES.some((r) => r.ends.some((e) => e.room === id))).toBe(true);
      expect(floorY(spotIn(id))).toBeGreaterThan(0);
    }
  });

  it('puts every ride stop on open floor in its own space', () => {
    for (const ride of RIDES) {
      for (const end of ride.ends) {
        expect(isWalkable(end.at)).toBe(true);
        expect(inFurniture(end.at)).toBe(false);
        expect(roomOf(end.at)).toBe(end.room);
      }
    }
  });

  it('keeps furniture inside its space and doorways clear', () => {
    for (const [id, set] of Object.entries(SOLIDS)) {
      for (const r of Object.values(set!)) expect(roomOf(middle(r))).toBe(id);
    }
    for (const d of DOORS) expect(inFurniture(middle(d.rect))).toBe(false);
  });

  it('walks straight with nothing in the way, and round a desk', () => {
    expect(pathBetween({ x: -6, z: 4 }, { x: -6, z: 8 })).toEqual([{ x: -6, z: 8 }]);
    expect(clearLine({ x: 0, z: 0 }, { x: 0, z: 4 })).toBe(false);
    follow({ x: 0, z: 0 }, { x: 0, z: 4 });
  });

  it('seats you, hides tokens and pets the cat only where there is floor near', () => {
    for (const seat of SEATS) {
      expect(isWalkable(seat.at)).toBe(true);
      expect(roomOf(seat.at)).toBe(seat.room);
    }
    expect(new Set(TOKENS.map((t) => t.room)).size).toBe(12);
    for (const t of TOKENS) {
      const at = { x: t.at[0], z: t.at[2] };
      expect(isWalkable(at)).toBe(true);
      expect(inFurniture(at)).toBe(false);
    }
    for (const thing of [...NOTICES, ...POKES, ...BOARDS, ...CAT_SPOTS, ...TOKENS]) {
      const { x0, x1, z0, z1 } = ROOMS[thing.room].rect;
      expect(thing.at[0] >= x0 && thing.at[0] <= x1 && thing.at[2] >= z0 && thing.at[2] <= z1).toBe(true);
    }
  });

  it('lets the player stand at every object', () => {
    for (const spot of HOTSPOTS) expect(isWalkable(spot.stand)).toBe(true);
  });

  it('names the three areas', () => {
    expect([zoneOf(ARCIE_HOME), zoneOf({ x: 0, z: -9 }), zoneOf(ARCIE_SECTOR)]).toEqual([0, 1, 2]);
  });
});

describe('walking on your own', () => {
  const walk = (from: { x: number; z: number }, dx: number, dz: number, steps: number) => {
    let at = from;
    for (let i = 0; i < steps; i += 1) at = walkStep(at, dx, dz);
    return at;
  };

  it('stops at a wall and slides along it', () => {
    expect(walkStep({ x: 10.7, z: 10 }, 0.1, 0.1)).toEqual({ x: 10.7, z: 10.1 });
  });

  it('goes round the desk, not through it', () => {
    expect(walkStep({ x: 0, z: 2.7 }, 0, -0.1)).toEqual({ x: 0, z: 2.7 });
    expect(walkStep({ x: 0, z: 2 }, 0, 0.1)).toEqual({ x: 0, z: 2.1 });
  });

  it('reaches Incident Control but stays out of the sealed door', () => {
    expect(roomOf(walk({ x: -2.45, z: 0 }, 0, -0.1, 300))).toBe('wing');
    expect(walk({ x: 2.45, z: 0 }, 0, -0.1, 100).z).toBeCloseTo(-2.7);
  });

  it('walks through the galleries', () => {
    expect(roomOf(walk({ x: 0, z: 6 }, -0.1, 0, 200))).toBe('archives');
    expect(roomOf(walk({ x: 0, z: 6 }, 0.1, 0, 200))).toBe('theater');
    expect(roomOf(walk({ x: 1.2, z: 12.6 }, 0, 0.1, 140))).toBe('transit');
  });

  it('builds only the spaces next to you', () => {
    expect([...roomsSeenFrom('archives')].sort()).toEqual(['archives', 'intake', 'office']);
    expect(roomsSeenFrom('observatory').size).toBe(1);
    expect(roomsSeenFrom('wing').has('archives')).toBe(false);
    for (const id of ROOM_IDS) expect(roomsSeenFrom(id).size).toBeLessThanOrEqual(6);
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

  it('keeps every clerk and porter walking clear legs in their own room', () => {
    expect(NPCS.length).toBeGreaterThanOrEqual(6);
    for (const npc of NPCS) {
      npc.path.forEach((point, i) => {
        expect(roomOf(point)).toBe(npc.room);
        expect(clearLine(point, npc.path[(i + 1) % npc.path.length])).toBe(true);
      });
    }
    for (const p of [PLAYER_SPAWN, BRIEF_SPOT, CABINET_SPOT]) expect(isWalkable(p)).toBe(true);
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
