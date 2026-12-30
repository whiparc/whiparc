// The small things to linger over: notices to read, machines to poke, seats,
// hidden brass tokens, the boards that show your own numbers and the cat's
// favourite spots. All of it is optional and none of it is in a case's way.
//
// Heights are above the floor of the space the thing is in.

import { ROOMS, type RoomId } from './world';
import type { Point, Vec3 } from './storyLogic';

export interface Thing {
  id: string;
  room: RoomId;
  at: Vec3;
  prompt: string;
  who: string;
  text: string;
  reach?: number;
  size?: number;
}

const note = (id: string, room: RoomId, at: Vec3, who: string, text: string): Thing => ({ id: `read:${id}`, room, at, prompt: `Read: ${who}`, who, text, size: 0.7, reach: 4 });
const poke = (id: string, room: RoomId, at: Vec3, prompt: string, who: string, text: string): Thing => ({ id: `poke:${id}`, room, at, prompt, who, text, size: 0.7, reach: 3.4 });

export const NOTICES: Thing[] = [
  note('atrium', 'office', [-10.9, 1.8, 10], 'Building notice', 'Six ways out of this atrium. All of them lead back, {handle}.'),
  note('incident', 'wing', [-8.9, 1.8, -17], 'Core rules', 'Do not lean on the Uptime Core. It leans back.'),
  note('archives', 'archives', [-24, 1.8, -0.9], 'Filing order', 'Cases by number. Regrets alphabetically.'),
  note('theater', 'theater', [13.1, 1.8, 2], 'Next showing', 'Why is it DNS? A retrospective in three parts.'),
  note('transit', 'transit', [-6, 1.8, 19.1], 'Passengers', 'Stamp your pass before boarding. The turnstile remembers.'),
  note('intake', 'intake', [-33.9, 1.8, 30], 'Intake', 'New files arrive by belt. Do not ride the belt. {handle}, this means you.'),
  note('repair', 'repair', [33.9, 1.8, 27], 'Workshop', 'Label the cable before you pull it, not after.'),
  note('canteen', 'canteen', [-9.9, 1.8, 44], 'Notice board', 'Lost: one semicolon. Found: forty. Ask at the counter.'),
  note('sorting', 'sorting', [-33.9, 1.8, 51], 'Manifold', 'Tube 7 goes to Tube 7. Nobody has fixed this.'),
  note('quarantine', 'quarantine', [18.1, 1.8, 47], 'Held items', 'An unattached disk, two idle addresses, one bot that would not stop retrying.'),
  note('review', 'review', [14.1, 7.8 - 6, -15], 'Docket', 'Solved cases are read aloud, then signed off. Bring your own pen.'),
  note('observatory', 'observatory', [-29.9, 1.8, -20], 'Plaque', 'Every node is something you are keeping alive.'),
];

export const POKES: Thing[] = [
  poke('automat', 'canteen', [-2, 1.4, 49.8], 'Try the automat', 'Automat', 'A little door clicks open. Inside, a slip: "Least privilege tastes better."'),
  poke('urn', 'canteen', [2.6, 1.35, 48], 'Fill a cup', 'Coffee urn', 'Gurgle, hiss. It is exactly as strong as last Tuesday.'),
  poke('core', 'wing', [-6.8, 1.6, -21], 'Tap the glass', 'Uptime Core', 'The core brightens a shade, then settles. Ninety-nine point something.'),
  poke('tube', 'intake', [-19, 1.5, 22], 'Open the tube hatch', 'Tube hatch', 'Whoomp. A canister: "To {handle}: check the health check."'),
  poke('lathe', 'repair', [25, 1.3, 31], 'Spin the flywheel', 'Flywheel', 'It spins for a long, satisfying while and fixes nothing.'),
  poke('bot', 'quarantine', [30.5, 1.5, 45], 'Wave at the bot', 'Rogue bot', 'Its eye blinks twice. "RETRY?" it asks. Best not.'),
  poke('scope', 'observatory', [-27.9, 1.5, -23.7], 'Look through the telescope', 'Telescope', 'A faint blinking light, far off. An instance somebody forgot to turn off.'),
  poke('gavel', 'review', [22, 2.2, -23.6], 'Touch the stamp of record', 'Stamp of record', 'Warm from use. Someone has been closing cases.'),
  poke('vault', 'intake', [-33.6, 1.6, 24], 'Spin the vault wheel', 'Vault', 'Click, click, click. Still locked. Good.'),
];

export interface Seat {
  id: string;
  room: RoomId;
  /** Where you sit, and which way you face. */
  at: Point;
  yaw: number;
}

export const SEATS: Seat[] = [
  { id: 'sit:booth-nw', room: 'canteen', at: { x: -7, z: 40.7 }, yaw: Math.PI / 2 },
  { id: 'sit:booth-sw', room: 'canteen', at: { x: -7, z: 47.3 }, yaw: Math.PI / 2 },
  { id: 'sit:booth-ne', room: 'canteen', at: { x: 7, z: 40.7 }, yaw: -Math.PI / 2 },
  { id: 'sit:booth-se', room: 'canteen', at: { x: 7, z: 47.3 }, yaw: -Math.PI / 2 },
  { id: 'sit:theater', room: 'theater', at: { x: 17.4, z: 3 }, yaw: -Math.PI / 2 },
  { id: 'sit:bench', room: 'transit', at: { x: -6.5, z: 29.5 }, yaw: 0 },
];

export interface ArcieSpot {
  room: RoomId;
  /** The floor he walks to first. */
  floor: Point;
  clip: 'sit' | 'lean' | 'point';
  /** Where he hops up to sit: the top of the desk or counter. */
  perch?: Vec3;
  /** Which way he faces when sitting or leaning; pointing works it out. */
  yaw?: number;
  /** What he points at. */
  at?: Point;
}

/** What Arcie gets up to in each space while you stand still. */
export const ARCIE_SPOTS: ArcieSpot[] = [
  { room: 'office', floor: { x: 2.6, z: 6 }, clip: 'point', at: { x: 0, z: 10.4 } },
  { room: 'wing', floor: { x: 0.3, z: -20.6 }, clip: 'lean', yaw: 0 },
  { room: 'archives', floor: { x: -17.8, z: 5.8 }, clip: 'sit', perch: [-17.8, 0.82, 6.28], yaw: Math.PI },
  { room: 'theater', floor: { x: 22, z: 3.6 }, clip: 'point', at: { x: 27.5, z: 6 } },
  { room: 'transit', floor: { x: -2, z: 26 }, clip: 'point', at: { x: 0, z: 33.5 } },
  { room: 'intake', floor: { x: -24.6, z: 23.5 }, clip: 'sit', perch: [-24.6, 0.96, 24.07], yaw: Math.PI },
  { room: 'repair', floor: { x: 24.2, z: 30.2 }, clip: 'lean', yaw: Math.PI },
  { room: 'canteen', floor: { x: 0.1, z: 47.1 }, clip: 'sit', perch: [0.1, 0.96, 47.66], yaw: Math.PI },
  { room: 'sorting', floor: { x: -22.2, z: 49.4 }, clip: 'sit', perch: [-22.2, 0.92, 50.07], yaw: Math.PI },
  { room: 'quarantine', floor: { x: 23.9, z: 49.4 }, clip: 'sit', perch: [23.9, 0.92, 48.96], yaw: 0 },
  { room: 'review', floor: { x: 23.1, z: -17.6 }, clip: 'lean', yaw: 0 },
  { room: 'observatory', floor: { x: -20.4, z: -13.8 }, clip: 'point', at: { x: -22, z: -19 } },
];

/** One brass token hidden in each space. */
export const TOKENS: Array<{ id: string; room: RoomId; at: Vec3 }> = (
  [
    ['office', 0, 13.6],
    ['wing', -8.3, -24.3],
    ['archives', -30.4, 6],
    ['theater', 14, 12.2],
    ['transit', -13.2, 34.2],
    ['intake', -30.2, 33.8],
    ['repair', 33.2, 33.8],
    ['canteen', 0, 49.4],
    ['sorting', -33.4, 39],
    ['quarantine', 33.2, 51.4],
    ['review', 22, -25.2],
    ['observatory', -22, -24.8],
  ] as Array<[RoomId, number, number]>
).map(([room, x, z]) => ({ id: `token:${room}`, room, at: [x, 0.25, z] }));

/** The boards that show your own numbers. `view` is the panel they open. */
export const BOARDS: Array<{ id: 'records' | 'streak' | 'scorers' | 'profile' | 'map' | 'map-wall'; room: RoomId; at: Vec3; prompt: string; reach: number; size: number }> = [
  { id: 'records', room: 'archives', at: [-19, 1.95, -0.9], prompt: 'Read the old learnings', reach: 5, size: 1.1 },
  { id: 'streak', room: 'transit', at: [-7.2, 1.75, 22.6], prompt: 'Check your streak', reach: 4.5, size: 0.9 },
  { id: 'scorers', room: 'transit', at: [-13.9, 2.4, 22], prompt: 'Look at the top scorers', reach: 6, size: 1.3 },
  { id: 'profile', room: 'intake', at: [-21.5, 2, 34.9], prompt: 'Open your personnel file', reach: 5, size: 1.1 },
  { id: 'map', room: 'theater', at: [23.8, 0.95, 6], prompt: 'Study the case map', reach: 3.4, size: 0.8 },
  { id: 'map-wall', room: 'theater', at: [28.9, 2.6, 6], prompt: 'Study the case map', reach: 9, size: 1.8 },
];

/** Where the cat likes to be. She moves on while your back is turned. */
export const CAT_SPOTS: Array<{ room: RoomId; at: Vec3 }> = [
  { room: 'archives', at: [-17.9, 0.86, 3.3] },
  { room: 'canteen', at: [-8.6, 0.86, 40.7] },
  { room: 'transit', at: [4.5, 0.5, 30.5] },
  { room: 'repair', at: [26.4, 0.9, 31.4] },
  { room: 'theater', at: [23.8, 0.9, 5.6] },
  { room: 'intake', at: [-21.6, 0.9, 30.7] },
];

/** A thing's height in the world. */
export const worldY = (room: RoomId, y: number) => ROOMS[room].level + y;
