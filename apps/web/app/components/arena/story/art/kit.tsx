'use client';

// The pieces the big spaces share: walls with their doorways, galleries, lamps,
// railings and the like. Still shapes are welded by Static; repeated ones are
// instanced.

import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { DOORS, ROOMS, type Door, type Point, type RoomId, type Vec3 } from '../storyLogic';
import { BRASS, BRASS_LIGHT, Block, Floor, Glow, Sign, WALNUT } from './parts';
import { planks } from './textures';

const PI = Math.PI;
export const CREAM = '#C9A87A';
export const TERRACOTTA = '#8A4A2C';
export const COCOA = '#4A2E1E';
export const PLUM = '#4E2A2A';
export const IRON = '#2A1D14';
export const AMBER_LIT = '#FFB35C';

const metal = (color: string) => color === BRASS || color === BRASS_LIGHT;

function Stuff({ color, glow = 0 }: { color: string; glow?: number }) {
  const shiny = metal(color);
  return <meshStandardMaterial color={color} emissive={color} emissiveIntensity={shiny ? Math.max(glow, 0.12) : glow} metalness={shiny ? 0.45 : 0} roughness={shiny ? 0.35 : 0.8} />;
}

export function Cyl({ at, r, h, color, top, turn, glow, sides = 16 }: { at: Vec3; r: number; h: number; color: string; top?: number; turn?: Vec3; glow?: number; sides?: number }) {
  return (
    <mesh position={at} rotation={turn}>
      <cylinderGeometry args={[top ?? r, r, h, sides]} />
      <Stuff color={color} glow={glow} />
    </mesh>
  );
}

export function Ball({ at, r, color, glow, squash = 1 }: { at: Vec3; r: number; color: string; glow?: number; squash?: number }) {
  return (
    <mesh position={at} scale={[1, squash, 1]}>
      <sphereGeometry args={[r, 18, 12]} />
      <Stuff color={color} glow={glow} />
    </mesh>
  );
}

export function Ring({ at, r, tube, color, turn, arc = PI * 2, glow }: { at: Vec3; r: number; tube: number; color: string; turn?: Vec3; arc?: number; glow?: number }) {
  return (
    <mesh position={at} rotation={turn}>
      <torusGeometry args={[r, tube, 8, 40, arc]} />
      <Stuff color={color} glow={glow} />
    </mesh>
  );
}

/** A tube along a few points. */
export function Pipe({ points, r, color = BRASS_LIGHT }: { points: Vec3[]; r: number; color?: string }) {
  const geometry = useMemo(
    () => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), points.length * 12, r, 10),
    [points, r],
  );
  return (
    <mesh geometry={geometry}>
      <Stuff color={color} />
    </mesh>
  );
}

export interface Bit {
  at: Vec3;
  size: Vec3;
  color: string;
  turn?: number;
}

/** Many boxes for one draw call: books, drawers, tiles, rivets. */
export function Many({ bits }: { bits: Bit[] }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const dummy = new THREE.Object3D();
    const colour = new THREE.Color();
    bits.forEach((b, i) => {
      dummy.position.set(...b.at);
      dummy.rotation.set(0, b.turn ?? 0, 0);
      dummy.scale.set(...b.size);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
      m.setColorAt(i, colour.set(b.color));
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
  }, [bits]);
  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, bits.length]} userData={{ dynamic: true }} raycast={() => null}>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial roughness={0.8} />
    </instancedMesh>
  );
}

/** Whatever it holds turns round slowly. */
export function Spin({ at, axis = 'y', speed, still, children }: { at: Vec3; axis?: 'x' | 'y' | 'z'; speed: number; still: boolean; children: ReactNode }) {
  const group = useRef<THREE.Group>(null);
  useFrame((_, delta) => {
    if (!still && group.current) group.current.rotation[axis] += speed * Math.min(delta, 0.05);
  });
  return (
    <group ref={group} position={at} userData={{ dynamic: true }}>
      {children}
    </group>
  );
}

/** Whatever it holds travels from one point to another, over and over. */
export function Loop({ from, to, seconds, offset = 0, still, children }: { from: Vec3; to: Vec3; seconds: number; offset?: number; still: boolean; children: ReactNode }) {
  const group = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const g = group.current;
    if (!g) return;
    const k = (((still ? 0 : clock.elapsedTime) / seconds + offset) % 1 + 1) % 1;
    g.position.set(from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k, from[2] + (to[2] - from[2]) * k);
  });
  return (
    <group ref={group} position={from} userData={{ dynamic: true }}>
      {children}
    </group>
  );
}

/** A cone lamp on a long cord. */
export function ConeLamp({ at, drop, glow = 0.4, shaft = 1.8 }: { at: Vec3; drop: number; glow?: number; shaft?: number }) {
  return (
    <group position={at}>
      {shaft > 0 && (
        <mesh position={[0, -0.18 - shaft / 2, 0]} raycast={() => null} userData={{ dynamic: true }}>
          <cylinderGeometry args={[0.4, 0.4 + shaft * 0.42, shaft, 20, 1, true]} />
          <meshBasicMaterial color="#FFC56B" transparent opacity={0.055} depthWrite={false} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} />
        </mesh>
      )}
      <Cyl at={[0, drop / 2 + 0.16, 0]} r={0.015} h={drop} color={IRON} sides={6} />
      <Cyl at={[0, 0, 0]} r={0.5} top={0.12} h={0.34} color={BRASS} />
      <Cyl at={[0, -0.18, 0]} r={0.42} h={0.02} color="#FFEBC2" glow={1} />
      <Glow at={[0, -0.3, 0]} size={[2.2, 1.3]} strength={glow} />
    </group>
  );
}

/** A railing along one axis. */
export function Rail({ from, to }: { from: Vec3; to: Vec3 }) {
  const dx = to[0] - from[0];
  const dz = to[2] - from[2];
  const long = Math.hypot(dx, dz);
  const posts = Math.max(2, Math.round(long / 0.8));
  const bits = useMemo(
    () =>
      Array.from({ length: posts + 1 }, (_, i): Bit => ({
        at: [from[0] + (dx * i) / posts, from[1] + 0.45, from[2] + (dz * i) / posts],
        size: [0.05, 0.9, 0.05],
        color: '#8A6A2E',
      })),
    [from, dx, dz, posts],
  );
  return (
    <group>
      <Many bits={bits} />
      <Block at={[from[0] + dx / 2, from[1] + 0.92, from[2] + dz / 2]} size={[long, 0.08, 0.1]} color={BRASS} turn={-Math.atan2(dz, dx)} radius={0.035} />
    </group>
  );
}

/** A spiral stair round a post: scenery, the lifts are the way up. */
export function SpiralStair({ at, height, r = 1.2 }: { at: Vec3; height: number; r?: number }) {
  const steps = Math.round(height / 0.22);
  const bits = useMemo(
    () =>
      Array.from({ length: steps }, (_, i): Bit => {
        const a = i * 0.42;
        return { at: [Math.cos(a) * r * 0.55, i * 0.22 + 0.05, -Math.sin(a) * r * 0.55], size: [r, 0.07, 0.34], color: '#7A5638', turn: a };
      }),
    [steps, r],
  );
  return (
    <group position={at}>
      <Cyl at={[0, height / 2, 0]} r={0.1} h={height} color={BRASS} />
      <Many bits={bits} />
    </group>
  );
}

export function Ladder({ at, height, lean = 0.18, turn = 0 }: { at: Vec3; height: number; lean?: number; turn?: number }) {
  return (
    <group position={at} rotation={[0, turn, 0]}>
      <group rotation={[-lean, 0, 0]}>
        {[-0.3, 0.3].map((x) => (
          <Block key={x} at={[x, height / 2, 0]} size={[0.07, height, 0.07]} color="#7A5638" />
        ))}
        {Array.from({ length: Math.floor(height / 0.32) }, (_, i) => (
          <Block key={i} at={[0, 0.25 + i * 0.32, 0]} size={[0.6, 0.05, 0.05]} color={BRASS} />
        ))}
      </group>
    </group>
  );
}

type Side = 'n' | 's' | 'w' | 'e';

/** The doorways cut in one side of a room, as spans along that wall. */
function gaps(room: RoomId, side: Side): Array<{ from: number; to: number; other: RoomId }> {
  const r = ROOMS[room].rect;
  return DOORS.filter((d) => d.a === room || d.b === room)
    .filter((d) => {
      if (side === 'n') return d.along === 'z' && d.rect.z1 === r.z0;
      if (side === 's') return d.along === 'z' && d.rect.z0 === r.z1;
      return d.along === 'x' && (side === 'w' ? d.rect.x1 === r.x0 : d.rect.x0 === r.x1);
    })
    .map((d) => ({ from: d.along === 'z' ? d.rect.x0 : d.rect.z0, to: d.along === 'z' ? d.rect.x1 : d.rect.z1, other: d.a === room ? d.b : d.a }))
    .sort((a, b) => a.from - b.from);
}

const DOOR_HIGH = 2.6;
const DADO = 1.1;

/** A flat piece of wall seen from inside only. */
function Panel({ at, size, turn, color }: { at: Vec3; size: [number, number]; turn: number; color: string }) {
  return (
    <mesh position={at} rotation={[0, turn, 0]}>
      <planeGeometry args={size} />
      <Stuff color={color} />
    </mesh>
  );
}

/** A boarded stretch of wall, seen from inside only. */
function Boards({ at, size, turn, color }: { at: Vec3; size: [number, number]; turn: number; color: string }) {
  const [w, h] = size;
  const map = useMemo(() => planks(color, [w / 1.6, h / 3]), [color, w, h]);
  return (
    <mesh position={at} rotation={[0, turn, 0]}>
      <planeGeometry args={size} />
      <meshStandardMaterial map={map} roughness={0.8} />
    </mesh>
  );
}

/** One side of a room: dado, upper wall, rounded arches at the doorways. */
function Wall({ room, side, wall, dado }: { room: RoomId; side: Side; wall: string; dado: string }) {
  const { rect, level, height } = ROOMS[room];
  const flat = side === 'n' || side === 's';
  const [from, to] = flat ? [rect.x0, rect.x1] : [rect.z0, rect.z1];
  const at = side === 'n' ? rect.z0 : side === 's' ? rect.z1 : side === 'w' ? rect.x0 : rect.x1;
  const turn = side === 'n' ? 0 : side === 's' ? PI : side === 'w' ? PI / 2 : -PI / 2;
  const inward = side === 'n' || side === 'w' ? 1 : -1;
  const place = (along: number, y: number, out = 0): Vec3 => (flat ? [along, level + y, at + out * inward] : [at + out * inward, level + y, along]);
  const doors = gaps(room, side);
  const spans: Array<[number, number]> = [];
  let start = from;
  for (const d of doors) {
    spans.push([start, d.from]);
    start = d.to;
  }
  spans.push([start, to]);
  return (
    <group>
      {spans
        .filter(([a, b]) => b - a > 0.05)
        .map(([a, b]) => (
          <group key={a}>
            <Boards at={place((a + b) / 2, DADO / 2)} size={[b - a, DADO]} turn={turn} color={dado} />
            <Boards at={place((a + b) / 2, (height + DADO) / 2)} size={[b - a, height - DADO]} turn={turn} color={wall} />
            <Block at={place((a + b) / 2, height - 0.12, 0.05)} size={flat ? [b - a, 0.22, 0.1] : [0.1, 0.22, b - a]} color={BRASS} />
            {Array.from({ length: Math.floor((b - a) / 3.6) }, (_, i) => a + ((i + 0.5) * (b - a)) / Math.floor((b - a) / 3.6)).map((p) => (
              <group key={p}>
                <Block at={place(p, height / 2, 0.05)} size={flat ? [0.3, height, 0.1] : [0.1, height, 0.3]} color={COCOA} radius={0.04} />
                <Block at={place(p, height - 0.45, 0.1)} size={flat ? [0.44, 0.2, 0.14] : [0.14, 0.2, 0.44]} color={BRASS} />
                <Block at={place(p, DADO + 0.1, 0.1)} size={flat ? [0.4, 0.14, 0.12] : [0.12, 0.14, 0.4]} color={BRASS} />
              </group>
            ))}
            <Block at={place((a + b) / 2, DADO, 0.03)} size={flat ? [b - a, 0.08, 0.06] : [0.06, 0.08, b - a]} color={BRASS} />
          </group>
        ))}
      {doors.map((d) => {
        const middle = (d.from + d.to) / 2;
        const half = (d.to - d.from) / 2;
        return (
          <group key={d.from}>
            <Panel at={place(middle, (height + DOOR_HIGH) / 2)} size={[d.to - d.from, height - DOOR_HIGH]} turn={turn} color={wall} />
            {[d.from, d.to].map((edge) => (
              <Cyl key={edge} at={place(edge, DOOR_HIGH / 2, 0.04)} r={0.11} h={DOOR_HIGH} color={BRASS} />
            ))}
            {/* A soft arch over the doorway. */}
            <group position={place(middle, DOOR_HIGH, 0.04)} rotation={[0, turn, 0]}>
              <mesh scale={[1, 0.34, 1]}>
                <torusGeometry args={[half, 0.11, 8, 32, PI]} />
                <Stuff color={BRASS} />
              </mesh>
            </group>
            <Sign text={ROOMS[d.other].name.toUpperCase()} at={place(middle, DOOR_HIGH + half * 0.34 + 0.34, 0.05)} turn={turn} size={[Math.min(2.4, half * 1.9), 0.3]} />
          </group>
        );
      })}
    </group>
  );
}

/** Floor, ceiling and walls of a space, with its doorways left open. */
export function Shell({
  room,
  floor,
  wall,
  dado = WALNUT,
  onFloor,
  skip = [],
  ceiling = true,
}: {
  room: RoomId;
  floor: string;
  wall: string;
  dado?: string;
  onFloor: (p: Point) => void;
  skip?: Side[];
  ceiling?: boolean;
}) {
  const { rect, level, height } = ROOMS[room];
  const width = rect.x1 - rect.x0;
  const depth = rect.z1 - rect.z0;
  const map = useMemo(() => planks(floor, [width / 2.2, depth / 6]), [floor, width, depth]);
  return (
    <group>
      <group position={[0, level, 0]}>
        <Floor x={(rect.x0 + rect.x1) / 2} z={(rect.z0 + rect.z1) / 2} width={width} depth={depth} map={map} onFloor={onFloor} />
      </group>
      {ceiling && (
        <mesh position={[(rect.x0 + rect.x1) / 2, level + height, (rect.z0 + rect.z1) / 2]} rotation={[PI / 2, 0, 0]}>
          <planeGeometry args={[width, depth]} />
          <Stuff color="#24170F" />
        </mesh>
      )}
      {ceiling &&
        Array.from({ length: Math.floor(depth / 3.5) }, (_, i) => (
          <Block key={i} at={[(rect.x0 + rect.x1) / 2, level + height - 0.16, rect.z0 + ((i + 0.5) * depth) / Math.floor(depth / 3.5)]} size={[width, 0.28, 0.24]} color={WALNUT} />
        ))}
      {(['n', 's', 'w', 'e'] as const)
        .filter((s) => !skip.includes(s))
        .map((s) => (
          <Wall key={s} room={room} side={s} wall={wall} dado={dado} />
        ))}
    </group>
  );
}

/** The short gallery between two walls. */
export function Gallery({ door, onFloor }: { door: Door; onFloor: (p: Point) => void }) {
  const { x0, x1, z0, z1 } = door.rect;
  const along = door.along;
  const long = along === 'x' ? x1 - x0 : z1 - z0;
  const wide = along === 'x' ? z1 - z0 : x1 - x0;
  const map = useMemo(() => planks('#33241A', [wide / 1.4, long / 3]), [wide, long]);
  if (long === 0) return null;
  const x = (x0 + x1) / 2;
  const z = (z0 + z1) / 2;
  return (
    <group position={[x, 0, z]} rotation={[0, along === 'x' ? PI / 2 : 0, 0]}>
      {/* Drawn running along z, then turned. A click reports the world, so it is passed straight on. */}
      <Floor x={0} z={0} width={wide} depth={long} map={map} onFloor={onFloor} />
      <Panel at={[-wide / 2, 1.5, 0]} size={[long, 3]} turn={PI / 2} color={COCOA} />
      <Panel at={[wide / 2, 1.5, 0]} size={[long, 3]} turn={-PI / 2} color={COCOA} />
      <mesh position={[0, 3, 0]} rotation={[PI / 2, 0, 0]}>
        <planeGeometry args={[wide, long]} />
        <Stuff color="#24170F" />
      </mesh>
      {Array.from({ length: Math.floor(long / 1.6) }, (_, i) => (
        <group key={i} position={[0, 0, -long / 2 + 1 + i * 1.6]}>
          <Ring at={[0, 1.5, 0]} r={1} tube={0.05} color={BRASS} arc={PI} />
          <Ball at={[0, 2.86, 0]} r={0.1} color="#FFEBC2" glow={1} />
        </group>
      ))}
    </group>
  );
}
