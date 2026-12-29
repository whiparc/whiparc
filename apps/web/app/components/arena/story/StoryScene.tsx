'use client';

// The world and you in it. The camera is your eyes: you walk the office, or
// follow Arcie on foot. The rooms and people are in art/.

import { Suspense, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { FaceName } from '../arciePoses';
import { Stamp, TubeNote } from './art/Ambient';
import { Arcie3D } from './art/Arcie3D';
import { CaseDrawer, Cheer, LampBeam } from './art/Cinema';
import { Grade } from './art/Grade';
import { KeyLight } from './art/Shadows';
import { Soundscape } from './art/Soundscape';
import { Npcs } from './art/Npcs';
import { Office } from './art/Office';
import { Anchor, Projector, type Pins } from './art/pins';
import { Player } from './art/Player';
import { OfficeWalls, ROOM_TARGETS, Shell, SideRooms, type OfficeRecords } from './art/Rooms';
import { Static } from './art/Static';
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
  HOTSPOTS,
  PLAYER_SPAWN,
  ROOMS,
  SECTOR_UNIT,
  aimAt,
  roomOf,
  roomsSeenFrom,
  stepAlong,
  surfaceAt,
  walkStep,
  type Clue,
  type Hotspot,
  type Point,
  type RoomId,
  type Target,
  type Vec3,
} from './storyLogic';

export type Phase = 'hub' | 'walk' | 'briefing' | 'dive' | 'case' | 'win' | 'return' | 'learnings';

/** What moves. Written by the screen and the scene, never part of a render. */
export interface Actors {
  arcie: Point;
  heading: number;
  arciePath: Point[];
  /** Where you stand. */
  eye: Point;
  /** A tap on the floor, being walked. */
  eyePath: Point[];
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
}

export function newActors(): Actors {
  return {
    arcie: { ...ARCIE_HOME },
    heading: 0,
    arciePath: [],
    eye: { ...PLAYER_SPAWN },
    eyePath: [],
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
}

const EYE_HEIGHT = 1.68;
const WALK_SPEED = 2.6;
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
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(at[1] - EYE_HEIGHT, Math.hypot(dx, dz)) };
}

function targets(phase: Phase, room: RoomId, a: Actors): Target[] {
  const unit: Target = { id: 'unit', at: room === 'wing' ? SECTOR_UNIT : DESK_UNIT };
  if (phase === 'briefing') return [unit, ...CASE_01.clues.map((c) => ({ id: `clue:${c.id}`, at: CLUE_SPOTS[c.id], reach: 8 }))];
  if (phase !== 'hub') return [];
  const list: Target[] = ROOM_TARGETS.filter((t) => t.room === room);
  if (room === 'office') {
    list.push(...HOTSPOTS.filter((h) => h.id !== 'unit').map((h) => ({ id: h.id, at: h.at, reach: h.id === 'ticker' || h.id === 'monitors' ? 7.5 : 3.6 })));
    list.push(unit, { id: 'stamp', at: [1.0, DESK_TOP + 0.08, 2.36], reach: 2.6 }, { id: 'note', at: [-2.92, 1.0, -0.05], reach: 2.8 });
    list.push({ id: 'arcie', at: [a.arcie.x, surfaceAt(a.arcie) + 0.45, a.arcie.z], reach: 3 });
  }
  if (room === 'wing') list.push(unit);
  NPCS.forEach((n, i) => {
    if (n.room === room) list.push({ id: `npc:${i}`, at: [a.people[i].x, 1.35, a.people[i].z], reach: 3 });
  });
  return list;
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
}: Pick<SceneProps, 'actorsRef' | 'phase' | 'reducedMotion' | 'onArrive' | 'onDiveDone' | 'onAim' | 'onApproach' | 'onRoom'>) {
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

    const here = roomOf({ x: camera.position.x, z: camera.position.z });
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
    a.skipShot = false;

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
      at = [a.arcie.x, surfaceAt(a.arcie) + 0.65, a.arcie.z];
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
      if (ahead || aside) {
        const step = (WALK_SPEED * dt) / Math.hypot(ahead, aside);
        const sin = Math.sin(a.yaw);
        const cos = Math.cos(a.yaw);
        a.eye = walkStep(a.eye, (aside * cos - ahead * sin) * step, (-ahead * cos - aside * sin) * step);
        a.eyePath = [];
      } else if (a.eyePath.length > 0) {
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
    v.eye.set(a.eye.x + Math.cos(a.yaw) * sway, EYE_HEIGHT + bob, a.eye.z - Math.sin(a.yaw) * sway);
    if (a.snap || reducedMotion) camera.position.copy(v.eye);
    else camera.position.lerp(v.eye, 1 - Math.exp(-dt * 14));
    a.snap = false;
    // The stamp lands: a two-pixel nudge.
    const jolt = reducedMotion ? 0 : Math.max(0, 1 - (performance.now() - a.shakeAt) / 180);
    camera.rotation.set(pitch - jolt * 0.006, yaw, 0);

    const on = aimAt([camera.position.x, camera.position.y, camera.position.z], yaw, pitch, targets(phase, room.current, a));
    if (on !== aimed.current) {
      aimed.current = on;
      onAim(on);
    }
    // Walk up to Arcie and they take it as a yes, once per visit.
    const gap = apart(a.eye, a.arcie);
    if (gap > 2) armed.current = true;
    if (phase === 'hub' && armed.current && gap < 1.3 && on === 'arcie') {
      armed.current = false;
      onApproach();
    }
  });

  return null;
}

/** A lamp that moves to whichever side room you are in, so the count never changes. */
function RoomLamp({ room, actorsRef }: { room: RoomId; actorsRef: RefObject<Actors> }) {
  const side = room === 'records' || room === 'streak' || room === 'scorers' || room === 'profile' || room === 'map';
  const { x0, x1, z0, z1 } = ROOMS[side ? room : 'scorers'].rect;
  const light = useRef<THREE.PointLight>(null);
  // In Records the light stutters with the failing tube.
  useFrame(() => {
    if (light.current) light.current.intensity = side ? 16 * (room === 'records' ? actorsRef.current.tube : 1) : 6;
  });
  return <pointLight ref={light} position={[(x0 + x1) / 2, 3.1, (z0 + z1) / 2]} color="#FFD9A0" />;
}

export function StoryScene(props: SceneProps) {
  const { actorsRef, phase, restored, found, reducedMotion, touch, data, onHotspot, onClue, onFloor, onRoom } = props;
  const [room, setRoom] = useState<RoomId>('office');
  const seen = useMemo(() => roomsSeenFrom(room), [room]);
  useEffect(() => onRoom(room), [room, onRoom]);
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
      <pointLight position={[-1.55, 3.1, -1.3]} intensity={5} color="#FFD9A0" />
      <pointLight position={[1.55, 3.1, -1.3]} intensity={5} color="#FFD9A0" />
      <pointLight position={[-2.45, 2.8, -9]} intensity={12} color="#FFD9A0" />
      <pointLight position={[0, 3.2, -21]} intensity={11} color={restored ? '#FFD9A0' : '#FFB080'} />
      <RoomLamp room={room} actorsRef={actorsRef} />

      <group visible={seen.has('office')}>
        <Static version={`${restored}-${props.solved}`}>
          <Office restored={restored} streak={data.streak.current} solved={props.solved} onHotspot={tap} />
          <OfficeWalls />
        </Static>
        <Shell id="office" onFloor={floor} />
        <Static>
          <Stamp actorsRef={actorsRef} />
          <TubeNote still={reducedMotion} />
        </Static>
        <LampBeam at={[-0.93, 1.42, 1.85]} actorsRef={actorsRef} still={reducedMotion} />
      </group>
      <group visible={seen.has('wing') || seen.has('corridor')}>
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
      </group>
      <SideRooms seen={seen} data={data} actorsRef={actorsRef} still={reducedMotion} onFloor={floor} />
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
      <Rig {...props} onRoom={setRoom} />
      {/* After the camera has moved, so the labels do not trail it. */}
      <Projector pinsRef={props.pinsRef} />
      {/* Phones are spared the extra passes. */}
      {!touch && <Grade actorsRef={actorsRef} phase={phase} still={reducedMotion} />}
    </>
  );
}
