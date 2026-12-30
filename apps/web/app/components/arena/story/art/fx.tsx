'use client';

// The machines' breathing, after the scene GIFs: steam puffs, loops of light in
// the scanner arches, the great clock's sign-off flare, a live trace on a
// screen, an automat door lighting up and messages running round the network.
// Nothing here can be clicked, and everything holds still when motion is off.

import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { softSpot } from './textures';
import type { Vec3 } from '../storyLogic';

const none = () => null;
const DYNAMIC = { dynamic: true };

/** A puff every `every` seconds that rises, spreads and thins. */
export function Steam({ at, size = 0.6, rise = 0.8, every = 5, offset = 0, still }: { at: Vec3; size?: number; rise?: number; every?: number; offset?: number; still: boolean }) {
  const group = useRef<THREE.Group>(null);
  const map = useMemo(() => softSpot('rgba(235, 222, 200, 0.9)'), []);
  useFrame(({ clock }) => {
    const puffs = group.current?.children as THREE.Sprite[] | undefined;
    if (!puffs) return;
    puffs.forEach((puff, i) => {
      // Each puff lasts 1.8 s, the three a moment apart.
      const age = ((clock.elapsedTime + offset) % every) - i * 0.22;
      const k = age / 1.8;
      puff.visible = !still && k > 0 && k < 1;
      if (!puff.visible) return;
      puff.position.set(Math.sin(i * 2.4) * size * 0.35 * k, rise * k + i * 0.05, Math.cos(i * 2.4) * size * 0.2 * k);
      puff.scale.setScalar(size * (0.35 + k * 0.9));
      puff.material.opacity = 0.55 * (1 - k) * Math.min(1, k * 6);
    });
  });
  return (
    <group ref={group} position={at} userData={DYNAMIC}>
      {[0, 1, 2].map((i) => (
        <sprite key={i} visible={false} raycast={none}>
          <spriteMaterial map={map} transparent depthWrite={false} />
        </sprite>
      ))}
    </group>
  );
}

/** Loops of light turning inside a round opening, facing +z. */
export function Arcs({ at, r, still }: { at: Vec3; r: number; still: boolean }) {
  const group = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const t = still ? 0 : clock.elapsedTime;
    group.current?.children.forEach((loop, i) => {
      loop.rotation.set(Math.sin(t * (0.9 + i * 0.3) + i) * 0.7, Math.sin(t * 0.7 + i * 2) * 0.6, t * (i % 2 ? -1.6 : 2.1) + i * 2);
      loop.scale.setScalar(0.86 + Math.sin(t * 3 + i * 2) * 0.12);
    });
  });
  return (
    <group ref={group} position={at} userData={DYNAMIC}>
      {[0, 1, 2].map((i) => (
        <mesh key={i} raycast={none}>
          <torusGeometry args={[r * (1 - i * 0.14), 0.012, 6, 40, Math.PI * (1.1 + i * 0.25)]} />
          <meshBasicMaterial color={i === 1 ? '#FFF0C4' : '#FFB347'} transparent opacity={0.85} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

/** Every `every` seconds the face of a clock throws a ring of rays, facing +z. */
export function Flare({ at, r, every = 14, still }: { at: Vec3; r: number; every?: number; still: boolean }) {
  const group = useRef<THREE.Group>(null);
  const material = useMemo(() => new THREE.MeshBasicMaterial({ color: '#FFD27A', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), []);
  useFrame(({ clock }) => {
    const g = group.current;
    if (!g) return;
    const k = ((clock.elapsedTime % every) - (every - 1.6)) / 1.6;
    g.visible = !still && k > 0;
    if (!g.visible) return;
    g.scale.setScalar(0.5 + k * 0.8);
    (g.children[0].children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>).material.opacity = Math.sin(k * Math.PI) * 0.8;
  });
  return (
    <group ref={group} position={at} visible={false} userData={DYNAMIC}>
      {Array.from({ length: 16 }, (_, i) => (
        <group key={i} rotation={[0, 0, (i * Math.PI) / 8]}>
          <mesh position={[0, r * (i % 2 ? 1.05 : 1.2), 0]} material={material} raycast={none}>
            <planeGeometry args={[0.06, r * (i % 2 ? 0.45 : 0.75)]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** A line that keeps being drawn across a screen, facing +z. */
export function Trace({ at, turn = 0, w, h, color = '#6FD58F', still }: { at: Vec3; turn?: number; w: number; h: number; color?: string; still: boolean }) {
  const POINTS = 48;
  const line = useMemo(() => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(POINTS * 3), 3));
    const object = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color, toneMapped: false }));
    object.raycast = none;
    object.frustumCulled = false;
    return object;
  }, [color]);
  const holder = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const drawn = holder.current?.children[0] as THREE.Line | undefined;
    if (!drawn) return;
    const t = still ? 0 : clock.elapsedTime;
    const position = drawn.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < POINTS; i += 1) {
      const x = i / (POINTS - 1);
      const beat = Math.sin(x * 23 - t * 4) * Math.sin(x * 7 - t * 1.3);
      position.setXYZ(i, (x - 0.5) * w, beat * h * 0.5, 0);
    }
    position.needsUpdate = true;
  });
  return (
    <group ref={holder} position={at} rotation={[0, turn, 0]} userData={DYNAMIC}>
      <primitive object={line} />
    </group>
  );
}

/** One door of a grid lights up at a time, as if someone had just bought from it. */
export function Vend({ cells, size, still }: { cells: Vec3[]; size: [number, number]; still: boolean }) {
  const mesh = useRef<THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>>(null);
  useFrame(({ clock }) => {
    const m = mesh.current;
    if (!m) return;
    const turn = Math.floor(clock.elapsedTime / 4);
    const k = (clock.elapsedTime % 4) / 1.2;
    m.visible = !still && k < 1;
    if (!m.visible) return;
    m.position.set(...cells[(turn * 17) % cells.length]);
    m.material.opacity = Math.sin(k * Math.PI) * 0.85;
  });
  return (
    <mesh ref={mesh} rotation={[0, Math.PI, 0]} visible={false} raycast={none} userData={DYNAMIC}>
      <planeGeometry args={size} />
      <meshBasicMaterial color="#FFF0C4" transparent blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

/** Small lights running along the links, given as pairs of points. */
export function Pulses({ links, count = 8, still }: { links: Float32Array; count?: number; still: boolean }) {
  const group = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const total = links.length / 6;
    group.current?.children.forEach((dot, i) => {
      const run = clock.elapsedTime * 0.6 + i / count;
      const link = ((i * 5 + Math.floor(run)) % total) * 6;
      const k = run % 1;
      dot.visible = !still && total > 0;
      dot.position.set(links[link] + (links[link + 3] - links[link]) * k, links[link + 1] + (links[link + 4] - links[link + 1]) * k, links[link + 2] + (links[link + 5] - links[link + 2]) * k);
    });
  });
  return (
    <group ref={group} userData={DYNAMIC}>
      {Array.from({ length: count }, (_, i) => (
        <mesh key={i} raycast={none}>
          <sphereGeometry args={[0.045, 8, 6]} />
          <meshBasicMaterial color="#FFFFFF" toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}
