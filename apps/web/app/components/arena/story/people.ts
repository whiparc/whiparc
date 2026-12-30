// The office's own clerks and porters: who they are, the floor they walk and
// what they say. All original; the player's handle goes where {handle} is.

import type { Point, RoomId } from './storyLogic';

export interface Npc {
  name: string;
  kind: 'clerk' | 'porter';
  /** Left out on a phone. */
  extra?: boolean;
  room: RoomId;
  /** Where they walk, round and round. */
  path: Point[];
  /** Which of the built bodies they wear, and what their arms are doing. */
  look: string;
  carry: 'free' | 'hold' | 'case' | 'push';
}

export const NPCS: Npc[] = [
  { name: 'Mabel', kind: 'clerk', room: 'office', look: 'typist', carry: 'hold', path: [{ x: -7, z: 13 }, { x: 7, z: 13 }] },
  { name: 'Porter Hollis', kind: 'porter', room: 'corridor', look: 'porter', carry: 'hold', path: [{ x: -3.1, z: -5 }, { x: -3.1, z: -12.5 }] },
  { name: 'Porter Ines', kind: 'porter', room: 'wing', look: 'porter', carry: 'hold', path: [{ x: -4.5, z: -17 }, { x: -4.5, z: -23 }, { x: 4.5, z: -23 }, { x: 4.5, z: -17 }] },
  { name: 'Odette', kind: 'clerk', room: 'archives', look: 'archivist', carry: 'push', path: [{ x: -15, z: 1 }, { x: -23, z: 1 }, { x: -23, z: 5 }, { x: -15, z: 5 }] },
  { name: 'Priya', kind: 'clerk', room: 'transit', look: 'traveller_f', carry: 'case', path: [{ x: -10, z: 25 }, { x: 4, z: 25 }, { x: 4, z: 28.5 }, { x: -10, z: 28.5 }] },
  { name: 'Bartholomew', kind: 'clerk', room: 'theater', look: 'clerk_m', carry: 'hold', path: [{ x: 21, z: 2 }, { x: 25.2, z: 2 }, { x: 25.2, z: 10 }, { x: 21, z: 10 }] },
  { name: 'Wen', kind: 'clerk', room: 'intake', look: 'typist', carry: 'hold', path: [{ x: -26, z: 21 }, { x: -20, z: 21 }, { x: -20, z: 28 }, { x: -26, z: 28 }] },
  { name: 'Porter Sade', kind: 'porter', room: 'sorting', look: 'porter', carry: 'hold', path: [{ x: -30, z: 41.5 }, { x: -20, z: 41.5 }, { x: -20, z: 49 }, { x: -30, z: 49 }] },
  { name: 'Nils', kind: 'porter', room: 'repair', look: 'tinker', carry: 'free', path: [{ x: 20, z: 24 }, { x: 22.5, z: 28 }, { x: 31, z: 28 }, { x: 22.5, z: 28 }] },
  { name: 'Dot', kind: 'clerk', room: 'canteen', look: 'server', carry: 'hold', path: [{ x: -5, z: 43 }, { x: 5, z: 43 }, { x: 5, z: 46 }, { x: -5, z: 46 }] },
  { name: 'Warden Ambrose', kind: 'clerk', room: 'quarantine', look: 'elder', carry: 'hold', path: [{ x: 28.5, z: 40 }, { x: 28.5, z: 49 }] },
  { name: 'Clerk Juno', kind: 'clerk', room: 'review', look: 'clerk_f', carry: 'hold', path: [{ x: 18, z: -20.5 }, { x: 26, z: -20.5 }, { x: 26, z: -15 }, { x: 18, z: -15 }] },
  { name: 'Stargazer Pim', kind: 'clerk', room: 'observatory', look: 'member_brown', carry: 'free', path: [{ x: -26, z: -15.5 }, { x: -26, z: -22 }] },
  // Travellers passing through.
  { name: 'Mr Finch', kind: 'clerk', room: 'transit', look: 'traveller_m', carry: 'case', extra: true, path: [{ x: -9, z: 26.6 }, { x: 2, z: 26.6 }] },
  { name: 'Mrs Adair', kind: 'clerk', room: 'office', look: 'traveller_f', carry: 'case', extra: true, path: [{ x: -6, z: 4.8 }, { x: 6, z: 4.8 }] },
];

/** What a clerk says on seeing you, by the hour on your own clock. */
export function greetings(hour: number): string[] {
  const time =
    hour < 5
      ? 'Still up, {handle}? The files can wait.'
      : hour < 12
        ? 'Good morning, {handle}!'
        : hour < 17
          ? 'Good afternoon, {handle}!'
          : hour < 22
            ? 'Good evening, {handle}!'
            : 'Burning the late oil, {handle}?';
  return [time, 'Feeling good, mate? Nice to see you, {handle}.', 'All steady where you are, {handle}?', `${time} Tea's still warm.`];
}

export const WAVE_REPLIES = ['Right back at you, {handle}!', 'Hello there, {handle}!', 'Wotcher, {handle}!'];

export const ARCIE_WAVE = 'Look at you waving, {handle}. Watch this.';
export const PET_LINE = 'The office cat purrs. She has decided {handle} will do.';
export const STAMP_LINE = 'APPROVED. Nobody knows what that one does, {handle}.';

/** Notes that drop out of the pneumatic tube. */
export const TUBE_NOTES = [
  'To {handle}: check the route table before you blame the firewall.',
  'To {handle}: the kettle in Records is not a server. Stop pinging it.',
  'To {handle}: a public subnet is public because of its routes, not its name.',
];
