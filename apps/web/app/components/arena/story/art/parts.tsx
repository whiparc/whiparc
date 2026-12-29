'use client';

// The small pieces every room is built from.

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ThreeEvent } from '@react-three/fiber';
import { Html, RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import { jetBrainsMonoFont } from '../../../../fonts';
import type { Point, Vec3 } from '../storyLogic';
import { plate, softSpot } from './textures';

export const WALNUT = '#3B2A1E';
export const OAK = '#5A3E2B';
export const LIGHT_OAK = '#7A5638';
export const BRASS = '#B8862A';
export const BRASS_LIGHT = '#E0B45A';
export const AMBER = '#FF6A3D';
export const MANILA = '#E9D3A3';
export const PAPER = '#F4E8D0';
export const OXBLOOD = '#5E2A22';
export const YELLOW = '#FFCF4A';
export const PASS = '#22C55E';
export const ALARM = '#EF4444';
export const CRT = '#0A0906';

export const MONO = jetBrainsMonoFont.style.fontFamily;

/** A click that was really a drag to look around. */
export const dragged = (e: ThreeEvent<MouseEvent>) => e.delta > 6;

/** A block with soft edges. Brass shines; everything else is matt. */
export function Block({
  at,
  size,
  color,
  glow = 0,
  radius = 0.02,
  turn = 0,
}: {
  at: Vec3;
  size: Vec3;
  color: string;
  glow?: number;
  radius?: number;
  turn?: number;
}) {
  const brass = color === BRASS || color === BRASS_LIGHT;
  return (
    <RoundedBox args={size} position={at} rotation={[0, turn, 0]} radius={Math.min(radius, Math.min(...size) / 2.2)} smoothness={2}>
      <meshStandardMaterial
        color={color}
        emissive={color}
        emissiveIntensity={brass ? Math.max(glow, 0.12) : glow}
        metalness={brass ? 0.45 : 0}
        roughness={brass ? 0.35 : 0.8}
      />
    </RoundedBox>
  );
}

/** A flat wall or floor, seen from one side only so it never blocks the camera. */
export function Surface({ at, size, turn, map, onClick }: { at: Vec3; size: [number, number]; turn: [number, number, number]; map: THREE.Texture; onClick?: (e: ThreeEvent<MouseEvent>) => void }) {
  return (
    <mesh position={at} rotation={turn} onClick={onClick}>
      <planeGeometry args={size} />
      <meshStandardMaterial map={map} roughness={0.85} />
    </mesh>
  );
}

export function Floor({ x, z, width, depth, map, onFloor }: { x: number; z: number; width: number; depth: number; map: THREE.Texture; onFloor: (p: Point) => void }) {
  return (
    <Surface
      at={[x, 0, z]}
      size={[width, depth]}
      turn={[-Math.PI / 2, 0, 0]}
      map={map}
      onClick={(e) => {
        e.stopPropagation();
        if (!dragged(e)) onFloor({ x: e.point.x, z: e.point.z });
      }}
    />
  );
}

/** Painted lettering on a plate, facing +z before it is turned. */
export function Sign({
  text,
  at,
  size,
  turn = 0,
  ...style
}: {
  text: string;
  at: Vec3;
  size: [number, number];
  turn?: number;
  ink?: string;
  ground?: string;
  edge?: string;
}) {
  const [w, h] = size;
  const { ink, ground, edge } = style;
  const map = useMemo(
    () => plate(text, MONO, { ink, ground, edge, width: Math.round((w / h) * 96), height: 96 }),
    [text, w, h, ink, ground, edge],
  );
  return (
    <mesh position={at} rotation={[0, turn, 0]}>
      <planeGeometry args={size} />
      <meshBasicMaterial map={map} toneMapped={false} />
    </mesh>
  );
}

/** The soft bloom round a lamp or a lit screen. */
export function Glow({ at, size, strength = 0.5 }: { at: Vec3; size: [number, number]; strength?: number }) {
  const map = useMemo(() => softSpot('rgba(255, 150, 80, 1)'), []);
  return (
    <sprite position={at} scale={[size[0], size[1], 1]} raycast={() => null}>
      <spriteMaterial map={map} transparent opacity={strength} depthWrite={false} blending={THREE.AdditiveBlending} />
    </sprite>
  );
}

export function ContactShadow({ at, size }: { at: Vec3; size: [number, number] }) {
  const map = useMemo(() => softSpot('rgba(0, 0, 0, 0.75)'), []);
  return (
    <mesh position={at} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
      <planeGeometry args={size} />
      <meshBasicMaterial map={map} transparent depthWrite={false} />
    </mesh>
  );
}

/** An object that can be clicked. */
export function Spot({ onPick, children }: { onPick: () => void; children: ReactNode }) {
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
    </group>
  );
}

/**
 * The boards' numbered label, pinned to an object. It stays in the page and is
 * only hidden: taking an in-scene label out again throws in React.
 */
export function Marker({ at, num, label, text, shown, done, onPick }: { at: Vec3; num: number; label: string; text: string; shown: boolean; done?: boolean; onPick: () => void }) {
  return (
    <Html position={at} center zIndexRange={[30, 20]}>
      <button
        type="button"
        className="st-tag"
        hidden={!shown}
        data-done={done}
        aria-label={label}
        onClick={(e) => {
          e.stopPropagation();
          onPick();
        }}
      >
        <i>{num}</i>
        <span>{text}</span>
      </button>
    </Html>
  );
}
