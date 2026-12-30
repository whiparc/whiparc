'use client';

// The warm cone and dust motes over your desk (board 10 C), and the two camera
// moves that close a case (board 11 H): paper in the air on a win, and the case
// file coming out of the learnings drawer.

import { useMemo, useRef, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Actors, Phase } from '../StoryScene';
import { play } from '../sfx';
import { DESK_TOP, LEARNINGS_CABINET, type Vec3 } from '../storyLogic';
import { BRASS_LIGHT, Block, Glow, LIGHT_OAK, MANILA, Sign } from './parts';

/** The same scatter every time: a number from lo to hi for piece i, draw n. */
const pick = (i: number, n: number, lo: number, hi: number) => {
  const s = Math.sin((i + 1) * 12.9898 + n * 78.233) * 43758.5453;
  return lo + (s - Math.floor(s)) * (hi - lo);
};

/** About fifty motes, seen only inside the beam, stirred when you are close. */
export function LampBeam({ at, actorsRef, still }: { at: Vec3; actorsRef: RefObject<Actors>; still: boolean }) {
  const DROP = at[1] - DESK_TOP;
  const points = useRef<THREE.Points>(null);
  const seeds = useMemo(() => Array.from({ length: 50 }, (_, i) => ({ h: pick(i, 1, 0, 1), a: pick(i, 2, 0, 6.3), r: Math.sqrt(pick(i, 3, 0, 1)), s: pick(i, 4, 0.4, 1.2) })), []);
  const positions = useMemo(() => new THREE.BufferAttribute(new Float32Array(150), 3), []);
  const beam = useMemo(() => {
    // Brightest at the shade, gone by the desk.
    const g = new THREE.CylinderGeometry(0.07, 0.34, DROP, 28, 1, true).translate(0, -DROP / 2, 0);
    const p = g.getAttribute('position');
    const c = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i += 1) {
      const k = 1 + p.getY(i) / DROP;
      new THREE.Color('#FFD9A0').multiplyScalar(0.02 + 0.16 * k).toArray(c, i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    return g;
  }, [DROP]);
  useFrame(({ clock }) => {
    const p = points.current?.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!p) return;
    const t = still ? 0 : clock.elapsedTime;
    const a = actorsRef.current;
    const stir = Math.hypot(a.eye.x - at[0], a.eye.z - at[2]) < 1.3 ? 1.6 : 0.25;
    seeds.forEach((m, i) => {
      const h = (m.h + t * 0.025 * m.s) % 1;
      const reach = (0.06 + 0.25 * h) * m.r;
      const angle = m.a + t * 0.12 * stir * m.s;
      p.setXYZ(i, Math.cos(angle) * reach, -h * DROP + Math.sin(t * m.s + m.a) * 0.012, Math.sin(angle) * reach);
    });
    p.needsUpdate = true;
  });
  return (
    <group position={at} userData={{ dynamic: true }}>
      <mesh geometry={beam} raycast={() => null}>
        <meshBasicMaterial vertexColors transparent depthWrite={false} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} />
      </mesh>
      <points ref={points} raycast={() => null} frustumCulled={false}>
        <bufferGeometry>
          <primitive attach="attributes-position" object={positions} />
        </bufferGeometry>
        <pointsMaterial color="#FFF0D0" size={0.009} transparent opacity={0.85} depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>
    </group>
  );
}

const SHEETS = 90;

/** Paper thrown in the air as sector 01 comes back. */
export function Cheer({ phase, at, still }: { phase: Phase; at: Vec3; still: boolean }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const since = useRef(0);
  const bits = useMemo(
    () => Array.from({ length: SHEETS }, (_, i) => ({ x: pick(i, 1, -2.6, 2.6), z: pick(i, 2, -2, 1.4), y: pick(i, 3, 2, 3.6), delay: pick(i, 4, 0, 0.9), spin: pick(i, 5, 2, 7), sway: pick(i, 6, 0, 6.3) })),
    [],
  );
  const dummy = useMemo(() => new THREE.Object3D(), []);
  useFrame((_, delta) => {
    const m = mesh.current;
    if (!m) return;
    since.current = phase === 'win' ? since.current + Math.min(delta, 0.05) : 0;
    m.visible = phase === 'win' && !still;
    if (!m.visible) return;
    bits.forEach((b, i) => {
      const t = Math.max(0, since.current - 0.9 - b.delay);
      dummy.position.set(at[0] + b.x + Math.sin(t * 2 + b.sway) * 0.18, Math.max(0.02, b.y - t * 0.85), at[2] + b.z);
      dummy.rotation.set(t * b.spin, b.sway, t * b.spin * 0.6);
      dummy.scale.setScalar(t > 0 ? 1 : 0);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, SHEETS]} visible={false} frustumCulled={false} raycast={() => null}>
      <planeGeometry args={[0.1, 0.075]} />
      <meshBasicMaterial color="#C9AE7C" side={THREE.DoubleSide} />
    </instancedMesh>
  );
}

const ease = (k: number) => {
  const c = Math.min(1, Math.max(0, k));
  return c * c * (3 - 2 * c);
};

/**
 * The learnings cabinet's top drawer: it rolls out in 0.4 s and the case file
 * rises out of it in 0.6 s, lit from behind so you cannot miss it.
 */
export function CaseDrawer({ phase, filing, still }: { phase: Phase; filing: boolean; still: boolean }) {
  const root = useRef<THREE.Group>(null);
  const drawer = useRef<THREE.Group>(null);
  const file = useRef<THREE.Group>(null);
  const since = useRef(0);
  const played = useRef(0);
  useFrame((_, delta) => {
    const g = root.current;
    if (!g) return;
    const on = phase === 'learnings';
    since.current = on ? since.current + Math.min(delta, 0.05) : 0;
    g.visible = on;
    if (!on) {
      played.current = 0;
      return;
    }
    // Skipped, or motion turned down: already open.
    const t = still || !filing ? Math.max(since.current, 10) : since.current;
    if (played.current === 0 && t > 1) {
      played.current = 1;
      play('drawer');
    }
    if (played.current === 1 && t > 1.6) {
      played.current = 2;
      play('page');
    }
    if (drawer.current) drawer.current.position.z = ease((t - 1) / 0.4) * 0.34;
    if (file.current) {
      const up = ease((t - 1.6) / 0.6);
      file.current.visible = t > 1.4;
      file.current.position.set(0, 1.14 + up * 0.5, 0.45 + up * 0.08);
      file.current.scale.setScalar(0.7 + up * 0.3);
    }
  });
  return (
    <group ref={root} visible={false} position={LEARNINGS_CABINET.at} rotation={[0, LEARNINGS_CABINET.turn, 0]} userData={{ dynamic: true }}>
      <group ref={drawer}>
        <Block at={[0, 1.11, 0.31]} size={[0.72, 0.4, 0.035]} color={LIGHT_OAK} />
        <Block at={[0, 1.02, 0.34]} size={[0.2, 0.045, 0.025]} color={BRASS_LIGHT} />
        <Sign text="LEARNINGS" at={[0, 1.18, 0.333]} size={[0.4, 0.09]} ink="#3A2A1E" ground={MANILA} edge={MANILA} />
        {/* The box behind the front, with other files standing in it. */}
        <Block at={[0, 0.96, 0.13]} size={[0.66, 0.02, 0.34]} color="#3B2A1E" />
        {[-0.32, 0.32].map((x) => (
          <Block key={x} at={[x, 1.07, 0.13]} size={[0.02, 0.22, 0.34]} color="#4A3222" />
        ))}
        {[0.04, 0.11, 0.18].map((z) => (
          <Block key={z} at={[0, 1.13, z]} size={[0.56, 0.28, 0.012]} color={MANILA} />
        ))}
      </group>
      <group ref={file}>
        <Glow at={[0, 0, -0.03]} size={[1.1, 0.9]} strength={0.55} />
        <Block at={[0, 0, 0]} size={[0.5, 0.34, 0.016]} color={MANILA} glow={0.35} />
        <Block at={[-0.13, 0.19, 0]} size={[0.17, 0.055, 0.016]} color={MANILA} glow={0.35} />
        <Sign text="CASE 01" at={[0, 0.05, 0.011]} size={[0.34, 0.09]} ink="#3A2A1E" ground={MANILA} edge={MANILA} />
        <Sign text="LEARNINGS" at={[0, -0.07, 0.011]} size={[0.34, 0.07]} ink="#B3261E" ground={MANILA} edge={MANILA} />
      </group>
    </group>
  );
}
