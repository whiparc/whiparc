// The story world's rules, kept free of React and three.js: the floor
// plan, the routes across it, where the follow camera sits, and case 01's words.
//
// Floor plan, in metres, seen from above (-z is deeper into the building):
// your desk corner (z > -3), the corridor behind the Chapter 1 door on the
// left, then the chapter 1 wing (z < -15).

import type { FaceName } from '../arciePoses';

export interface Point {
  x: number;
  z: number;
}

export interface Rect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

export type RoomId = 'office' | 'corridor' | 'wing' | 'records' | 'streak' | 'scorers' | 'profile' | 'map';

export interface Room {
  name: string;
  /** Wall to wall. */
  rect: Rect;
  /** The room its doorway opens from, and a step each side of that doorway. */
  parent?: RoomId;
  door?: { out: Point; in: Point };
}

export const ROOMS: Record<RoomId, Room> = {
  office: { name: 'Case office', rect: { x0: -3.4, x1: 3.4, z0: -3, z1: 7.6 } },
  corridor: {
    name: 'Chapter 1 corridor',
    rect: { x0: -3.7, x1: -1.2, z0: -15, z1: -3 },
    parent: 'office',
    door: { out: { x: -2.45, z: -2.4 }, in: { x: -2.45, z: -3.7 } },
  },
  wing: {
    name: 'Sector 01',
    rect: { x0: -6, x1: 6, z0: -25, z1: -15 },
    parent: 'corridor',
    door: { out: { x: -2.45, z: -14.3 }, in: { x: -2.45, z: -15.7 } },
  },
  records: {
    name: 'Records',
    rect: { x0: -10.4, x1: -3.4, z0: 1.2, z1: 7.6 },
    parent: 'office',
    door: { out: { x: -2.8, z: 4.9 }, in: { x: -4, z: 4.9 } },
  },
  streak: {
    name: 'Streak hall',
    rect: { x0: 3.4, x1: 10.4, z0: 1.2, z1: 7.6 },
    parent: 'office',
    door: { out: { x: 2.8, z: 4.9 }, in: { x: 4, z: 4.9 } },
  },
  scorers: {
    name: 'Top scorers',
    rect: { x0: -4, x1: 4, z0: 7.6, z1: 14.6 },
    parent: 'office',
    door: { out: { x: 0, z: 7 }, in: { x: 0, z: 8.2 } },
  },
  profile: {
    name: 'Personnel',
    rect: { x0: -11, x1: -4, z0: 7.6, z1: 14.6 },
    parent: 'scorers',
    door: { out: { x: -3.4, z: 11.1 }, in: { x: -4.6, z: 11.1 } },
  },
  map: {
    name: 'Map room',
    rect: { x0: 4, x1: 11, z0: 7.6, z1: 14.6 },
    parent: 'scorers',
    door: { out: { x: 3.4, z: 11.1 }, in: { x: 4.6, z: 11.1 } },
  },
};

const ROOM_IDS = Object.keys(ROOMS) as RoomId[];

const inside = (p: Point, r: Rect) => p.x >= r.x0 && p.x <= r.x1 && p.z >= r.z0 && p.z <= r.z1;

export function roomOf(p: Point): RoomId {
  return ROOM_IDS.find((id) => inside(p, ROOMS[id].rect)) ?? 'office';
}

/** The rooms that can be seen from one: itself and whatever its doorways join. */
export function roomsSeenFrom(room: RoomId): Set<RoomId> {
  const seen = new Set<RoomId>([room]);
  for (const id of ROOM_IDS) {
    if (ROOMS[id].parent === room) seen.add(id);
  }
  const { parent } = ROOMS[room];
  if (parent) seen.add(parent);
  // The open doors line up down the corridor, so the far end shows too.
  if (room === 'office') seen.add('wing');
  return seen;
}

/** Where you and Arcie may stand: each room clear of its walls, and each doorway. */
export const WALKABLE: Rect[] = ROOM_IDS.flatMap((id) => {
  const { rect, door } = ROOMS[id];
  const floor = { x0: rect.x0 + 0.3, x1: rect.x1 - 0.3, z0: rect.z0 + 0.3, z1: rect.z1 - 0.3 };
  if (!door) return [floor];
  const across = Math.abs(door.out.x - door.in.x) > Math.abs(door.out.z - door.in.z);
  const x = (door.out.x + door.in.x) / 2;
  const z = (door.out.z + door.in.z) / 2;
  const gap = across
    ? { x0: x - 0.7, x1: x + 0.7, z0: z - 0.4, z1: z + 0.4 }
    : { x0: x - 0.4, x1: x + 0.4, z0: z - 0.7, z1: z + 0.7 };
  return [floor, gap];
});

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

export type Zone = 0 | 1 | 2;

/** How deep into chapter 1 a place is: what Arcie says on the walk goes by it. */
export function zoneOf(p: Point): Zone {
  if (p.z > -3) return 0;
  return p.z >= -15 ? 1 : 2;
}

/** A room and every room between it and the office. */
function wayOut(room: RoomId): RoomId[] {
  const { parent } = ROOMS[room];
  return parent ? [room, ...wayOut(parent)] : [room];
}

/** The corners to walk from one place to another, through the doorways. */
export function pathBetween(from: Point, to: Point): Point[] {
  const target = clampToWalkable(to);
  const up = wayOut(roomOf(from));
  const down = wayOut(roomOf(target));
  while (up.length && down.length && up[up.length - 1] === down[down.length - 1]) {
    up.pop();
    down.pop();
  }
  const path: Point[] = [];
  for (const id of up) path.push(ROOMS[id].door!.in, ROOMS[id].door!.out);
  for (const id of down.reverse()) path.push(ROOMS[id].door!.out, ROOMS[id].door!.in);
  path.push(target);
  return path;
}

/** Moves along a path, consuming the corners it passes. */
export function stepAlong(pos: Point, path: Point[], distance: number): { pos: Point; path: Point[]; heading: number | null } {
  let here = pos;
  let left = distance;
  let heading: number | null = null;
  const rest = [...path];
  while (rest.length > 0 && left > 0) {
    const next = rest[0];
    const dx = next.x - here.x;
    const dz = next.z - here.z;
    const d = Math.hypot(dx, dz);
    if (d > 0) heading = Math.atan2(dx, dz);
    if (d <= left) {
      here = next;
      left -= d;
      rest.shift();
    } else {
      here = { x: here.x + (dx / d) * left, z: here.z + (dz / d) * left };
      left = 0;
    }
  }
  return { pos: here, path: rest, heading };
}

/** Desks, tables and cabinets, with a little room round them. */
export const FURNITURE: Rect[] = [
  { x0: -1.55, x1: 1.55, z0: 1.3, z1: 2.7 }, // your desk
  { x0: -1.9, x1: 2.5, z0: -22.85, z1: -21.15 }, // sector table
  { x0: -3.4, x1: -2.3, z0: 0.6, z1: 1.45 }, // plans cabinet
  { x0: 2.3, x1: 3.4, z0: 0.6, z1: 1.45 }, // learnings cabinet
  { x0: -8.4, x1: -5.6, z0: 2.9, z1: 4.1 }, // records table
  { x0: -10.4, x1: -9.5, z0: 3, z1: 5.8 }, // records cabinets
  { x0: -1.2, x1: 1.2, z0: 13.4, z1: 14.6 }, // scorers' podium
  { x0: -8.9, x1: -6.9, z0: 10.5, z1: 11.7 }, // personnel desk
  { x0: 6.1, x1: 8.9, z0: 10.2, z1: 12 }, // map table
];

const inFurniture = (p: Point) => FURNITURE.some((r) => p.x > r.x0 && p.x < r.x1 && p.z > r.z0 && p.z < r.z1);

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

export interface Target {
  id: string;
  at: Vec3;
  /** How near you must be, in metres. */
  reach?: number;
  /** Half its width, so a big board is as easy to hit as it looks. */
  size?: number;
}

/** What the dot in the middle of the screen is on: the nearest to dead centre. */
export function aimAt(eye: Vec3, yaw: number, pitch: number, targets: Target[]): string | null {
  const look = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
  let best: string | null = null;
  let bestOff = Infinity;
  for (const t of targets) {
    const to = [t.at[0] - eye[0], t.at[1] - eye[1], t.at[2] - eye[2]];
    const far = Math.hypot(...to);
    if (far === 0 || far > (t.reach ?? 3.5)) continue;
    const off = Math.acos(Math.min(1, (to[0] * look[0] + to[1] * look[1] + to[2] * look[2]) / far));
    // Near things are easy to hit; far ones need a steadier aim.
    if (off < Math.max(0.1, Math.atan((t.size ?? 0.45) / far)) && off < bestOff) {
      best = t.id;
      bestOff = off;
    }
  }
  return best;
}

/* ---------------------------------------------------------------- places */

/** Where you start a day: behind your chair, facing the desk. */
export const PLAYER_SPAWN: Point = { x: 0, z: 4.3 };
/** Where you stand for a briefing, the trouble ahead of you. */
export const BRIEF_SPOT: Point = { x: 0.15, z: -19.3 };
/** Where you stand to watch a case being filed, and where Arcie waits by the drawer. */
export const CABINET_SPOT: Point = { x: 1.9, z: 2.5 };
export const ARCIE_CABINET: Point = { x: 1.95, z: 0.85 };
/** The learnings cabinet against the right wall, and how far it is turned to face you. */
export const LEARNINGS_CABINET: { at: Vec3; turn: number } = { at: [2.75, 0, 1.0], turn: -0.55 };
/** The way off the desk and past it, clear of the plans cabinet. */
export const DESK_WAY: Point[] = [{ x: -1.95, z: 3 }, { x: -1.95, z: 0.3 }];

/** On your desk, right of the handler unit. */
export const ARCIE_HOME: Point = { x: 0.68, z: 1.98 };
/** On the sector room's table, right of the trouble. */
export const ARCIE_SECTOR: Point = { x: 1.15, z: -21.75 };

export const DESK_TOP = 0.86;
export const TABLE_TOP = 0.8;

/** Your desk and the sector table: Arcie stands on them rather than in them. */
export function surfaceAt(p: Point): number {
  if (Math.abs(p.x) <= 1.45 && Math.abs(p.z - 2) <= 0.58) return DESK_TOP;
  if (Math.abs(p.x - 0.3) <= 2.1 && Math.abs(p.z + 22) <= 0.75) return TABLE_TOP;
  return 0;
}

export type Vec3 = [number, number, number];

export interface Hotspot {
  id: 'files' | 'unit' | 'learnings' | 'monitors' | 'tube' | 'shelf' | 'door' | 'calendar' | 'ticker' | 'cabinet';
  label: string;
  /** The number and wording on its label, as on board 1. */
  num: number;
  tag: string;
  /** Where the object is, for its label and for looking at it. */
  at: Vec3;
  /** Where the player stands to use it. */
  stand: Point;
  /** The 2D screen the object stands for, where it has one. */
  href?: string;
  note?: string;
}

export const HOTSPOTS: Hotspot[] = [
  { id: 'files', num: 1, tag: 'Case files', label: 'Case files', at: [-0.6, 1.24, 2.05], stand: { x: -0.55, z: 3.5 } },
  { id: 'unit', num: 2, tag: 'Open case', label: 'Handler unit', at: [0, 0.88, 2.45], stand: { x: 0, z: 3.5 } },
  { id: 'monitors', num: 3, tag: 'Sector monitors', label: 'Sector monitors', at: [0.55, 2.7, -2.85], stand: { x: 0, z: -0.6 }, note: 'Each screen is one sector of the building.' },
  { id: 'tube', num: 4, tag: 'New cases', label: 'New cases', at: [-3.0, 2.15, -0.05], stand: { x: -1.6, z: 0.2 }, note: 'New case files drop out of this tube.' },
  { id: 'shelf', num: 5, tag: 'Solved cases', label: 'Solved cases', at: [2.6, 2.55, -0.2], stand: { x: 1.6, z: -0.5 } },
  { id: 'door', num: 6, tag: 'Chapter 1', label: 'Chapter 1', at: [-2.45, 1.6, -2.8], stand: { x: -2.45, z: -1.3 }, note: 'The corridor to the chapter 1 wing.' },
  { id: 'calendar', num: 7, tag: 'Streak', label: 'Streak', at: [2.55, 3.05, -1.6], stand: { x: 1.6, z: -1.3 }, href: '/arena/profile' },
  { id: 'ticker', num: 8, tag: 'Leaderboard', label: 'Leaderboard', at: [2.3, 3.62, -2.8], stand: { x: 1, z: -0.4 }, href: '/arena/leaderboard' },
  { id: 'cabinet', num: 9, tag: 'Plans', label: 'Plans', at: [-2.5, 0.75, 1.3], stand: { x: -1.6, z: 2.4 }, href: '/arena/plans' },
  { id: 'learnings', num: 10, tag: 'Learnings', label: 'Learnings cabinet', at: [2.5, 0.75, 1.3], stand: { x: 1.6, z: 2.4 } },
];

/** The two handler units: yours, and the one waiting in sector 01. */
export const DESK_UNIT: Vec3 = [0, 1.08, 1.95];
export const SECTOR_UNIT: Vec3 = [-0.1, 1.02, -21.75];

/** Where each clue glows. All three are in the briefing shot. */
export const CLUE_SPOTS: Record<Clue['id'], Vec3> = {
  screens: [-2.6, 1.55, -24.75],
  gauge: [2.0, 3.15, -24.75],
  panel: [3.25, 1.45, -24.6],
};

export interface Line {
  text: string;
  face: FaceName;
}

export interface WalkLine extends Line {
  /** Said once Arcie is at least this deep into the building. */
  zone: Zone;
}

export interface Clue {
  id: 'screens' | 'gauge' | 'panel';
  name: string;
  text: string;
}

export interface CaseStory {
  slug: string;
  num: number;
  title: string;
  walk: WalkLine[];
  briefing: Line[];
  clues: Clue[];
  win: Line;
  lesson: string;
  /** The learnings of the case: what Arcie says after it, and the points kept. */
  learnings: Line[];
  concepts: string[];
}

// Sample words from the approved boards. The case's own story block replaces
// them once it is written.
export const CASE_01: CaseStory = {
  slug: 'the-vpc-that-cried-wolf',
  num: 1,
  title: 'The VPC That Cried Wolf',
  walk: [
    { zone: 0, face: 'talk', text: 'Sector 01 again, {handle}. Walk with me.' },
    { zone: 1, face: 'wink', text: "Don't touch the stamps, {handle}. Nobody knows what they do." },
    { zone: 2, face: 'wide', text: 'Smell that, {handle}? Panic.' },
  ],
  briefing: [
    {
      face: 'focused',
      text: "{handle}, sector 01 says it's under attack. It says that a lot. Check what's actually broken before you believe it.",
    },
    { face: 'curious', text: 'Poke anything that glows, {handle}, or open the case now.' },
  ],
  clues: [
    { id: 'screens', name: 'Dark screens', text: 'The sector monitors are dropping out one by one.' },
    { id: 'gauge', name: 'Link gauge', text: 'The link to the outside reads nothing.' },
    { id: 'panel', name: 'Patch panel', text: 'One cable run stops short of the way out.' },
  ],
  win: { face: 'happy', text: "Sector 01 is back, {handle}. I'll pretend I wasn't worried." },
  lesson: 'A subnet only reaches the internet when its route table points at an internet gateway.',
  // Placeholder words until the case's own are written and checked.
  learnings: [
    { face: 'focused', text: 'So, {handle}, the learnings. A VPC is your own walled-off network. Nothing gets in or out unless you build the way.' },
    { face: 'curious', text: '{handle}, an internet gateway is that door. On its own it does nothing, because no traffic is told to use it.' },
    { face: 'talk', text: 'The route table does the telling, {handle}: anything bound outside goes to the gateway. A subnet on that table is public.' },
    { face: 'wink', text: 'That is why the fix works, {handle}. You did not make the network louder. You gave it directions.' },
  ],
  concepts: [
    'A VPC is an isolated network.',
    'An internet gateway connects a VPC to the internet.',
    'A route table decides where a subnet sends its traffic.',
  ],
};

/** A line being said: which one, and how much of it is on screen. */
export interface Speech {
  lines: Line[];
  index: number;
  chars: number;
}

/** A click or Space: finish the line, or move to the next. Null when all is said. */
export function pressLine(speech: Speech): Speech | null {
  const { length } = speech.lines[speech.index].text;
  if (speech.chars < length) return { ...speech, chars: length };
  if (speech.index + 1 < speech.lines.length) return { ...speech, index: speech.index + 1, chars: 0 };
  return null;
}

/** How long a line stays up, in seconds. */
export function lineSeconds(text: string): number {
  return Math.min(7, Math.max(2.2, 1.4 + text.length * 0.045));
}

/** Puts the player's handle into a line. */
export function personalise<T extends { text: string }>(line: T, handle: string): T {
  return { ...line, text: line.text.replaceAll('{handle}', handle) };
}
