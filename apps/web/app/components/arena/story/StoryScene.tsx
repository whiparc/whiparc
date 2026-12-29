'use client';

// The greybox world: plain boxes for your desk corner, one corridor and the
// chapter 1 wing, a box Arcie, and the camera that is the player.

import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import type { FaceName } from '../arciePoses';
import { FACE_CANVAS, drawFace } from './arcieFace';
import {
  ARCIE_HOME,
  CASE_01,
  CLUE_SPOTS,
  DESK_UNIT,
  HOTSPOTS,
  SECTOR_UNIT,
  clampToWalkable,
  followCamera,
  stepAlong,
  type Clue,
  type Hotspot,
  type Point,
  type Vec3,
} from './storyLogic';

export type Phase = 'hub' | 'walk' | 'briefing' | 'dive' | 'case' | 'win' | 'return' | 'learnings';

/** What moves. Written by the screen and the scene, never part of a render. */
export interface Actors {
  arcie: Point;
  heading: number;
  arciePath: Point[];
  eye: Point;
  eyePath: Point[];
  yaw: number;
  pitch: number;
  /** Pixels dragged since the last frame. */
  drag: { x: number; y: number };
  /** The player's look away from a directed shot. */
  offset: { yaw: number; pitch: number };
  /** The handler unit the camera is flying into or out of. */
  unit: Vec3;
  /** Cut straight to the next shot instead of gliding through walls to it. */
  snap: boolean;
  /** Jump to the end of the camera move in progress. */
  skipShot: boolean;
}

export function newActors(): Actors {
  return {
    arcie: { ...ARCIE_HOME },
    heading: 0,
    arciePath: [],
    eye: { x: -3.4, z: 4.4 },
    eyePath: [],
    yaw: 0,
    pitch: 0,
    drag: { x: 0, y: 0 },
    offset: { yaw: 0, pitch: 0 },
    unit: DESK_UNIT,
    snap: false,
    skipShot: false,
  };
}

export interface SceneProps {
  actorsRef: RefObject<Actors>;
  phase: Phase;
  following: boolean;
  face: FaceName;
  talking: boolean;
  /** His words are still appearing, so his mouth moves. */
  speaking: boolean;
  /** The incident is running backwards. */
  winning: boolean;
  celebrating: boolean;
  /** Sector 01 is working again. */
  restored: boolean;
  found: ReadonlySet<Clue['id']>;
  reducedMotion: boolean;
  onArrive: () => void;
  onDiveDone: () => void;
  onHotspot: (hotspot: Hotspot) => void;
  onClue: (id: Clue['id']) => void;
  onFloor: (point: Point) => void;
}

const WALNUT = '#3B2A1E';
const OAK = '#5A3E2B';
const LIGHT_OAK = '#7A5638';
const BRASS = '#B8862A';
const AMBER = '#FF6A3D';
const MANILA = '#E9D3A3';
const OXBLOOD = '#5E2A22';
const YELLOW = '#FFCF4A';
const PASS = '#22C55E';
const ALARM = '#EF4444';

const ARCIE_SPEED = 1.7;
const EYE_SPEED = 4;
const EYE_HEIGHT = 1.65;
const DIVE_SECONDS = 0.8;
const PULL_BACK_SECONDS = 1.6;

/** A click that was really a drag to look around. */
const dragged = (e: ThreeEvent<MouseEvent>) => e.delta > 6;

function Box({ at, size, color, glow = 0 }: { at: Vec3; size: Vec3; color: string; glow?: number }) {
  return (
    <mesh position={at}>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} emissive={color} emissiveIntensity={glow} roughness={0.8} />
    </mesh>
  );
}

/** An object that can be clicked, with its name shown under the pointer. */
function Spot({ label, at, onPick, children }: { label: string; at: Vec3; onPick: () => void; children: React.ReactNode }) {
  const [over, setOver] = useState(false);
  useEffect(() => {
    if (!over) return;
    document.body.style.cursor = 'pointer';
    return () => {
      document.body.style.cursor = '';
    };
  }, [over]);
  return (
    <group
      onClick={(e) => {
        e.stopPropagation();
        if (!dragged(e)) onPick();
      }}
      onPointerOver={(e) => {
        e.stopPropagation();
        setOver(true);
      }}
      onPointerOut={() => setOver(false)}
    >
      {children}
      {over && (
        <Html position={[at[0], at[1] + 0.4, at[2]]} center zIndexRange={[20, 10]}>
          <span className="st-label">{label}</span>
        </Html>
      )}
    </group>
  );
}

function Floor({ x, z, width, depth, color, onFloor }: { x: number; z: number; width: number; depth: number; color: string; onFloor: (p: Point) => void }) {
  return (
    <mesh
      position={[x, 0, z]}
      rotation={[-Math.PI / 2, 0, 0]}
      onClick={(e) => {
        e.stopPropagation();
        if (!dragged(e)) onFloor({ x: e.point.x, z: e.point.z });
      }}
    >
      <planeGeometry args={[width, depth]} />
      <meshStandardMaterial color={color} roughness={0.9} />
    </mesh>
  );
}

/** A wall from one point to another, along x or z. */
function Wall({ from, to, color = OAK }: { from: Point; to: Point; color?: string }) {
  const width = Math.max(0.2, Math.abs(to.x - from.x));
  const depth = Math.max(0.2, Math.abs(to.z - from.z));
  const x = (from.x + to.x) / 2;
  const z = (from.z + to.z) / 2;
  return (
    <group>
      <Box at={[x, 1.75, z]} size={[width, 3.5, depth]} color={color} />
      <Box at={[x, 0.5, z]} size={[width + 0.04, 1, depth + 0.04]} color={WALNUT} />
    </group>
  );
}

function Rooms({ onFloor }: { onFloor: (p: Point) => void }) {
  return (
    <group>
      <Floor x={0} z={1} width={10} depth={8} color="#2A1D14" onFloor={onFloor} />
      <Floor x={0} z={-9} width={3} depth={12} color="#33241A" onFloor={onFloor} />
      <Floor x={0} z={-20} width={12} depth={10} color="#2A1D14" onFloor={onFloor} />

      {/* Desk corner */}
      <Wall from={{ x: -5.1, z: -3 }} to={{ x: -5.1, z: 5 }} />
      <Wall from={{ x: 5.1, z: -3 }} to={{ x: 5.1, z: 5 }} />
      <Wall from={{ x: -5, z: 5.1 }} to={{ x: 5, z: 5.1 }} />
      <Wall from={{ x: -5, z: -3 }} to={{ x: -1.3, z: -3 }} />
      <Wall from={{ x: 1.3, z: -3 }} to={{ x: 5, z: -3 }} />

      {/* Corridor, lined with filing cabinets */}
      <Wall from={{ x: -1.6, z: -15 }} to={{ x: -1.6, z: -3 }} />
      <Wall from={{ x: 1.6, z: -15 }} to={{ x: 1.6, z: -3 }} />
      {[-5, -7, -9, -11, -13].map((z) => (
        <group key={z}>
          <Box at={[-1.4, 0.6, z]} size={[0.25, 1.2, 0.9]} color={LIGHT_OAK} />
          <Box at={[1.4, 0.6, z - 0.8]} size={[0.25, 1.2, 0.9]} color={LIGHT_OAK} />
        </group>
      ))}

      {/* Chapter 1 wing, with the locked door to chapter 2 */}
      <Wall from={{ x: -6, z: -15 }} to={{ x: -1.3, z: -15 }} />
      <Wall from={{ x: 1.3, z: -15 }} to={{ x: 6, z: -15 }} />
      <Wall from={{ x: -6.1, z: -25 }} to={{ x: -6.1, z: -15 }} />
      <Wall from={{ x: 6.1, z: -25 }} to={{ x: 6.1, z: -15 }} />
      <Wall from={{ x: -6, z: -25.1 }} to={{ x: 6, z: -25.1 }} />
      <Box at={[5.95, 1.2, -20]} size={[0.1, 2.4, 1.4]} color={WALNUT} />
      <Box at={[5.85, 1.1, -20]} size={[0.1, 0.25, 0.25]} color={BRASS} />

      {/* Door frames */}
      {[-3, -15].map((z) => (
        <group key={z}>
          <Box at={[-1.2, 1.4, z]} size={[0.18, 2.8, 0.34]} color={BRASS} />
          <Box at={[1.2, 1.4, z]} size={[0.18, 2.8, 0.34]} color={BRASS} />
          <Box at={[0, 3.15, z]} size={[2.6, 0.7, 0.2]} color={OAK} />
        </group>
      ))}
    </group>
  );
}

/** A handler unit: walnut bezel, amber glass, facing +z. */
function Unit({ at }: { at: Vec3 }) {
  return (
    <group position={at}>
      <Box at={[0, 0, -0.04]} size={[0.56, 0.42, 0.08]} color={WALNUT} />
      <Box at={[0, 0, 0.005]} size={[0.44, 0.3, 0.01]} color={AMBER} glow={0.7} />
      <Box at={[0, -0.23, -0.02]} size={[0.2, 0.06, 0.2]} color={BRASS} />
    </group>
  );
}

function Desk({ at }: { at: Vec3 }) {
  return (
    <group position={at}>
      <Box at={[0, 0.84, 0]} size={[1.9, 0.1, 0.95]} color={LIGHT_OAK} />
      <Box at={[0, 0.4, -0.1]} size={[1.8, 0.8, 0.7]} color={WALNUT} />
    </group>
  );
}

function Office({ restored, onHotspot }: { restored: boolean; onHotspot: (h: Hotspot) => void }) {
  const spot = (id: Hotspot['id']) => {
    const h = HOTSPOTS.find((s) => s.id === id)!;
    return { label: h.label, at: h.at, onPick: () => onHotspot(h) };
  };
  return (
    <group>
      <Box at={[0, 0.01, 0.6]} size={[3.4, 0.02, 2.4]} color={OXBLOOD} />
      <Desk at={[-1.9, 0, 2.2]} />
      <Box at={[-2, 0.5, 3.5]} size={[0.6, 1, 0.6]} color={OXBLOOD} />
      <Spot {...spot('files')}>
        <Box at={[-2.3, 0.95, 2.2]} size={[0.42, 0.1, 0.55]} color={MANILA} />
      </Spot>
      <Spot {...spot('unit')}>
        <Unit at={DESK_UNIT} />
      </Spot>
      <Spot {...spot('monitors')}>
        {[-4.1, -3, -1.9, 1.9, 3, 4.1].map((x, col) =>
          [2.75, 2].map((y, row) => (
            <Box
              key={`${x}-${y}`}
              at={[x, y, -2.85]}
              size={[0.85, 0.6, 0.12]}
              color={col === 0 && row === 0 && !restored ? ALARM : AMBER}
              glow={0.55}
            />
          )),
        )}
      </Spot>
      <Spot {...spot('tube')}>
        <mesh position={[-4.7, 2, -1.6]}>
          <cylinderGeometry args={[0.18, 0.18, 3, 12]} />
          <meshStandardMaterial color={BRASS} metalness={0.6} roughness={0.35} />
        </mesh>
        <Box at={[-4.6, 0.6, -1.6]} size={[0.5, 0.5, 0.5]} color={BRASS} />
      </Spot>
      <Spot {...spot('cabinet')}>
        <Box at={[-4.55, 0.7, 0.9]} size={[0.7, 1.4, 0.9]} color={LIGHT_OAK} />
      </Spot>
      <Spot {...spot('ticker')}>
        <Box at={[-4.95, 2.5, 3]} size={[0.08, 0.4, 1.8]} color={AMBER} glow={0.4} />
      </Spot>
      <Spot {...spot('learnings')}>
        <Box at={[4.6, 0.9, -1.6]} size={[0.6, 1.8, 0.9]} color={WALNUT} />
        {[0.45, 0.95, 1.45].map((y) => (
          <Box key={y} at={[4.29, y, -1.6]} size={[0.02, 0.34, 0.7]} color={MANILA} />
        ))}
      </Spot>
      <Spot {...spot('shelf')}>
        <Box at={[4.82, 1.4, 0.4]} size={[0.4, 0.08, 1.8]} color={LIGHT_OAK} />
        <Box at={[4.82, 2.1, 0.4]} size={[0.4, 0.08, 1.8]} color={LIGHT_OAK} />
        {/* One badge per solved case. */}
        <Box at={[4.82, 1.62, -0.2]} size={[0.2, 0.34, 0.2]} color={restored ? BRASS : WALNUT} glow={restored ? 0.5 : 0} />
      </Spot>
      <Spot {...spot('calendar')}>
        <Box at={[4.98, 1.8, 2.6]} size={[0.06, 0.8, 0.7]} color="#F4E8D0" />
        <Box at={[4.95, 2.12, 2.6]} size={[0.06, 0.16, 0.7]} color={AMBER} />
      </Spot>
      <Spot {...spot('door')}>
        <Box at={[0, 2.95, -2.86]} size={[1, 0.28, 0.06]} color={AMBER} glow={0.5} />
      </Spot>
    </group>
  );
}

/** Sector 01: the screens, the gauge and the patch panel the case is about. */
function Sector({
  restored,
  winning,
  reducedMotion,
  found,
  onClue,
  onUnit,
}: {
  restored: boolean;
  winning: boolean;
  reducedMotion: boolean;
  found: ReadonlySet<Clue['id']>;
  onClue: (id: Clue['id']) => void;
  onUnit: () => void;
}) {
  const screens = useRef<THREE.Group>(null);
  const needle = useRef<THREE.Group>(null);
  const paper = useRef<THREE.Group>(null);
  const clock = useRef(0);

  // While winning, the incident runs backwards: screens relight one at a time
  // and the gauge climbs.
  useFrame((_, delta) => {
    clock.current = winning ? clock.current + Math.min(delta, 0.05) : 0;
    const t = clock.current;
    screens.current?.children.forEach((child, i) => {
      const lit = restored && (!winning || reducedMotion || t > 0.6 + i * 0.3);
      const material = (child as THREE.Mesh).material as THREE.MeshStandardMaterial;
      const colour = lit ? PASS : i % 2 === 0 ? ALARM : '#1A120B';
      material.color.set(colour);
      material.emissive.set(colour);
    });
    if (needle.current) {
      const climbed = !restored ? 0 : !winning || reducedMotion ? 1 : Math.min(1, t / 2.4);
      needle.current.rotation.z = 1.2 - climbed * 2.4;
    }
    paper.current?.children.forEach((sheet, i) => {
      sheet.position.y = 3 - ((t * 0.6 + i * 0.37) % 2.8);
      sheet.rotation.set(t + i, t * 0.7 + i * 2, 0);
    });
  });

  return (
    <group>
      <group ref={screens}>
        {[-3, -1.7, -0.4].flatMap((x) =>
          [2.35, 1.55].map((y) => (
            <mesh key={`${x}-${y}`} position={[x, y, -24.9]}>
              <boxGeometry args={[1.1, 0.68, 0.14]} />
              <meshStandardMaterial emissiveIntensity={0.55} />
            </mesh>
          )),
        )}
      </group>

      {/* Link gauge */}
      <group position={[-3.6, 0, -22.6]}>
        <Box at={[0, 0.5, 0]} size={[0.2, 1, 0.2]} color={WALNUT} />
        <mesh position={[0, 1.25, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.42, 0.42, 0.16, 20]} />
          <meshStandardMaterial color={BRASS} metalness={0.6} roughness={0.35} />
        </mesh>
        <group ref={needle} position={[0, 1.25, 0.1]}>
          <Box at={[0, 0.15, 0]} size={[0.04, 0.32, 0.02]} color={restored ? PASS : ALARM} glow={0.6} />
        </group>
      </group>

      {/* Patch panel */}
      <Box at={[1.6, 1.6, -24.9]} size={[1.3, 0.9, 0.2]} color={WALNUT} />
      {[1.2, 1.6, 2].map((x, i) => (
        <Box key={x} at={[x, 1.7, -24.77]} size={[0.18, 0.1, 0.06]} color={restored || i < 2 ? PASS : ALARM} glow={0.8} />
      ))}

      <Desk at={[1.2, 0, -22.2]} />
      <Spot label="Handler unit" at={SECTOR_UNIT} onPick={onUnit}>
        <Unit at={SECTOR_UNIT} />
      </Spot>
      <Box at={[0.5, 0.91, -21.9]} size={[0.42, 0.04, 0.55]} color={MANILA} />

      {!restored &&
        CASE_01.clues.map((clue) => (
          <Spot key={clue.id} label={clue.name} at={CLUE_SPOTS[clue.id]} onPick={() => onClue(clue.id)}>
            <mesh position={CLUE_SPOTS[clue.id]}>
              <octahedronGeometry args={[0.18]} />
              <meshStandardMaterial
                color={found.has(clue.id) ? BRASS : YELLOW}
                emissive={found.has(clue.id) ? BRASS : YELLOW}
                emissiveIntensity={found.has(clue.id) ? 0.2 : 0.9}
              />
            </mesh>
          </Spot>
        ))}

      {winning && !reducedMotion && (
        <group ref={paper}>
          {[-3, -2, -1, 0, 1, 2, 3].map((x) => (
            <mesh key={x} position={[x * 0.8, 2, -23 + (x % 3) * 0.6]}>
              <planeGeometry args={[0.18, 0.24]} />
              <meshStandardMaterial color="#F4E8D0" side={THREE.DoubleSide} />
            </mesh>
          ))}
        </group>
      )}
    </group>
  );
}

/** Arcie's stand-in: a yellow TV-shaped box with his face on the screen. */
function ArcieBox({
  actorsRef,
  phase,
  face,
  talking,
  speaking,
  celebrating,
  reducedMotion,
}: {
  actorsRef: RefObject<Actors>;
  phase: Phase;
  face: FaceName;
  talking: boolean;
  speaking: boolean;
  celebrating: boolean;
  reducedMotion: boolean;
}) {
  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const screen = useRef<THREE.MeshBasicMaterial>(null);
  const drawn = useRef('');
  const canvas = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = FACE_CANVAS.width;
    c.height = FACE_CANVAS.height;
    return c;
  }, []);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    const a = actorsRef.current;
    const walking = a.arciePath.length > 0;

    if (walking) {
      const next = stepAlong(a.arcie, a.arciePath, ARCIE_SPEED * dt);
      a.arcie = next.pos;
      a.arciePath = next.path;
      if (next.heading !== null) a.heading = next.heading;
    }

    const group = root.current;
    const inner = body.current;
    if (!group || !inner) return;
    group.position.set(a.arcie.x, 0, a.arcie.z);
    // He walks facing where he is going, and turns his screen to you to talk.
    const toCamera = Math.atan2(state.camera.position.x - a.arcie.x, state.camera.position.z - a.arcie.z);
    const wanted = walking && !talking ? a.heading : toCamera;
    const turn = Math.atan2(Math.sin(wanted - group.rotation.y), Math.cos(wanted - group.rotation.y));
    group.rotation.y += turn * (reducedMotion ? 1 : 1 - Math.exp(-dt * 8));

    // Into the handler unit: a hop from where he stands to its glass.
    let hop = 0;
    if (phase === 'dive') {
      const toward = 1 - Math.exp(-dt * 5);
      a.arcie = {
        x: a.arcie.x + (a.unit[0] - a.arcie.x) * toward,
        z: a.arcie.z + (a.unit[2] + 0.3 - a.arcie.z) * toward,
      };
      group.position.set(a.arcie.x, 0, a.arcie.z);
      hop = 0.6;
    }
    const bounce = reducedMotion
      ? 0
      : celebrating
        ? Math.abs(Math.sin(t * 6)) * 0.35
        : walking
          ? Math.abs(Math.sin(t * 9)) * 0.1
          : Math.sin(t * 2.4) * 0.03;
    inner.position.y = bounce + hop;

    const blinking = t % 4.8 > 4.65;
    const mouthShut = speaking && Math.floor(t * 7) % 2 === 0;
    const key = `${face}${blinking}${mouthShut}`;
    const material = screen.current;
    if (material?.map && key !== drawn.current) {
      const image = material.map.image as HTMLCanvasElement;
      const g = image.getContext('2d');
      if (g) drawFace(g, face, blinking, mouthShut);
      material.map.needsUpdate = true;
      drawn.current = key;
    }
  });

  return (
    <group ref={root}>
      <group ref={body}>
        <Box at={[0, 0.72, 0]} size={[0.78, 0.66, 0.46]} color={YELLOW} glow={0.15} />
        <mesh position={[-0.08, 0.72, 0.236]}>
          <planeGeometry args={[0.52, 0.47]} />
          <meshBasicMaterial ref={screen} toneMapped={false}>
            <canvasTexture attach="map" args={[canvas]} colorSpace={THREE.SRGBColorSpace} />
          </meshBasicMaterial>
        </mesh>
        <Box at={[0.29, 0.83, 0.25]} size={[0.09, 0.09, 0.05]} color={WALNUT} />
        <Box at={[0.29, 0.65, 0.25]} size={[0.09, 0.09, 0.05]} color={WALNUT} />
        {[-1, 1].map((side) => (
          <group key={side}>
            <mesh position={[side * 0.14, 1.2, 0]} rotation={[0, 0, -side * 0.55]}>
              <cylinderGeometry args={[0.012, 0.012, 0.36, 6]} />
              <meshStandardMaterial color={BRASS} />
            </mesh>
            <Box at={[side * 0.23, 1.35, 0]} size={[0.06, 0.06, 0.06]} color={AMBER} glow={0.5} />
            <Box at={[side * 0.45, 0.66, 0]} size={[0.1, 0.24, 0.1]} color={YELLOW} />
            <Box at={[side * 0.2, 0.2, 0]} size={[0.11, 0.4, 0.11]} color={YELLOW} />
            <Box at={[side * 0.2, 0.05, 0.05]} size={[0.18, 0.1, 0.26]} color={LIGHT_OAK} />
          </group>
        ))}
      </group>
    </group>
  );
}

const HOME_EYE = new THREE.Vector3(-3.4, 2.5, 4.4);
const HOME_LOOK = new THREE.Vector3(-0.4, 0.9, 0);
// Looking a little low keeps the room above the panels along the bottom.
const SECTOR_EYE = new THREE.Vector3(0.2, 2.4, -15.8);
const SECTOR_LOOK = new THREE.Vector3(-0.4, 0.7, -22.5);

/** The camera is the player: it follows Arcie, holds a shot, or goes where clicked. */
function Rig({
  actorsRef,
  phase,
  following,
  talking,
  reducedMotion,
  onArrive,
  onDiveDone,
}: Pick<SceneProps, 'actorsRef' | 'phase' | 'following' | 'talking' | 'reducedMotion' | 'onArrive' | 'onDiveDone'>) {
  const position = useRef(HOME_EYE.clone());
  const look = useRef(HOME_LOOK.clone());
  const timed = useRef<{ phase: Phase | null; t: number; from: THREE.Vector3; fromLook: THREE.Vector3; done: boolean }>({
    phase: null,
    t: 0,
    from: new THREE.Vector3(),
    fromLook: new THREE.Vector3(),
    done: false,
  });
  const arrivedFor = useRef<Phase | null>(null);
  const scratch = useMemo(() => ({ eye: new THREE.Vector3(), at: new THREE.Vector3(), dir: new THREE.Vector3() }), []);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const a = actorsRef.current;
    const camera = state.camera;
    camera.rotation.order = 'YXZ';

    // Narrow screens need a wider lens to hold the desk and the monitors.
    const lens = camera as THREE.PerspectiveCamera;
    // Upright, the sector shot needs wider still to hold the gauge and Arcie.
    const sector = phase === 'briefing' || phase === 'win';
    const fov = state.size.width >= state.size.height ? 48 : sector ? 90 : 68;
    if (lens.fov !== fov) {
      lens.fov = fov;
      lens.updateProjectionMatrix();
    }

    // Once for each phase he is standing still in, and again after each walk.
    if (a.arciePath.length > 0) arrivedFor.current = null;
    else if (arrivedFor.current !== phase) {
      arrivedFor.current = phase;
      onArrive();
    }

    const drag = a.drag;
    a.drag = { x: 0, y: 0 };

    const scripted = phase === 'dive' || phase === 'win';
    const free = !following && !scripted;

    if (free) {
      a.yaw += drag.x * 0.004;
      a.pitch = Math.max(-0.7, Math.min(0.7, a.pitch + drag.y * 0.003));
      if (a.eyePath.length > 0) {
        const next = stepAlong(a.eye, a.eyePath, EYE_SPEED * dt);
        a.eye = next.pos;
        a.eyePath = next.path;
      }
      position.current.set(a.eye.x, EYE_HEIGHT, a.eye.z);
      if (camera.position.distanceTo(position.current) > 0.01) {
        camera.position.lerp(position.current, reducedMotion ? 1 : 1 - Math.exp(-dt * 10));
      }
      camera.rotation.set(a.pitch, a.yaw, 0);
      camera.getWorldDirection(scratch.dir);
      look.current.copy(camera.position).addScaledVector(scratch.dir, 3);
      return;
    }

    const eye = scratch.eye;
    const at = scratch.at;
    let ease = reducedMotion || a.snap ? 1 : 1 - Math.exp(-dt * 3.5);
    a.snap = false;

    if (scripted) {
      const shot = timed.current;
      if (shot.phase !== phase) {
        shot.phase = phase;
        shot.t = 0;
        shot.done = false;
        shot.from.copy(camera.position);
        shot.fromLook.copy(look.current);
        // Coming out of a case, the pull back starts at the glass.
        if (phase === 'win') {
          shot.from.set(a.unit[0], a.unit[1], a.unit[2] + 0.34);
          shot.fromLook.set(...a.unit);
        }
      }
      const seconds = reducedMotion ? 0 : phase === 'dive' ? DIVE_SECONDS : PULL_BACK_SECONDS;
      shot.t = a.skipShot ? Number.MAX_SAFE_INTEGER : shot.t + dt;
      a.skipShot = false;
      const k = seconds === 0 ? 1 : Math.min(1, shot.t / seconds);
      const smooth = k * k * (3 - 2 * k);
      const [x, y, z] = a.unit;
      if (phase === 'dive') {
        eye.lerpVectors(shot.from, at.set(x, y, z + 0.34), smooth);
        at.lerpVectors(shot.fromLook, scratch.dir.set(x, y, z), Math.min(1, smooth * 2));
      } else {
        eye.lerpVectors(shot.from, SECTOR_EYE, smooth);
        at.lerpVectors(shot.fromLook, SECTOR_LOOK, smooth);
      }
      ease = 1;
      if (phase === 'dive' && k === 1 && !shot.done) {
        shot.done = true;
        onDiveDone();
      }
    } else {
      timed.current.phase = null;
      a.skipShot = false;
      const home = Math.hypot(a.arcie.x - ARCIE_HOME.x, a.arcie.z - ARCIE_HOME.z) < 0.1;
      if (phase === 'briefing' || phase === 'case') {
        eye.copy(SECTOR_EYE);
        at.copy(SECTOR_LOOK);
      } else if ((phase === 'hub' || phase === 'learnings') && home) {
        eye.copy(HOME_EYE);
        at.copy(HOME_LOOK);
      } else {
        const want = followCamera(a.arcie, a.heading, talking);
        eye.set(want.x, want.y, want.z);
        at.set(a.arcie.x, talking ? 0.3 : 0.7, a.arcie.z);
      }
    }

    position.current.lerp(eye, ease);
    look.current.lerp(at, ease);
    camera.position.copy(position.current);
    camera.lookAt(look.current);

    a.offset.yaw += drag.x * 0.004;
    a.offset.pitch = Math.max(-0.6, Math.min(0.6, a.offset.pitch + drag.y * 0.003));
    if (!scripted) {
      camera.rotation.y += a.offset.yaw;
      camera.rotation.x += a.offset.pitch;
    }
    // So switching Follow Arcie off leaves you where you were looking.
    a.eye = clampToWalkable({ x: camera.position.x, z: camera.position.z });
    a.yaw = camera.rotation.y;
    a.pitch = camera.rotation.x;
  });

  return null;
}

export function StoryScene(props: SceneProps) {
  const { actorsRef, phase, restored, found, reducedMotion, onHotspot, onClue, onFloor } = props;
  return (
    <>
      <color attach="background" args={['#0E0B08']} />
      <hemisphereLight args={['#FFE6B8', '#3B2A1E', 1.4]} />
      <directionalLight position={[3, 6, 4]} intensity={0.7} color="#FFD9A0" />
      <pointLight position={[-1.8, 2.4, 2]} intensity={6} color="#FFD9A0" />
      <pointLight position={[0, 2.8, -9]} intensity={8} color="#FFD9A0" />
      <pointLight position={[0, 3, -20]} intensity={14} color={restored ? '#FFD9A0' : '#FF9A70'} />

      <Rooms onFloor={onFloor} />
      <Office restored={restored} onHotspot={onHotspot} />
      <Sector
        restored={restored}
        winning={props.winning}
        reducedMotion={reducedMotion}
        found={found}
        onClue={onClue}
        onUnit={() => onHotspot(HOTSPOTS.find((h) => h.id === 'unit')!)}
      />
      <ArcieBox actorsRef={actorsRef} phase={phase} face={props.face}
        talking={props.talking}
        speaking={props.speaking}
        celebrating={props.celebrating}
        reducedMotion={reducedMotion}
      />
      <Rig {...props} />
    </>
  );
}
