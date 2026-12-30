'use client';

// What every space is given, and the few pieces most of them hang on the walls.

import { useMemo, type RefObject } from 'react';
import * as THREE from 'three';
import type { Actors } from '../../StoryScene';
import { SOLIDS, type Point, type Rect, type RoomId, type Vec3 } from '../../storyLogic';
import { BRASS, Block, ContactShadow, LIGHT_OAK, MONO } from '../parts';
import { noticeBoard } from '../textures';

export interface OfficeRecords {
  handle: string;
  points: number;
  rank: number | null;
  solved: number;
  badges: number;
  plan: string;
  streak: { current: number; best: number; week: boolean[] };
  activity: number[];
  cases: Array<{ num: number; title: string; status: 'solved' | 'current' | 'locked' }>;
  scorers: Array<{ rank: number; handle: string; points: number }> | null;
}

export interface SpaceProps {
  data: OfficeRecords;
  actorsRef: RefObject<Actors>;
  still: boolean;
  onFloor: (p: Point) => void;
}

export const PI = Math.PI;
export const mark = { solved: '✓', current: '▶', locked: '✕' };

/** A painted board on a wall, in a brass frame. */
export function Board({ at, turn, size, map }: { at: Vec3; turn: number; size: [number, number]; map: THREE.Texture }) {
  const [w, h] = size;
  return (
    <group position={at} rotation={[0, turn, 0]}>
      <Block at={[0, 0, 0]} size={[w + 0.14, h + 0.14, 0.06]} color={BRASS} />
      <mesh position={[0, 0, 0.04]} userData={{ dynamic: true }}>
        <planeGeometry args={size} />
        <meshBasicMaterial map={map} toneMapped={false} color="#E8E0D0" />
      </mesh>
    </group>
  );
}

/** A board of typed lines, painted again only when the lines change. */
export function Lines({ title, lines, at, turn, size, pixels }: { title: string; lines: string[]; at: Vec3; turn: number; size: [number, number]; pixels?: [number, number] }) {
  const key = lines.join('|');
  const map = useMemo(
    () => noticeBoard(title, key.split('|'), MONO, pixels ? { width: pixels[0], height: pixels[1] } : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the pixel size never changes
    [title, key],
  );
  return <Board at={at} turn={turn} size={size} map={map} />;
}

/** A desk or bench filling one of the solid spots. */
export function Counter({ on, height = 0.85, top = LIGHT_OAK, body = '#4A3222' }: { on: Rect; height?: number; top?: string; body?: string }) {
  const x = (on.x0 + on.x1) / 2;
  const z = (on.z0 + on.z1) / 2;
  const w = on.x1 - on.x0;
  const d = on.z1 - on.z0;
  return (
    <group>
      <ContactShadow at={[x, 0.012, z]} size={[w * 1.4, d * 1.5]} />
      <Block at={[x, (height - 0.08) / 2, z]} size={[w - 0.15, height - 0.08, d - 0.15]} color={body} radius={0.08} />
      <Block at={[x, height - 0.04, z]} size={[w, 0.08, d]} color={top} radius={0.035} />
    </group>
  );
}

export const solids = (room: RoomId) => SOLIDS[room]!;
/** The middle and spread of a footprint. */
export const mid = (r: Rect) => ({ x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2, w: r.x1 - r.x0, d: r.z1 - r.z0 });
