// The floor plan of the whole building: twelve spaces, the doorways between
// them, what stands on their floors and the rides that join the far ones.
// Plain data and maths, so it can be tested without a browser.

import type { Point, Vec3 } from './storyLogic';

export interface Rect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

export type RoomId =
  | 'office'
  | 'corridor'
  | 'wing'
  | 'archives'
  | 'theater'
  | 'transit'
  | 'intake'
  | 'repair'
  | 'canteen'
  | 'quarantine'
  | 'sorting'
  | 'review'
  | 'observatory';

export interface Room {
  name: string;
  rect: Rect;
  /** Height of its floor. Upper spaces are reached only by riding. */
  level: number;
  height: number;
  /** What Arcie says the first time you walk in. */
  arrival?: string;
}

export const ROOMS: Record<RoomId, Room> = {
  office: { name: 'Central Atrium', level: 0, height: 9, rect: { x0: -11, x1: 11, z0: -3, z1: 15 }, arrival: 'Home turf, {handle}. Six ways out, and your desk always one of them.' },
  corridor: { name: 'Corridor', level: 0, height: 3.2, rect: { x0: -3.7, x1: -1.2, z0: -15, z1: -3 } },
  wing: { name: 'Incident Control', level: 0, height: 4.5, rect: { x0: -9, x1: 9, z0: -25, z1: -15 }, arrival: 'Incident Control, {handle}. That glowing thing is the Uptime Core. We like it glowing.' },
  archives: { name: 'Case Archives', level: 0, height: 7, rect: { x0: -31, x1: -13, z0: -1, z1: 13 }, arrival: 'The Archives. Every case you close ends up in a drawer here, {handle}.' },
  theater: { name: 'Briefing Theater', level: 0, height: 6, rect: { x0: 13, x1: 29, z0: -1, z1: 13 }, arrival: 'Briefing Theater. Grab a seat, {handle}, the map does the talking.' },
  transit: { name: 'Transit Hall', level: 0, height: 8, rect: { x0: -14, x1: 14, z0: 19, z1: 35 }, arrival: 'Transit Hall, {handle}. Stamp your pass before you try the train.' },
  intake: { name: 'Intake Hall', level: 0, height: 5.5, rect: { x0: -34, x1: -18, z0: 19, z1: 35 }, arrival: 'Intake. New trouble arrives on those belts, {handle}.' },
  repair: { name: 'Repair Shop', level: 0, height: 5.5, rect: { x0: 18, x1: 34, z0: 19, z1: 35 }, arrival: 'Repair Shop. If it rattles, {handle}, it was like that when I got here.' },
  canteen: { name: 'Staff Canteen', level: 0, height: 4.5, rect: { x0: -10, x1: 10, z0: 38, z1: 50 }, arrival: 'Canteen, {handle}. Sit a while. The incidents can queue.' },
  sorting: { name: 'Sorting Hub', level: 0, height: 7, rect: { x0: -34, x1: -18, z0: 38, z1: 52 }, arrival: 'Sorting Hub, {handle}. Every tube in the building starts or ends here.' },
  quarantine: { name: 'Quarantine Wing', level: 0, height: 7, rect: { x0: 18, x1: 34, z0: 38, z1: 52 }, arrival: 'Quarantine. Everything in here is held until the Board says otherwise, {handle}. Don’t tap the glass.' },
  review: { name: 'Review Board', level: 6, height: 6, rect: { x0: 14, x1: 30, z0: -26, z1: -12 }, arrival: 'The Review Board, {handle}. Solved cases get signed off up here.' },
  observatory: { name: 'Observatory', level: 12, height: 7, rect: { x0: -30, x1: -14, z0: -26, z1: -12 }, arrival: 'The Observatory. Your network, all at once. Take your time, {handle}.' },
};

export const ROOM_IDS = Object.keys(ROOMS) as RoomId[];

export interface Door {
  a: RoomId;
  b: RoomId;
  /** Which way you travel through it. */
  along: 'x' | 'z';
  /** The floor between the two walls; no length where they share one. */
  rect: Rect;
}

const door = (a: RoomId, b: RoomId, along: 'x' | 'z', x0: number, x1: number, z0: number, z1: number): Door => ({ a, b, along, rect: { x0, x1, z0, z1 } });

export const DOORS: Door[] = [
  door('office', 'corridor', 'z', -3.45, -1.45, -3, -3),
  door('corridor', 'wing', 'z', -3.45, -1.45, -15, -15),
  door('archives', 'office', 'x', -13, -11, 4.8, 7.2),
  door('office', 'theater', 'x', 11, 13, 4.8, 7.2),
  door('office', 'transit', 'z', -1.6, 1.6, 15, 19),
  door('archives', 'intake', 'z', -24.2, -21.8, 13, 19),
  door('theater', 'repair', 'z', 19.8, 22.2, 13, 19),
  door('intake', 'transit', 'x', -18, -14, 25.8, 28.2),
  door('transit', 'repair', 'x', 14, 18, 25.8, 28.2),
  door('transit', 'canteen', 'z', -1.4, 1.4, 35, 38),
  door('intake', 'sorting', 'z', -27.2, -24.8, 35, 38),
  door('repair', 'quarantine', 'z', 24.8, 27.2, 35, 38),
  door('sorting', 'canteen', 'x', -18, -10, 42.8, 45.2),
  door('canteen', 'quarantine', 'x', 10, 18, 42.8, 45.2),
];

/** What stands on the floor. The scenery is drawn to these, and walking goes round them. */
export const SOLIDS: Partial<Record<RoomId, Record<string, Rect>>> = {
  office: {
    desk: { x0: -1.55, x1: 1.55, z0: 1.3, z1: 2.7 },
    plans: { x0: -3.4, x1: -2.3, z0: 0.6, z1: 1.45 },
    learnings: { x0: 2.3, x1: 3.4, z0: 0.6, z1: 1.45 },
    pillarWest: { x0: -3.9, x1: -3.2, z0: -1.9, z1: 0.4 },
    pillarEast: { x0: 3.2, x1: 3.9, z0: -1.9, z1: 0.4 },
    tower: { x0: -2.2, x1: 2.2, z0: 8.6, z1: 12.2 },
    stairs: { x0: -10.7, x1: -8.4, z0: 9, z1: 14 },
    standWest: { x0: -4.8, x1: -4, z0: 6.8, z1: 7.4 },
    standEast: { x0: 4, x1: 4.8, z0: 6.8, z1: 7.4 },
  },
  wing: {
    table: { x0: -1.9, x1: 2.5, z0: -22.85, z1: -21.15 },
    core: { x0: -7.8, x1: -5.8, z0: -22, z1: -20 },
    consoles: { x0: 6.6, x1: 8.6, z0: -23.4, z1: -17.6 },
    deskWest: { x0: -7.6, x1: -5.4, z0: -18.2, z1: -17.2 },
  },
  archives: {
    stackNorth: { x0: -30, x1: -24.6, z0: 2.2, z1: 3.4 },
    stackSouth: { x0: -30, x1: -24.6, z0: 8.6, z1: 9.8 },
    stair: { x0: -16.6, x1: -13.8, z0: 9.4, z1: 12.2 },
    table: { x0: -20.6, x1: -17.4, z0: 2.6, z1: 4 },
    cart: { x0: -20.4, x1: -19.2, z0: 8.4, z1: 9.2 },
    catalogue: { x0: -23.4, x1: -21.2, z0: 6.4, z1: 7.2 },
    reading: { x0: -19, x1: -16.6, z0: 6.2, z1: 7.4 },
  },
  theater: {
    seatsFront: { x0: 18.4, x1: 19.6, z0: 1, z1: 4.6 },
    seatsFrontSouth: { x0: 18.4, x1: 19.6, z0: 7.4, z1: 11 },
    seatsBack: { x0: 15.6, x1: 16.8, z0: 1, z1: 4.6 },
    seatsBackSouth: { x0: 15.6, x1: 16.8, z0: 7.4, z1: 11 },
    mapTable: { x0: 23, x1: 24.6, z0: 5.1, z1: 6.9 },
    stage: { x0: 26, x1: 29, z0: 2.2, z1: 11.8 },
  },
  transit: {
    kiosk: { x0: -8.4, x1: -6, z0: 21.6, z1: 23.6 },
    train: { x0: 4.5, x1: 13.6, z0: 19.2, z1: 20.8 },
    benchWest: { x0: -8, x1: -5, z0: 30, z1: 31 },
    benchEast: { x0: 3, x1: 6, z0: 30, z1: 31 },
    turnstile: { x0: 9.4, x1: 10.2, z0: 22.6, z1: 23.4 },
  },
  intake: {
    beltWest: { x0: -32.4, x1: -31, z0: 21, z1: 32.6 },
    beltEast: { x0: -29, x1: -27.6, z0: 21, z1: 32.6 },
    desk: { x0: -22.6, x1: -20.4, z0: 30, z1: 31.4 },
    kiosk: { x0: -25.4, x1: -23, z0: 24, z1: 25.2 },
    booth: { x0: -19.8, x1: -18.3, z0: 31.8, z1: 34.7 },
  },
  repair: {
    boardNorth: { x0: 29, x1: 31.4, z0: 21.6, z1: 23 },
    boardSouth: { x0: 29, x1: 31.4, z0: 31, z1: 32.4 },
    bench: { x0: 23.4, x1: 27, z0: 30.6, z1: 32.2 },
    hoist: { x0: 25, x1: 27.4, z0: 22.4, z1: 24.8 },
    benchEast: { x0: 30.6, x1: 33, z0: 24.6, z1: 26.4 },
  },
  canteen: {
    boothWestNorth: { x0: -9.7, x1: -7.6, z0: 39.6, z1: 41.8 },
    boothWestSouth: { x0: -9.7, x1: -7.6, z0: 46.2, z1: 48.4 },
    boothEastNorth: { x0: 7.6, x1: 9.7, z0: 39.6, z1: 41.8 },
    boothEastSouth: { x0: 7.6, x1: 9.7, z0: 46.2, z1: 48.4 },
    counter: { x0: -3.6, x1: 3.6, z0: 47.6, z1: 48.8 },
    tableWest: { x0: -3.8, x1: -2.2, z0: 41, z1: 42.6 },
    tableEast: { x0: 2.2, x1: 3.8, z0: 41, z1: 42.6 },
  },
  sorting: {
    manifold: { x0: -28, x1: -24, z0: 43, z1: 47 },
    belt: { x0: -32.6, x1: -31.2, z0: 40, z1: 50 },
    dispatch: { x0: -23.6, x1: -21.6, z0: 50, z1: 51.4 },
  },
  quarantine: {
    cells: { x0: 30.6, x1: 33.7, z0: 39, z1: 51 },
    guard: { x0: 22.4, x1: 24.6, z0: 47.6, z1: 49 },
    console: { x0: 25, x1: 27, z0: 43, z1: 45 },
    stair: { x0: 19, x1: 21.8, z0: 39, z1: 41.8 },
  },
  review: {
    bench: { x0: 18, x1: 26, z0: -24.6, z1: -21.6 },
    lectern: { x0: 21.4, x1: 22.6, z0: -18, z1: -17.2 },
    galleryWest: { x0: 15, x1: 16.6, z0: -18, z1: -13.4 },
    galleryEast: { x0: 27.4, x1: 29, z0: -23, z1: -17 },
  },
  observatory: {
    armillary: { x0: -24.4, x1: -19.6, z0: -21.4, z1: -16.6 },
    pedestal: { x0: -22.8, x1: -21.2, z0: -16, z1: -15 },
    scopeWest: { x0: -28.6, x1: -27.2, z0: -24.4, z1: -23 },
    scopeEast: { x0: -16.8, x1: -15.4, z0: -24.4, z1: -23 },
    statueWestA: { x0: -29.7, x1: -28.7, z0: -21.3, z1: -20.3 },
    statueWestB: { x0: -29.7, x1: -28.7, z0: -24.5, z1: -23.5 },
    statueEastA: { x0: -15.3, x1: -14.3, z0: -24.1, z1: -23.1 },
    statueEastB: { x0: -15.3, x1: -14.3, z0: -15.3, z1: -14.3 },
    statueNorthA: { x0: -25.1, x1: -24.1, z0: -25.7, z1: -24.7 },
    statueNorthB: { x0: -19.9, x1: -18.9, z0: -25.7, z1: -24.7 },
  },
};

export const FURNITURE: Rect[] = Object.values(SOLIDS).flatMap((s) => Object.values(s));

const inside = (p: Point, r: Rect) => p.x >= r.x0 && p.x <= r.x1 && p.z >= r.z0 && p.z <= r.z1;
export const inFurniture = (p: Point) => FURNITURE.some((r) => p.x > r.x0 && p.x < r.x1 && p.z > r.z0 && p.z < r.z1);

const off = (p: Point, r: Rect) => Math.hypot(p.x - Math.min(r.x1, Math.max(r.x0, p.x)), p.z - Math.min(r.z1, Math.max(r.z0, p.z)));

/** Which space a place is in; in a doorway or outside the walls, the nearest. */
export function roomOf(p: Point): RoomId {
  let best: RoomId = 'office';
  let bestDistance = Infinity;
  for (const id of ROOM_IDS) {
    const { rect } = ROOMS[id];
    if (inside(p, rect)) return id;
    const d = off(p, rect);
    if (d < bestDistance) {
      best = id;
      bestDistance = d;
    }
  }
  return best;
}

export const floorY = (p: Point) => ROOMS[roomOf(p)].level;

/** The spaces to have built while you are in one: it and what its doorways join. */
export function roomsSeenFrom(room: RoomId): Set<RoomId> {
  const seen = new Set<RoomId>([room]);
  for (const d of DOORS) {
    if (d.a === room) seen.add(d.b);
    if (d.b === room) seen.add(d.a);
  }
  // The open doors line up down the corridor, so the far end shows too.
  if (room === 'office') seen.add('wing');
  if (room === 'wing') seen.add('office');
  return seen;
}

/** Where you and Arcie may stand: each space clear of its walls, and each doorway. */
export const WALKABLE: Rect[] = [
  ...ROOM_IDS.map((id) => {
    const r = ROOMS[id].rect;
    return { x0: r.x0 + 0.3, x1: r.x1 - 0.3, z0: r.z0 + 0.3, z1: r.z1 - 0.3 };
  }),
  ...DOORS.map(({ along, rect: r }) =>
    along === 'x'
      ? { x0: r.x0 - 0.45, x1: r.x1 + 0.45, z0: r.z0 + 0.3, z1: r.z1 - 0.3 }
      : { x0: r.x0 + 0.3, x1: r.x1 - 0.3, z0: r.z0 - 0.45, z1: r.z1 + 0.45 },
  ),
];

export function isWalkable(p: Point): boolean {
  return WALKABLE.some((r) => inside(p, r));
}

/** The nearest walkable point, so nothing ends up inside a wall. */
export function clampToWalkable(p: Point): Point {
  let best = p;
  let bestDistance = Infinity;
  for (const r of WALKABLE) {
    const q = { x: Math.min(r.x1, Math.max(r.x0, p.x)), z: Math.min(r.z1, Math.max(r.z0, p.z)) };
    const d = (q.x - p.x) ** 2 + (q.z - p.z) ** 2;
    if (d < bestDistance) {
      best = q;
      bestDistance = d;
    }
  }
  return best;
}

/**
 * One step on your own feet: walls and furniture stop you, and you slide along
 * them. Starting inside furniture (a camera shot can leave you there) lets you out.
 */
export function walkStep(from: Point, dx: number, dz: number): Point {
  const free = !inFurniture(from);
  const tries = [{ x: from.x + dx, z: from.z + dz }, { x: from.x + dx, z: from.z }, { x: from.x, z: from.z + dz }];
  for (const to of tries) {
    const at = clampToWalkable(to);
    if (!free || !inFurniture(at)) return at;
  }
  return from;
}

/* ------------------------------------------------------------------ upstairs */

// The Atrium's stair and the ring walk it leads to. They lie over the ground
// floor, so which one you stand on is remembered and not read from the spot.

export type Deck = 'stair' | 'walk';

/** The top of the first ring's boards. */
export const UPPER = 3.72;
const STAIR: Rect = { x0: -9.4, x1: -8.75, z0: 8.6, z1: 14.3 };
const RING: Rect[] = [
  { x0: -10.65, x1: -10.2, z0: -2.7, z1: 14.7 },
  { x0: -10.65, x1: 10.65, z0: 14.2, z1: 14.7 },
  { x0: 10.2, x1: 10.65, z0: -2.7, z1: 14.7 },
  { x0: -10.65, x1: 10.65, z0: -2.7, z1: -2.4 },
];
/** Where Arcie waits while you are up there. */
export const STAIR_FOOT: Point = { x: -7.6, z: 8.4 };

export function heightAt(p: Point, deck: Deck | null): number {
  if (deck === 'walk') return UPPER;
  if (deck === 'stair') return Math.min(1, Math.max(0, (p.z - 9) / 5)) * UPPER;
  return floorY(p);
}

/** Whether a spot is really on the deck remembered; a ride or a scene can leave it behind. */
export function onDeck(p: Point, deck: Deck): boolean {
  return deck === 'stair' ? inside(p, STAIR) : RING.some((r) => inside(p, r));
}

const clampTo = (p: Point, r: Rect): Point => ({ x: Math.min(r.x1, Math.max(r.x0, p.x)), z: Math.min(r.z1, Math.max(r.z0, p.z)) });

/** A step that may take you on to the stair, along it, round the ring, or back down. */
export function climbStep(from: Point, deck: Deck | null, dx: number, dz: number): { pos: Point; deck: Deck | null } {
  const to = { x: from.x + dx, z: from.z + dz };
  if (deck === null) {
    const pos = walkStep(from, dx, dz);
    // Walking north into the foot of the stair takes you on to it.
    const mounting = dz > 0 && pos.z > 8.7 && pos.z < 9.7 && to.x > STAIR.x0 - 0.5 && to.x < STAIR.x1 + 0.5;
    return mounting ? { pos: clampTo(to, STAIR), deck: 'stair' } : { pos, deck: null };
  }
  if (deck === 'stair') {
    if (to.z < STAIR.z0 && dz < 0) return { pos: walkStep(from, dx, dz), deck: null };
    if (to.z > RING[1].z0) return { pos: clampTo(to, RING[1]), deck: 'walk' };
    return { pos: clampTo(to, STAIR), deck };
  }
  // Back on to the head of the stair, heading south.
  if (dz < 0 && from.z >= RING[1].z0 && to.z < RING[1].z0 && to.x > STAIR.x0 && to.x < STAIR.x1) return { pos: clampTo(to, STAIR), deck: 'stair' };
  if (RING.some((r) => inside(to, r))) return { pos: to, deck };
  // Against a rail: slide along whichever strip holds you closest.
  let best = from;
  let near = Infinity;
  for (const r of RING) {
    if (!inside(from, r)) continue;
    const q = clampTo(to, r);
    const d = (q.x - to.x) ** 2 + (q.z - to.z) ** 2;
    if (d < near) {
      best = q;
      near = d;
    }
  }
  return { pos: best, deck };
}

/* ------------------------------------------------------------ path finding */

const CELL = 0.4;
const MIN_X = -35;
const MIN_Z = -27;
const WIDE = Math.ceil((35 - MIN_X) / CELL);
const DEEP = Math.ceil((53 - MIN_Z) / CELL);

const open = (p: Point) => isWalkable(p) && !inFurniture(p);
const cellPoint = (i: number): Point => ({ x: MIN_X + ((i % WIDE) + 0.5) * CELL, z: MIN_Z + (Math.floor(i / WIDE) + 0.5) * CELL });

let grid: Uint8Array | null = null;
function openCells() {
  if (grid) return grid;
  grid = new Uint8Array(WIDE * DEEP);
  for (let i = 0; i < grid.length; i += 1) grid[i] = open(cellPoint(i)) ? 1 : 0;
  return grid;
}

function nearestCell(p: Point): number {
  const cells = openCells();
  const cx = Math.floor((p.x - MIN_X) / CELL);
  const cz = Math.floor((p.z - MIN_Z) / CELL);
  for (let r = 0; r < 12; r += 1) {
    let best = -1;
    let bestDistance = Infinity;
    for (let z = cz - r; z <= cz + r; z += 1) {
      for (let x = cx - r; x <= cx + r; x += 1) {
        if (x < 0 || z < 0 || x >= WIDE || z >= DEEP || !cells[z * WIDE + x]) continue;
        const q = cellPoint(z * WIDE + x);
        const d = Math.hypot(q.x - p.x, q.z - p.z);
        if (d < bestDistance) {
          best = z * WIDE + x;
          bestDistance = d;
        }
      }
    }
    if (best >= 0) return best;
  }
  return -1;
}

/** Whether you could walk straight from one place to the other. */
export function clearLine(a: Point, b: Point): boolean {
  const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.02);
  for (let i = 0; i <= steps; i += 1) {
    const k = steps === 0 ? 0 : i / steps;
    if (!open({ x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k })) return false;
  }
  return true;
}

/** A* over the grid. Returns the cells from start to goal, or nothing. */
function search(start: number, goal: number): number[] {
  const cells = openCells();
  // Double precision, and each cell expanded once: with single precision a cost
  // rounds up, looks improvable for ever and fills the memory.
  const cost = new Float64Array(cells.length).fill(Infinity);
  const done = new Uint8Array(cells.length);
  const from = new Int32Array(cells.length).fill(-1);
  const heap: Array<[number, number]> = [];
  const push = (item: [number, number]) => {
    heap.push(item);
    for (let i = heap.length - 1; i > 0; ) {
      const up = (i - 1) >> 1;
      if (heap[up][0] <= heap[i][0]) break;
      [heap[up], heap[i]] = [heap[i], heap[up]];
      i = up;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length === 0) return top;
    heap[0] = last;
    for (let i = 0; ; ) {
      const left = i * 2 + 1;
      const right = left + 1;
      let least = i;
      if (left < heap.length && heap[left][0] < heap[least][0]) least = left;
      if (right < heap.length && heap[right][0] < heap[least][0]) least = right;
      if (least === i) return top;
      [heap[i], heap[least]] = [heap[least], heap[i]];
      i = least;
    }
  };
  const gx = goal % WIDE;
  const gz = Math.floor(goal / WIDE);
  cost[start] = 0;
  push([0, start]);
  while (heap.length > 0) {
    const [, at] = pop();
    if (done[at]) continue;
    done[at] = 1;
    if (at === goal) {
      const route = [at];
      while (from[route[0]] >= 0) route.unshift(from[route[0]]);
      return route;
    }
    const x = at % WIDE;
    const z = Math.floor(at / WIDE);
    for (let dz = -1; dz <= 1; dz += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const nx = x + dx;
        const nz = z + dz;
        if ((!dx && !dz) || nx < 0 || nz < 0 || nx >= WIDE || nz >= DEEP) continue;
        const to = nz * WIDE + nx;
        // No cutting the corner of a wall on the diagonal.
        if (!cells[to] || (dx && dz && (!cells[z * WIDE + nx] || !cells[nz * WIDE + x]))) continue;
        const next = cost[at] + (dx && dz ? Math.SQRT2 : 1);
        if (next >= cost[to]) continue;
        cost[to] = next;
        from[to] = at;
        push([next + Math.hypot(nx - gx, nz - gz), to]);
      }
    }
  }
  return [];
}

/**
 * The corners to walk from one place to another, round walls and furniture.
 * Either end may be on top of a desk or table: the first or last leg hops.
 */
export function pathBetween(from: Point, to: Point): Point[] {
  const target = clampToWalkable(to);
  if (clearLine(from, target)) return [target];
  const start = nearestCell(from);
  const goal = nearestCell(target);
  if (start < 0 || goal < 0) return [target];
  const route = search(start, goal).map(cellPoint);
  // Nowhere to walk: a space that only a ride reaches.
  if (route.length === 0) return [];
  const end = open(target) ? target : route[route.length - 1];
  route[route.length - 1] = end;
  const path: Point[] = [route[0]];
  for (let i = 0; i < route.length - 1; ) {
    let j = route.length - 1;
    while (j > i + 1 && !clearLine(route[i], route[j])) j -= 1;
    path.push(route[j]);
    i = j;
  }
  if (end !== target) path.push(target);
  return path;
}

/* ------------------------------------------------------------------- rides */

export type RideKind = 'lift' | 'train' | 'gondola' | 'capsule';

export interface Station {
  room: RoomId;
  /** Where you stand to board, and where you step off. */
  at: Point;
  /** The lever, or the vehicle's door. */
  control: Vec3;
}

export interface Ride {
  id: string;
  kind: RideKind;
  name: string;
  ends: [Station, Station];
  seconds: number;
  /** What Arcie says on the way. */
  line: string;
}

const station = (room: RoomId, x: number, z: number, cx: number, cz: number): Station => ({ room, at: { x, z }, control: [cx, ROOMS[room].level + 1.2, cz] });

export const RIDES: Ride[] = [
  { id: 'lift-review', kind: 'lift', name: 'Review Board lift', seconds: 5, ends: [station('theater', 27.4, 0.9, 27.4, -0.7), station('review', 28.4, -13.6, 28.4, -12.3)], line: 'Mind the doors, {handle}. This one hums in the key of paperwork.' },
  { id: 'lift-observatory', kind: 'lift', name: 'Observatory lift', seconds: 6, ends: [station('archives', -28.4, 0.9, -28.4, -0.7), station('observatory', -28.4, -13.6, -28.4, -12.3)], line: 'Long way up, {handle}. Good time to think about route tables.' },
  { id: 'gondola', kind: 'gondola', name: 'Air gondola', seconds: 9, ends: [station('review', 15.2, -20.4, 14.4, -20.4), station('observatory', -15.2, -20.4, -14.4, -20.4)], line: 'Look down, {handle}. Every one of those rooms is somebody’s uptime.' },
  { id: 'train', kind: 'train', name: 'Capsule train', seconds: 8, ends: [station('transit', 11.8, 22.2, 11.8, 20.9), station('sorting', -20.4, 50.4, -20.4, 51.5)], line: 'Capsule train, {handle}. No standing on the seats, I checked.' },
  { id: 'capsule', kind: 'capsule', name: 'Pneumatic capsule', seconds: 4.5, ends: [station('sorting', -20.4, 40.4, -19.2, 39.4), station('wing', 7.4, -16.4, 8.4, -15.6)], line: 'Hold on to your ears, {handle}!' },
];

/** The way a station faces: out towards where you stand. */
export const stationYaw = (s: Station) => Math.atan2(s.at.x - s.control[0], s.at.z - s.control[2]);

/** The lever or post beside a station, in the world. */
export function leverAt(s: Station): Vec3 {
  const a = stationYaw(s);
  return [s.control[0] + Math.cos(a) * 1.05 + Math.sin(a) * 0.45, s.control[1] - 0.1, s.control[2] - Math.sin(a) * 1.05 + Math.cos(a) * 0.45];
}

/** Seconds from pulling a lift's lever until its doors stand open. */
export const LIFT_WAIT = 1.6;

export const TURNSTILE: Vec3 = [9.8, 1.25, 23];
