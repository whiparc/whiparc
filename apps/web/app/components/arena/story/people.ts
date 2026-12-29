// The office's own clerks and porters: who they are, the floor they walk and
// what they say. All original; the player's handle goes where {handle} is.

import type { Point, RoomId } from './storyLogic';

export interface Npc {
  name: string;
  kind: 'clerk' | 'porter';
  room: RoomId;
  /** Where they walk, round and round. */
  path: Point[];
  /** Which of the built bodies they wear, and what their arms are doing. */
  look: string;
  carry: 'free' | 'hold' | 'porter';
}

export const NPCS: Npc[] = [
  { name: 'Mabel', kind: 'clerk', room: 'office', look: 'typist_a', carry: 'hold', path: [{ x: -2.4, z: 6.4 }, { x: 2.4, z: 6.4 }] },
  { name: 'Porter Hollis', kind: 'porter', room: 'corridor', look: 'porter_a', carry: 'porter', path: [{ x: -3.1, z: -5 }, { x: -3.1, z: -12.5 }] },
  { name: 'Porter Ines', kind: 'porter', room: 'wing', look: 'porter_b', carry: 'porter', path: [{ x: -4.5, z: -17 }, { x: -4.5, z: -23 }, { x: 4.5, z: -23 }, { x: 4.5, z: -17 }] },
  { name: 'Otto', kind: 'clerk', room: 'records', look: 'records_a', carry: 'hold', path: [{ x: -4.6, z: 2.2 }, { x: -8.8, z: 2.2 }, { x: -8.8, z: 6.4 }, { x: -4.6, z: 6.4 }] },
  { name: 'Priya', kind: 'clerk', room: 'streak', look: 'runner_a', carry: 'free', path: [{ x: 4.6, z: 2.4 }, { x: 9, z: 2.4 }, { x: 9, z: 6.4 }] },
  { name: 'Bartholomew', kind: 'clerk', room: 'scorers', look: 'records_b', carry: 'hold', path: [{ x: -2.8, z: 9.2 }, { x: 2.8, z: 9.2 }, { x: 2.8, z: 12.4 }, { x: -2.8, z: 12.4 }] },
  { name: 'Wen', kind: 'clerk', room: 'profile', look: 'typist_b', carry: 'hold', path: [{ x: -5.4, z: 9 }, { x: -10, z: 9 }, { x: -10, z: 13.4 }, { x: -5.4, z: 13.4 }] },
  { name: 'Porter Sade', kind: 'porter', room: 'map', look: 'porter_c', carry: 'porter', path: [{ x: 5, z: 9 }, { x: 10, z: 9 }, { x: 10, z: 13.4 }, { x: 5, z: 13.4 }] },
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
