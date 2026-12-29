// The greybox story world's rules, kept free of React and three.js: the floor
// plan, the routes across it, where the follow camera sits, and case 01's words.
//
// Floor plan, in metres, seen from above (-z is deeper into the building):
// your desk corner (z > -3), one corridor, then the chapter 1 wing (z < -15).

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

/** Where a camera or Arcie may stand. The two doorways overlap their rooms. */
export const WALKABLE: Rect[] = [
  { x0: -4.7, x1: 4.7, z0: -2.7, z1: 4.7 }, // desk corner
  { x0: -0.9, x1: 0.9, z0: -3.5, z1: -2.5 }, // office doorway
  { x0: -1.2, x1: 1.2, z0: -14.7, z1: -3.3 }, // corridor
  { x0: -0.9, x1: 0.9, z0: -15.5, z1: -14.5 }, // wing doorway
  { x0: -5.7, x1: 5.7, z0: -24.7, z1: -15.3 }, // chapter 1 wing
];

export function isWalkable(p: Point): boolean {
  return WALKABLE.some((r) => p.x >= r.x0 && p.x <= r.x1 && p.z >= r.z0 && p.z <= r.z1);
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

export function zoneOf(p: Point): Zone {
  if (p.z > -3) return 0;
  return p.z >= -15 ? 1 : 2;
}

/** Each doorway as the points to walk through, going deeper into the building. */
const DOORS: Point[][] = [
  [{ x: 0, z: -2.4 }, { x: 0, z: -3.7 }],
  [{ x: 0, z: -14.3 }, { x: 0, z: -15.7 }],
];

/** The corners to walk from one place to another, ending at the target. */
export function pathBetween(from: Point, to: Point): Point[] {
  const target = clampToWalkable(to);
  const a = zoneOf(from);
  const b = zoneOf(target);
  const path: Point[] = [];
  if (a < b) for (let z: number = a; z < b; z += 1) path.push(...DOORS[z]);
  if (a > b) for (let z: number = a - 1; z >= b; z -= 1) path.push(...[...DOORS[z]].reverse());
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

/**
 * Where the follow camera wants to be: a few metres behind Arcie, or beside and
 * slightly ahead of him while he talks. `heading` 0 looks along +z.
 */
export function followCamera(arcie: Point, heading: number, talking: boolean): { x: number; y: number; z: number } {
  const forward = { x: Math.sin(heading), z: Math.cos(heading) };
  const side = { x: forward.z, z: -forward.x };
  const place = (ahead: number, aside: number) =>
    clampToWalkable({
      x: arcie.x + forward.x * ahead + side.x * aside,
      z: arcie.z + forward.z * ahead + side.z * aside,
    });
  const room = (p: Point) => Math.hypot(p.x - arcie.x, p.z - arcie.z);
  const behind = place(-3.2, 0);
  // Beside him on whichever side has room; a wall can leave neither.
  const held = talking ? ([place(2.6, 1.7), place(2.6, -1.7)].find((p) => room(p) >= 2.4) ?? behind) : behind;
  return { x: held.x, y: talking ? 1.5 : 2.2, z: held.z };
}

/* ---------------------------------------------------------------- places */

export const ARCIE_HOME: Point = { x: 0.3, z: 1.1 };
/** Where Arcie stops for the briefing, right of the trouble. */
export const ARCIE_SECTOR: Point = { x: 2.1, z: -20.8 };

export type Vec3 = [number, number, number];

export interface Hotspot {
  id: 'files' | 'unit' | 'learnings' | 'monitors' | 'tube' | 'shelf' | 'door' | 'calendar' | 'ticker' | 'cabinet';
  label: string;
  /** Where the object is, for its label and for looking at it. */
  at: Vec3;
  /** Where the player stands to use it. */
  stand: Point;
  /** The 2D screen the object stands for, where it has one. */
  href?: string;
  note?: string;
}

export const HOTSPOTS: Hotspot[] = [
  { id: 'files', label: 'Case files', at: [-2.3, 1.1, 2.2], stand: { x: -2.3, z: 3.6 } },
  { id: 'unit', label: 'Handler unit', at: [-1.4, 1.15, 2.1], stand: { x: -1.4, z: 3.6 } },
  { id: 'learnings', label: 'Learnings cabinet', at: [4.55, 1.5, -1.6], stand: { x: 2.6, z: -1.4 } },
  { id: 'monitors', label: 'Sector monitors', at: [2.8, 2.5, -2.9], stand: { x: 2.4, z: -0.6 }, note: 'Each screen is one sector of the building.' },
  { id: 'tube', label: 'New cases', at: [-4.7, 1.5, -1.6], stand: { x: -3.2, z: -1 }, note: 'New case files drop out of this tube.' },
  { id: 'shelf', label: 'Solved cases', at: [4.7, 1.7, 0.4], stand: { x: 3.3, z: 0.4 } },
  { id: 'door', label: 'Chapter 1', at: [0, 2.6, -3], stand: { x: 0, z: -1.6 }, note: 'The corridor to the chapter 1 wing.' },
  { id: 'calendar', label: 'Streak', at: [4.9, 1.8, 2.6], stand: { x: 2.2, z: 2.6 }, href: '/arena/profile' },
  { id: 'ticker', label: 'Leaderboard', at: [-4.9, 2.5, 3], stand: { x: -2.2, z: 3 }, href: '/arena/leaderboard' },
  { id: 'cabinet', label: 'Plans', at: [-4.5, 1.2, 0.9], stand: { x: -3.2, z: 0.9 }, href: '/arena/plans' },
];

/** The two handler units: yours, and the one waiting in sector 01. */
export const DESK_UNIT: Vec3 = [-1.4, 1.14, 2.1];
export const SECTOR_UNIT: Vec3 = [1.2, 1.14, -21.9];

/** Where each clue glows. All three are in the briefing shot. */
export const CLUE_SPOTS: Record<Clue['id'], Vec3> = {
  screens: [-1.7, 2.95, -24.8],
  gauge: [-3.6, 1.95, -22.4],
  panel: [1.6, 2.4, -24.8],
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
    { zone: 0, face: 'talk', text: 'Sector 01 again. Walk with me.' },
    { zone: 1, face: 'wink', text: "Don't touch the stamps. Nobody knows what they do." },
    { zone: 2, face: 'wide', text: 'Smell that? Panic.' },
  ],
  briefing: [
    {
      face: 'focused',
      text: "Sector 01 says it's under attack. It says that a lot. Check what's actually broken before you believe it.",
    },
    { face: 'curious', text: 'Poke anything that glows, or open the case now.' },
  ],
  clues: [
    { id: 'screens', name: 'Dark screens', text: 'The sector monitors are dropping out one by one.' },
    { id: 'gauge', name: 'Link gauge', text: 'The link to the outside reads nothing.' },
    { id: 'panel', name: 'Patch panel', text: 'One cable run stops short of the way out.' },
  ],
  win: { face: 'happy', text: "Sector 01 is back. I'll pretend I wasn't worried." },
  lesson: 'A subnet only reaches the internet when its route table points at an internet gateway.',
  // Placeholder words until the case's own are written and checked.
  learnings: [
    { face: 'focused', text: 'So, the learnings. A VPC is your own walled-off network. Nothing gets in or out unless you build the way.' },
    { face: 'curious', text: 'An internet gateway is that door. On its own it does nothing, because no traffic is told to use it.' },
    { face: 'talk', text: 'The route table does the telling: anything bound outside goes to the gateway. A subnet on that table is public.' },
    { face: 'wink', text: 'That is why the fix works. You did not make the network louder. You gave it directions.' },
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
