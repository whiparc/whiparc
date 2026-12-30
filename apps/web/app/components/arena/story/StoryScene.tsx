'use client';

// The world and you in it. The camera is your eyes: you walk the office, or
// follow Arcie on foot. The rooms and people are in art/.

import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { FaceName } from '../arciePoses';
import { Cat, Stamp, TubeNote } from './art/Ambient';
import { Arcie3D } from './art/Arcie3D';
import { CaseDrawer, Cheer, LampBeam } from './art/Cinema';
import { Grade } from './art/Grade';
import { KeyLight } from './art/Shadows';
import { Soundscape } from './art/Soundscape';
import { Npcs } from './art/Npcs';
import { Office } from './art/Office';
import { Anchor, Projector, type Pins } from './art/pins';
import { Player } from './art/Player';
import { Spaces, type OfficeRecords } from './art/Rooms';
import { Static } from './art/Static';
import { RIDE_Y, Stations, Tokens, Vehicle } from './art/Travel';
import { BOARDS, CAT_SPOTS, NOTICES, POKES, SEATS, TOKENS, worldY, type Seat } from './things';
import { Wing } from './art/Wing';
import { NPCS } from './people';
import {
  ARCIE_HOME,
  BRIEF_SPOT,
  CABINET_SPOT,
  LEARNINGS_CABINET,
  CASE_01,
  CLUE_SPOTS,
  DESK_TOP,
  DESK_UNIT,
  DESK_WAY,
  HOTSPOTS,
  PLAYER_SPAWN,
  RIDES,
  ROOMS,
  TURNSTILE,
  SECTOR_UNIT,
  aimAt,
  floorY,
  inFurniture,
  isWalkable,
  leverAt,
  pathBetween,
  roomOf,
  roomsSeenFrom,
  stepAlong,
  surfaceAt,
  climbStep,
  heightAt,
  onDeck,
  STAIR_FOOT,
  type Deck,
  type Clue,
  type Hotspot,
  type Point,
  type RoomId,
  type Target,
  type Vec3,
} from './storyLogic';

export type Phase = 'hub' | 'walk' | 'briefing' | 'dive' | 'case' | 'win' | 'return' | 'learnings' | 'ride';

/** What moves. Written by the screen and the scene, never part of a render. */
export interface Actors {
  arcie: Point;
  heading: number;
  arciePath: Point[];
  /** Where you stand. */
  eye: Point;
  /** A tap on the floor, being walked. */
  eyePath: Point[];
  /** The stair or upper walk you are on, if any. */
  deck: Deck | null;
  /** The way Arcie has gone, for you to follow. */
  crumbs: Point[];
  yaw: number;
  pitch: number;
  /** How far the view has been turned since the last frame, in pixels. */
  drag: { x: number; y: number };
  /** Walking keys held down, by key code. */
  keys: Set<string>;
  /** Your look away from whatever a scene has turned you to. */
  offset: { yaw: number; pitch: number };
  /** The handler unit the camera is flying into or out of. */
  unit: Vec3;
  /** Cut straight there instead of gliding through walls. */
  snap: boolean;
  /** Jump to the end of the camera move in progress. */
  skipShot: boolean;
  /** When you waved, waved at Arcie, petted the cat or used the stamp. */
  waveAt: number;
  arcieWaveAt: number;
  petAt: number;
  stampAt: number;
  /** When the stamp last hit the desk, to nudge the view. */
  shakeAt: number;
  /** How bright the failing tube light is, 0 to 1. */
  tube: number;
  /** Where each clerk and porter is. */
  people: Point[];
  /** The ride in progress: which, from which end, and for how long. */
  ride: { id: string; from: 0 | 1; t: number } | null;
  /** The floor you and Arcie stand on when it is not the building's: a car. */
  lift: number | null;
  /** The seat you are in. */
  seat: Seat | null;
  /** When you stamped your pass, or never. */
  passAt: number;
  /** When each lift was last called, by ride and end. */
  called: Record<string, number>;
}

export function newActors(): Actors {
  return {
    arcie: { ...ARCIE_HOME },
    heading: 0,
    arciePath: [],
    eye: { ...PLAYER_SPAWN },
    eyePath: [],
    deck: null,
    crumbs: [],
    yaw: 0,
    pitch: -0.14,
    drag: { x: 0, y: 0 },
    keys: new Set(),
    offset: { yaw: 0, pitch: 0 },
    unit: DESK_UNIT,
    snap: true,
    skipShot: false,
    waveAt: -1e9,
    arcieWaveAt: -1e9,
    petAt: -1e9,
    stampAt: -1e9,
    shakeAt: -1e9,
    tube: 1,
    people: NPCS.map((n) => ({ ...n.path[0] })),
    ride: null,
    lift: null,
    seat: null,
    passAt: -1e9,
    called: {},
  };
}

export interface SceneProps {
  actorsRef: RefObject<Actors>;
  phase: Phase;
  /** The walk to the cabinet, before the lesson starts. */
  filing: boolean;
  face: FaceName;
  talking: boolean;
  /** Arcie's words are still appearing, so their mouth moves. */
  speaking: boolean;
  /** The incident is running backwards. */
  winning: boolean;
  celebrating: boolean;
  /** Sector 01 is working again. */
  restored: boolean;
  found: ReadonlySet<Clue['id']>;
  solved: boolean;
  data: OfficeRecords;
  /** Your handle, for the card on your jacket. */
  handle: string;
  /** The page's labels, by anchor. */
  pinsRef: RefObject<Pins>;
  reducedMotion: boolean;
  /** A touch screen: taps on things count, as there is no mouse to capture. */
  touch: boolean;
  onArrive: () => void;
  onDiveDone: () => void;
  onHotspot: (hotspot: Hotspot) => void;
  onClue: (id: Clue['id']) => void;
  onFloor: (point: Point) => void;
  onAim: (id: string | null) => void;
  /** You have walked up to Arcie, looking at them. */
  onApproach: () => void;
  onRoom: (room: RoomId) => void;
  onGreet: (npc: number) => void;
  onWaveBack: (npc: number) => void;
  /** The ride being taken, for building its car. */
  riding: { id: string; from: 0 | 1 } | null;
  onRideDone: () => void;
  /** Brass tokens already picked up. */
  tokens: ReadonlySet<string>;
}

const EYE_HEIGHT = 1.68;
const WALK_SPEED = 2.8;
const RUN_SPEED = 5;
const SIT_HEIGHT = 1.2;
const TURN_SPEED = 1.8;
const LOOK = 0.0025;
/** How far behind Arcie you walk. */
const BEHIND = 2.1;
const DIVE_SECONDS = 0.8;
/** Board 11: hold on the pass, pull back, hold the wide shot, push in on Arcie. */
const WIN = { pass: 0.4, pull: 0.8, wide: 1.2, push: 0.6 };
const WIDE_SPOT: Point = { x: BRIEF_SPOT.x, z: BRIEF_SPOT.z + 1.1 };
const SECTOR_LOOK: Vec3 = [0.15, 1.6, -25];

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

/** The turn and tilt that look from where you stand to a point. */
function toward(from: Point, at: Vec3) {
  const dx = at[0] - from.x;
  const dz = at[2] - from.z;
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(at[1] - floorY(from) - EYE_HEIGHT, Math.hypot(dx, dz)) };
}

function targets(phase: Phase, room: RoomId, a: Actors, tokens: ReadonlySet<string>, cat: number): Target[] {
  const unit: Target = { id: 'unit', at: room === 'wing' ? SECTOR_UNIT : DESK_UNIT };
  if (phase === 'briefing') return [unit, ...CASE_01.clues.map((c) => ({ id: `clue:${c.id}`, at: CLUE_SPOTS[c.id], reach: 8 }))];
  if (phase !== 'hub') return [];
  const up = (t: { id: string; room: RoomId; at: Vec3; reach?: number; size?: number }): Target => ({ id: t.id, at: [t.at[0], worldY(t.room, t.at[1]), t.at[2]], reach: t.reach, size: t.size });
  const here = <T extends { room: RoomId }>(list: T[]) => list.filter((t) => t.room === room);
  const list: Target[] = [...here(BOARDS), ...here(NOTICES), ...here(POKES)].map(up);
  list.push(...here(TOKENS).filter((t) => !tokens.has(t.id)).map((t) => up({ ...t, reach: 2.8 })));
  // You aim at what is in front of the seat; at the bench, at the bench itself.
  list.push(
    ...here(SEATS).map((s): Target => {
      const out = s.id === 'sit:bench' ? -0.9 : 0.9;
      return { id: s.id, at: [s.at.x - Math.sin(s.yaw) * out, floorY(s.at) + 0.6, s.at.z - Math.cos(s.yaw) * out], reach: 2.6, size: 0.6 };
    }),
  );
  RIDES.forEach((r) =>
    r.ends.forEach((s, end) => {
      if (s.room !== room) return;
      list.push({ id: `ride:${r.id}:${end}`, at: s.control, reach: 3.4, size: 0.8 });
      if (r.kind === 'lift') list.push({ id: `lever:${r.id}:${end}`, at: leverAt(s), reach: 3, size: 0.3 });
    }),
  );
  if (room === 'transit') list.push({ id: 'pass', at: TURNSTILE, reach: 3 });
  if (CAT_SPOTS[cat].room === room) list.push(up({ id: 'cat', ...CAT_SPOTS[cat], reach: 2.8 }));
  if (room === 'office') {
    list.push(...HOTSPOTS.filter((h) => h.id !== 'unit').map((h) => ({ id: h.id, at: h.at, reach: h.id === 'ticker' || h.id === 'monitors' ? 7.5 : 3.6 })));
    list.push(unit, { id: 'stamp', at: [1.0, DESK_TOP + 0.08, 2.36], reach: 2.6 }, { id: 'note', at: [-2.92, 1.0, -0.05], reach: 2.8 });
  }
  list.push({ id: 'arcie', at: [a.arcie.x, floorY(a.arcie) + surfaceAt(a.arcie) + 0.45, a.arcie.z], reach: 3 });
  if (room === 'wing') list.push(unit);
  NPCS.forEach((n, i) => {
    if (n.room === room) list.push({ id: `npc:${i}`, at: [a.people[i].x, floorY(a.people[i]) + 1.35, a.people[i].z], reach: 3 });
  });
  return list;
}

/** Stays on your desk while you are by it; otherwise comes with you. */
function companion(a: Actors) {
  const home = roomOf(a.eye) === 'office' && apart(a.eye, { x: 0, z: 2 }) < 5.5;
  if (home) {
    if (a.arciePath.length === 0 && apart(a.arcie, ARCIE_HOME) > 0.05) {
      // A long way off, they are simply back where they belong.
      if (apart(a.arcie, ARCIE_HOME) > 14 || floorY(a.arcie) !== 0) a.arcie = { ...ARCIE_HOME };
      else a.arciePath = [...pathBetween(a.arcie, DESK_WAY[1]), DESK_WAY[0], ARCIE_HOME];
    }
    return;
  }
  if (a.deck) {
    // He is no climber: he waits at the foot.
    if (apart(a.arcie, STAIR_FOOT) > 0.3 && a.arciePath.length === 0) a.arciePath = pathBetween(a.arcie, STAIR_FOOT);
    return;
  }
  if (apart(a.arcie, a.eye) < 2.8) return;
  // Ahead of you and a little to the side, where you can see them.
  let beside = { x: a.eye.x - Math.sin(a.yaw - 0.5) * 1.8, z: a.eye.z - Math.cos(a.yaw - 0.5) * 1.8 };
  if (inFurniture(beside) || !isWalkable(beside) || roomOf(beside) !== roomOf(a.eye)) beside = { ...a.eye };
  if (apart(a.arcie, a.eye) > 16 || floorY(a.arcie) !== floorY(a.eye)) a.arcie = beside;
  else a.arciePath = pathBetween(a.arcie, beside);
}

/** Your eyes: where they are, where they look, and what they are on. */
function Rig({
  actorsRef,
  phase,
  reducedMotion,
  onArrive,
  onDiveDone,
  onAim,
  onApproach,
  onRoom,
  onRideDone,
  tokens,
  cat,
}: Pick<SceneProps, 'actorsRef' | 'phase' | 'reducedMotion' | 'onArrive' | 'onDiveDone' | 'onAim' | 'onApproach' | 'onRoom' | 'onRideDone' | 'tokens'> & { cat: number }) {
  const followAt = useRef(0);
  const ridden = useRef(false);
  const arrivedFor = useRef<Phase | null>(null);
  const was = useRef<Phase | null>(null);
  const room = useRef<RoomId>('office');
  const aimed = useRef<string | null>(null);
  const armed = useRef(false);
  const base = useRef({ yaw: 0, pitch: 0 });
  const stride = useRef(0);
  const shot = useRef({ t: 0, from: new THREE.Vector3(), fromLook: new THREE.Vector3(), done: false });
  const v = useMemo(() => ({ eye: new THREE.Vector3(), at: new THREE.Vector3(), dir: new THREE.Vector3() }), []);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const a = actorsRef.current;
    const camera = state.camera as THREE.PerspectiveCamera;
    camera.rotation.order = 'YXZ';

    const upright = state.size.width < state.size.height;
    const fov = upright ? (phase === 'briefing' || phase === 'win' ? 92 : 80) : phase === 'briefing' || phase === 'win' ? 52 : 70;
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }

    const changed = was.current !== phase;
    if (changed) {
      was.current = phase;
      a.offset = { yaw: 0, pitch: 0 };
      a.crumbs = [];
      base.current = { yaw: a.yaw, pitch: a.pitch };
      if (phase === 'dive' || phase === 'win') {
        const s = shot.current;
        s.t = 0;
        s.done = false;
        s.from.copy(camera.position);
        camera.getWorldDirection(v.dir);
        s.fromLook.copy(camera.position).addScaledVector(v.dir, 3);
        // Coming out of a case, the pull back starts at the glass.
        if (phase === 'win') {
          s.from.set(a.unit[0], a.unit[1], a.unit[2] + 0.34);
          s.fromLook.set(...a.unit);
        }
      }
    }

    // Once for each phase Arcie is standing still in, and again after each walk.
    if (a.arciePath.length > 0) arrivedFor.current = null;
    else if (arrivedFor.current !== phase) {
      arrivedFor.current = phase;
      onArrive();
    }

    const drag = a.drag;
    a.drag = { x: 0, y: 0 };

    const ride = a.ride ? RIDES.find((r) => r.id === a.ride!.id)! : null;
    // On a ride you are nowhere; the far end is built from half way. The frame
    // you step off, the camera is still in the car, so go by where you stand.
    const here = ride ? ride.ends[a.ride!.t > ride.seconds / 2 ? 1 - a.ride!.from : a.ride!.from].room : roomOf(ridden.current ? a.eye : { x: camera.position.x, z: camera.position.z });
    if (here !== room.current) {
      room.current = here;
      onRoom(here);
    }

    if (phase === 'dive' || phase === 'win') {
      const s = shot.current;
      s.t = a.skipShot || reducedMotion ? Number.MAX_SAFE_INTEGER : s.t + dt;
      a.skipShot = false;
      const eased = (t: number) => {
        const k = clamp(t, 0, 1);
        return k * k * (3 - 2 * k);
      };
      const k = Math.min(1, s.t / DIVE_SECONDS);
      const smooth = eased(k);
      const [x, y, z] = a.unit;
      if (phase === 'dive') {
        v.eye.lerpVectors(s.from, v.at.set(x, y, z + 0.34), smooth);
        v.at.lerpVectors(s.fromLook, v.dir.set(x, y, z), Math.min(1, smooth * 2));
      } else {
        // Back out of the unit to a wide shot, then in toward Arcie.
        a.eye = { ...BRIEF_SPOT };
        const back = eased((s.t - WIN.pass) / WIN.pull);
        const push = eased((s.t - WIN.pass - WIN.pull - WIN.wide) / WIN.push);
        v.eye.lerpVectors(s.from, v.at.set(WIDE_SPOT.x, EYE_HEIGHT + 0.15, WIDE_SPOT.z), back);
        v.at.lerpVectors(s.fromLook, v.dir.set(...SECTOR_LOOK), back);
        v.eye.lerp(v.dir.set(BRIEF_SPOT.x, EYE_HEIGHT, BRIEF_SPOT.z), push);
        v.at.lerp(v.dir.set(a.arcie.x, surfaceAt(a.arcie) + 0.45, a.arcie.z), push * 0.45);
        const end = toward(BRIEF_SPOT, SECTOR_LOOK);
        a.yaw = end.yaw;
        a.pitch = end.pitch;
      }
      camera.position.copy(v.eye);
      camera.lookAt(v.at);
      if (phase === 'dive' && k === 1 && !s.done) {
        s.done = true;
        onDiveDone();
      }
      return;
    }
    if (ride && a.ride) {
      a.ride.t = a.skipShot || reducedMotion ? ride.seconds : a.ride.t + dt;
      a.skipShot = false;
      a.yaw += drag.x * LOOK;
      a.pitch = clamp(a.pitch + drag.y * LOOK, -1.2, 1.0);
      const rumble = reducedMotion ? 0 : Math.sin(state.clock.elapsedTime * 17) * 0.006;
      camera.position.set(0, RIDE_Y + EYE_HEIGHT + rumble, 0.4);
      camera.rotation.set(a.pitch, a.yaw, 0);
      if (a.ride.t >= ride.seconds && !ridden.current) {
        ridden.current = true;
        onRideDone();
      }
      return;
    }
    ridden.current = false;
    a.skipShot = false;

    if (phase === 'hub' && state.clock.elapsedTime > followAt.current) {
      followAt.current = state.clock.elapsedTime + 0.6;
      companion(a);
    }

    // A scene, a ride or a jump elsewhere leaves the stairs behind.
    if (a.deck && (phase !== 'hub' || !onDeck(a.eye, a.deck))) a.deck = null;
    const from = { ...a.eye };
    let at: Vec3 | null = null;
    if (phase === 'walk' || phase === 'return') {
      // Note the way Arcie goes, leaving out any desk they are standing on.
      const last = a.crumbs[a.crumbs.length - 1] ?? a.eye;
      if (surfaceAt(a.arcie) === 0 && apart(a.arcie, last) > 0.25) a.crumbs.push({ ...a.arcie });
      if (apart(a.arcie, a.eye) > BEHIND && a.crumbs.length > 0) {
        const next = stepAlong(a.eye, a.crumbs, WALK_SPEED * dt);
        a.eye = next.pos;
        a.crumbs = next.path;
      }
      at = [a.arcie.x, floorY(a.arcie) + surfaceAt(a.arcie) + 0.65, a.arcie.z];
    } else if (phase === 'briefing' || phase === 'case') {
      a.eye = stepAlong(a.eye, [BRIEF_SPOT], 3 * dt).pos;
      // On an upright screen, look a little low so the desk clears the panels.
      at = upright ? [SECTOR_LOOK[0], 0.4, SECTOR_LOOK[2]] : SECTOR_LOOK;
    } else if (phase === 'learnings') {
      // A second's walk to the cabinet, looking at where the file comes up.
      a.eye = stepAlong(a.eye, [CABINET_SPOT], WALK_SPEED * 1.2 * dt).pos;
      at = [LEARNINGS_CABINET.at[0] - 0.3, upright ? 1.1 : 1.3, LEARNINGS_CABINET.at[2] + 0.35];
    }

    let yaw: number;
    let pitch: number;
    if (at) {
      // A scene turns you to its subject; you can still look about.
      const want = toward(a.eye, at);
      const ease = reducedMotion || a.snap ? 1 : 1 - Math.exp(-dt * 4);
      const b = base.current;
      b.yaw += Math.atan2(Math.sin(want.yaw - b.yaw), Math.cos(want.yaw - b.yaw)) * ease;
      b.pitch += (want.pitch - b.pitch) * ease;
      a.offset.yaw = clamp(a.offset.yaw + drag.x * LOOK, -1.9, 1.9);
      a.offset.pitch = clamp(a.offset.pitch + drag.y * LOOK, -1.45 - b.pitch, 1.1 - b.pitch);
      yaw = b.yaw + a.offset.yaw;
      pitch = b.pitch + a.offset.pitch;
      a.yaw = yaw;
      a.pitch = pitch;
    } else {
      // Your own feet.
      a.yaw += drag.x * LOOK;
      a.pitch = clamp(a.pitch + drag.y * LOOK, -1.45, 1.1);
      const held = (...codes: string[]) => (codes.some((c) => a.keys.has(c)) ? 1 : 0);
      a.yaw += (held('ArrowLeft') - held('ArrowRight')) * TURN_SPEED * dt;
      const ahead = held('KeyW', 'ArrowUp') - held('KeyS', 'ArrowDown');
      const aside = held('KeyD') - held('KeyA');
      // Moving at all gets you out of your seat.
      if (ahead || aside || a.eyePath.length > 0) a.seat = null;
      if (ahead || aside) {
        const pace = held('ShiftLeft', 'ShiftRight') ? RUN_SPEED : WALK_SPEED;
        const step = (pace * dt) / Math.hypot(ahead, aside);
        const sin = Math.sin(a.yaw);
        const cos = Math.cos(a.yaw);
        const next = climbStep(a.eye, a.deck, (aside * cos - ahead * sin) * step, (-ahead * cos - aside * sin) * step);
        a.eye = next.pos;
        a.deck = next.deck;
        a.eyePath = [];
      } else if (a.eyePath.length > 0 && !a.deck) {
        const next = stepAlong(a.eye, a.eyePath, WALK_SPEED * dt);
        a.eye = next.pos;
        a.eyePath = next.path;
      }
      yaw = a.yaw;
      pitch = a.pitch;
    }

    // Board 9: 2.5 cm up and down, 1.2 cm side to side, two steps every 1.06 s.
    const moved = apart(from, a.eye);
    stride.current = moved > 0.005 ? stride.current + (dt * Math.PI * 2) / 1.06 : 0;
    const bob = reducedMotion ? 0 : (0.025 * (1 - Math.cos(2 * stride.current))) / 2;
    const sway = reducedMotion ? 0 : 0.012 * Math.sin(stride.current);
    const height = heightAt(a.eye, a.deck) + (a.seat ? SIT_HEIGHT : EYE_HEIGHT);
    v.eye.set(a.eye.x + Math.cos(a.yaw) * sway, height + bob, a.eye.z - Math.sin(a.yaw) * sway);
    if (a.snap || reducedMotion) camera.position.copy(v.eye);
    else camera.position.lerp(v.eye, 1 - Math.exp(-dt * 14));
    a.snap = false;
    // The stamp lands: a two-pixel nudge.
    const jolt = reducedMotion ? 0 : Math.max(0, 1 - (performance.now() - a.shakeAt) / 180);
    camera.rotation.set(pitch - jolt * 0.006, yaw, 0);

    const on = aimAt([camera.position.x, camera.position.y, camera.position.z], yaw, pitch, targets(phase, room.current, a, tokens, cat));
    if (on !== aimed.current) {
      aimed.current = on;
      onAim(on);
    }
    // Walk up to Arcie and they take it as a yes, once per visit.
    const gap = apart(a.eye, a.arcie);
    if (gap > 2) armed.current = true;
    if (phase === 'hub' && armed.current && gap < 1.3 && on === 'arcie' && surfaceAt(a.arcie) > 0) {
      armed.current = false;
      onApproach();
    }
  });

  return null;
}

/**
 * Three lamps that move to the space you are in, so the count never changes and
 * nothing has to be compiled again on the way.
 */
function Lamps({ room, riding, restored, actorsRef }: { room: RoomId; riding: boolean; restored: boolean; actorsRef: RefObject<Actors> }) {
  const group = useRef<THREE.Group>(null);
  const { rect, level, height } = ROOMS[room];
  const x = (rect.x0 + rect.x1) / 2;
  const z = (rect.z0 + rect.z1) / 2;
  const y = level + Math.min(height - 0.6, 4.5);
  const quarter = (rect.x1 - rect.x0) / 4;
  let spots: Array<[number, number, number, number, string]> = [
    [x, y, z, 16, '#FFD9A0'],
    [x - quarter, y, z - 2, 9, '#FFD9A0'],
    [x + quarter, y, z + 2, 9, '#FFD9A0'],
  ];
  if (room === 'office') spots = [[-1.55, 3.1, -1.3, 5, '#FFD9A0'], [1.55, 3.1, -1.3, 5, '#FFD9A0'], [0, 4.2, 9.5, 22, '#FFC98A']];
  if (room === 'wing') spots = [[0, 3.2, -21, 11, restored ? '#FFD9A0' : '#FFB080'], [-6, 3, -18, 8, '#FFD9A0'], [6, 3, -19, 8, '#FFD9A0']];
  if (room === 'corridor') spots = [[-2.45, 2.8, -9, 12, '#FFD9A0'], [0, 3.2, -21, 11, '#FFB080'], [0, 3.1, -1.3, 8, '#FFD9A0']];
  if (riding) spots = [[0, RIDE_Y + 2.1, -0.4, 4, '#FFD9A0'], [0, RIDE_Y + 1.5, -5, 6, '#FFB35C'], [0, RIDE_Y + 3, 3, 1, '#FFD9A0']];
  // In the Archives the light stutters with the failing tube.
  useFrame(() => {
    const first = group.current?.children[0] as THREE.PointLight | undefined;
    if (first && room === 'archives' && !riding) first.intensity = 16 * actorsRef.current.tube;
  });
  return (
    <group ref={group}>
      {spots.map(([px, py, pz, intensity, color], i) => (
        <pointLight key={i} position={[px, py, pz]} intensity={intensity} color={color} />
      ))}
    </group>
  );
}

export function StoryScene(props: SceneProps) {
  const { actorsRef, phase, restored, found, reducedMotion, touch, data, onHotspot, onClue, onFloor, onRoom } = props;
  const [room, setRoom] = useState<RoomId>('office');
  const seen = useMemo(() => roomsSeenFrom(room), [room]);
  const [cat, setCat] = useState(0);
  useEffect(() => onRoom(room), [room, onRoom]);
  // The cat moves on once you leave her behind, to somewhere you cannot see.
  const enter = useCallback((next: RoomId) => {
    setRoom(next);
    setCat((now) => {
      const near = roomsSeenFrom(next);
      if (near.has(CAT_SPOTS[now].room)) return now;
      const others = CAT_SPOTS.map((_, i) => i).filter((i) => i !== now && !near.has(CAT_SPOTS[i].room));
      // By the space you walked into, so it is not the same trip every time.
      return others.length ? others[next.length % others.length] : now;
    });
  }, []);
  const spot = CAT_SPOTS[cat];
  const ride = props.riding ? RIDES.find((r) => r.id === props.riding!.id)! : null;
  // With a mouse the dot does the pointing; only fingers tap the world itself.
  const tap = (h: Hotspot) => touch && onHotspot(h);
  const floor = (p: Point) => touch && onFloor(p);
  return (
    <>
      <color attach="background" args={['#0E0B08']} />
      {/* A warm fill so shadows stay brown, then the lamps. */}
      <hemisphereLight args={['#FFE2B8', '#5A3A24', touch ? 1.15 : 0.72]} />
      {/* Phones keep the flat fill; elsewhere one lamp casts shadows. */}
      {touch ? <directionalLight position={[2, 5, 6]} intensity={0.55} color="#FFD9A0" /> : <KeyLight room={room} />}
      <Lamps room={room} riding={!!props.riding} restored={restored} actorsRef={actorsRef} />
      {/* The desk lamp. */}
      <pointLight position={[-0.92, 1.42, 1.93]} intensity={0.5} distance={2.5} color="#FFD9A0" />

      {seen.has('office') && (
        <group>
          <Static version={`${restored}-${props.solved}`}>
            <Office restored={restored} streak={data.streak.current} solved={props.solved} onHotspot={tap} />
          </Static>
          <Static>
            <Stamp actorsRef={actorsRef} />
            <TubeNote still={reducedMotion} />
          </Static>
          <LampBeam at={[-0.93, 1.42, 1.85]} actorsRef={actorsRef} still={reducedMotion} />
        </group>
      )}
      {(seen.has('wing') || seen.has('corridor')) && (
        <Static version={`${restored}`}>
          <Wing
            restored={restored}
            winning={props.winning}
            reducedMotion={reducedMotion}
            found={found}
            onClue={(id) => touch && onClue(id)}
            onUnit={() => tap(HOTSPOTS.find((h) => h.id === 'unit')!)}
            onFloor={floor}
          />
        </Static>
      )}
      <Spaces seen={seen} data={data} actorsRef={actorsRef} still={reducedMotion} onFloor={floor} face={props.face} />
      <Stations seen={seen} actorsRef={actorsRef} />
      <Tokens seen={seen} found={props.tokens} />
      {seen.has(spot.room) && <Cat key={cat} at={[spot.at[0], worldY(spot.room, spot.at[1]), spot.at[2]]} actorsRef={actorsRef} />}
      {ride && <Vehicle ride={ride} up={Math.sign(ROOMS[ride.ends[1 - props.riding!.from].room].level - ROOMS[ride.ends[props.riding!.from].room].level)} still={reducedMotion} />}
      <Suspense fallback={null}>
        <Npcs actorsRef={actorsRef} seen={seen} reducedMotion={reducedMotion} onGreet={props.onGreet} onWaveBack={props.onWaveBack} />
      </Suspense>

      {HOTSPOTS.map((h) => (
        <Anchor key={h.id} id={h.id} position={h.at} />
      ))}
      {CASE_01.clues.map((c) => (
        <Anchor key={c.id} id={`clue:${c.id}`} position={CLUE_SPOTS[c.id]} />
      ))}

      <Suspense fallback={null}>
      <Arcie3D
        actorsRef={actorsRef}
        phase={phase}
        face={props.face}
        talking={props.talking}
        speaking={props.speaking}
        celebrating={props.celebrating}
        reducedMotion={reducedMotion}
      >
        <Anchor id="bubble" position={[0, 1.22, 0]} />
      </Arcie3D>
      <Player actorsRef={actorsRef} phase={phase} handle={props.handle} />
      </Suspense>
      <Cheer phase={phase} at={[0, 0, -22]} still={reducedMotion} />
      <CaseDrawer phase={phase} filing={props.filing} still={reducedMotion} />
      <Soundscape actorsRef={actorsRef} phase={phase} />
      <Rig {...props} onRoom={enter} cat={cat} />
      {/* After the camera has moved, so the labels do not trail it. */}
      <Projector pinsRef={props.pinsRef} />
      {/* Phones are spared the extra passes. */}
      {!touch && <Grade actorsRef={actorsRef} phase={phase} still={reducedMotion} />}
    </>
  );
}
