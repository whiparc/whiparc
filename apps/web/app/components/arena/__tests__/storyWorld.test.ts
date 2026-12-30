// Everything you are meant to get to can be got to: ride stops, brass tokens,
// seats and every staff member's round are clear of the furniture and reachable
// on foot from your desk.
import { describe, expect, it } from 'vitest';
import { NPCS } from '../story/people';
import { PLAYER_SPAWN, RIDES, ROOM_IDS, UPPER, clampToWalkable, clearLine, climbStep, heightAt, inFurniture, isWalkable, pathBetween, roomOf, type Deck, type Point } from '../story/storyLogic';
import { ARCIE_SPOTS, SEATS, TOKENS } from '../story/things';

const near = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

/** Levels are joined by lifts and the gondola, so each floor is walked from its own stop. */
function reachable(to: Point) {
  const starts = [PLAYER_SPAWN, ...RIDES.flatMap((r) => r.ends.map((e) => e.at))];
  return starts.some((from) => {
    const way = pathBetween(from, to);
    return near(way.length ? way[way.length - 1] : from, to) < 0.05;
  });
}

describe('getting about the twelve spaces', () => {
  it('has a token in every space, each on open floor you can reach', () => {
    expect(new Set(TOKENS.map((t) => t.room))).toEqual(new Set(ROOM_IDS.filter((id) => TOKENS.some((t) => t.room === id))));
    expect(new Set(TOKENS.map((t) => t.room)).size).toBe(12);
    for (const t of TOKENS) {
      const at = { x: t.at[0], z: t.at[2] };
      expect(isWalkable(at), `${t.id} is inside furniture`).toBe(true);
      expect(reachable(at), `${t.id} cannot be walked to`).toBe(true);
    }
  });

  it('boards and leaves every ride on open floor', () => {
    for (const ride of RIDES) {
      for (const end of ride.ends) {
        expect(near(clampToWalkable(end.at), end.at), `${ride.id} stop in ${end.room}`).toBeLessThan(0.02);
        expect(reachable(end.at), `${ride.id} stop in ${end.room} cannot be walked to`).toBe(true);
      }
    }
  });

  it('can walk up to every seat', () => {
    for (const seat of SEATS) expect(reachable(clampToWalkable(seat.at)), seat.id).toBe(true);
  });

  it('keeps every staff round out of the furniture', () => {
    for (const npc of NPCS) {
      npc.path.forEach((point, i) => {
        const next = npc.path[(i + 1) % npc.path.length];
        expect(isWalkable(point), `${npc.name} stop ${i}`).toBe(true);
        expect(clearLine(point, next), `${npc.name} walks through something after stop ${i}`).toBe(true);
      });
    }
  });
  it('climbs the atrium stair, goes round the ring and comes back down', () => {
    let at = { x: -9, z: 8.4 };
    let deck: Deck | null = null;
    const go = (dx: number, dz: number, steps: number) => {
      for (let i = 0; i < steps; i += 1) ({ pos: at, deck } = climbStep(at, deck, dx, dz));
    };
    go(0, 0.1, 62);
    expect(deck).toBe('walk');
    expect(heightAt(at, deck)).toBe(UPPER);
    go(-0.1, 0, 40);
    go(0, -0.1, 200);
    expect(at.z).toBeLessThan(0);
    go(0, 0.1, 200);
    go(0.1, 0, 40);
    at = { x: -9, z: 14.4 };
    go(0, -0.1, 70);
    expect(deck).toBeNull();
    expect(heightAt(at, deck)).toBe(0);
  });

  it('gives Arcie somewhere reachable to stand in every space', () => {
    for (const spot of ARCIE_SPOTS) {
      expect(isWalkable(spot.floor) && !inFurniture(spot.floor), spot.room).toBe(true);
      expect(roomOf(spot.floor), spot.room).toBe(spot.room);
    }
  });
});
