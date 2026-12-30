// The story world's rules, kept free of React and three.js: the floor
// plan, the routes across it, where the follow camera sits, and case 01's words.
//
// The floor plan itself, twelve spaces of it, is in world.ts. Case 01 runs
// north from your desk: the atrium, the corridor, then Incident Control.

import type { FaceName } from '../arciePoses';

export interface Point {
  x: number;
  z: number;
}

export { DOORS, FURNITURE, LIFT_WAIT, RIDES, TURNSTILE, leverAt, stationYaw, ROOMS, ROOM_IDS, SOLIDS, WALKABLE, clampToWalkable, clearLine, floorY, inFurniture, isWalkable, pathBetween, roomOf, roomsSeenFrom, walkStep, STAIR_FOOT, UPPER, climbStep, heightAt, onDeck } from './world';
export type { Door, Rect, Ride, RideKind, RoomId, Station, Deck } from './world';

export type Zone = 0 | 1 | 2;

/** How deep into chapter 1 a place is: what Arcie says on the walk goes by it. */
export function zoneOf(p: Point): Zone {
  if (p.z > -3) return 0;
  return p.z >= -15 ? 1 : 2;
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
