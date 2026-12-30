'use client';

// Incident Control: the Uptime Core behind brass and glass, walls of screens,
// tape cabinets, curved consoles and the staff who sit at them.

import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { AMBER_LIT, Ball, CREAM, ConeLamp, Cyl, IRON, Many, Pipe, Ring, Spin, type Bit } from '../kit';
import { BRASS, BRASS_LIGHT, Block, Glow, LIGHT_OAK, WALNUT } from '../parts';
import { Chair, ScreenBank, StatusBoard } from '../props';
import { Crowd, type Member } from '../Crowd';
import { BranchScreen } from '../setpieces';
import { Static } from '../Static';
import type { Vec3 } from '../../storyLogic';
import { PI, mid, solids } from './common';

/** A glowing strand twisting up inside the core. */
function strand(phase: number): Vec3[] {
  return Array.from({ length: 16 }, (_, i) => {
    const y = i / 15;
    const r = 0.18 + Math.sin(y * PI) * 0.4;
    return [Math.cos(phase + y * 7) * r, y * 1.9 - 0.95, Math.sin(phase + y * 7) * r] as Vec3;
  });
}
const STRANDS = [0, 2.1, 4.2].map(strand);

/** A cabinet of tape reels, facing +x before it is turned. */
function Reels({ at, turn, still }: { at: Vec3; turn: number; still: boolean }) {
  return (
    <group position={at} rotation={[0, turn, 0]}>
      <Block at={[0, 0.75, 0]} size={[0.5, 1.5, 0.95]} color={CREAM} radius={0.06} />
      <Block at={[0.26, 0.45, 0]} size={[0.02, 0.6, 0.8]} color={WALNUT} />
      {[-0.2, 0.2].map((z) => (
        <Spin key={z} at={[0.28, 1.14, z]} axis="x" speed={1.2 + z} still={still}>
          <Ring at={[0, 0, 0]} r={0.15} tube={0.03} color={IRON} turn={[0, PI / 2, 0]} />
          {[0, 1, 2].map((i) => (
            <group key={i} rotation={[(i * PI) / 3, 0, 0]}>
              <Block at={[0, 0, 0]} size={[0.02, 0.28, 0.04]} color={IRON} />
            </group>
          ))}
        </Spin>
      ))}
    </group>
  );
}

/** A sloped desk of screens, keys and levers, facing +z before it is turned. */
function Console({ at, turn, wide }: { at: Vec3; turn: number; wide: number }) {
  const keys = useMemo(
    () => Array.from({ length: Math.floor(wide / 0.11) * 3 }, (_, i): Bit => {
      const across = Math.floor(wide / 0.11);
      return { at: [-wide / 2 + 0.08 + (i % across) * 0.11, 0.93, 0.1 + Math.floor(i / across) * 0.09], size: [0.07, 0.04, 0.06], color: i % 11 === 0 ? '#D9542F' : i % 7 === 0 ? '#FFB35C' : '#3B2A1E' };
    }),
    [wide],
  );
  return (
    <group position={at} rotation={[0, turn, 0]}>
      <Block at={[0, 0.42, 0]} size={[wide, 0.84, 0.7]} color="#7A5030" radius={0.1} />
      <Block at={[0, 0.87, 0.14]} size={[wide, 0.08, 0.56]} color={CREAM} radius={0.03} />
      <Block at={[0, 1.1, -0.22]} size={[wide, 0.46, 0.28]} color={CREAM} radius={0.07} />
      <ScreenBank at={[0, 1.12, -0.06]} size={[wide - 0.3, 0.34]} cols={Math.max(2, Math.round(wide / 0.55))} rows={1} seed={Math.round(wide * 7)} />
      <Many bits={keys} />
    </group>
  );
}

export function Incident({ still }: { still: boolean }) {
  const { core, consoles, deskWest } = solids('wing');
  const c = mid(core);
  const desk = mid(deskWest);
  const heart = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const g = heart.current;
    if (!g || still) return;
    g.rotation.y = clock.elapsedTime * 0.6;
    g.scale.setScalar(1 + Math.sin(clock.elapsedTime * 1.8) * 0.04);
  });
  const operators = useMemo((): Member[] => {
    const { consoles, deskWest } = solids('wing');
    return [
      { x: consoles.x0 - 0.25, y: 0.51, z: -21.9, yaw: PI / 2, look: 'operator_m', pose: 'type' },
      { x: consoles.x0 - 0.25, y: 0.51, z: -19, yaw: PI / 2, look: 'operator_f', pose: 'type' },
      { x: mid(deskWest).x, y: 0, z: deskWest.z1 + 0.18, yaw: PI, look: 'operator_f', pose: 'work' },
    ];
  }, []);
  return (
    <group>
      <Static>
        {/* The Uptime Core: plinth, crown, brass posts. */}
        <Cyl at={[c.x, 0.3, c.z]} r={1} h={0.6} color={IRON} sides={28} />
        <Ring at={[c.x, 0.62, c.z]} r={0.9} tube={0.09} color={BRASS} turn={[PI / 2, 0, 0]} />
        <Ring at={[c.x, 2.75, c.z]} r={0.9} tube={0.09} color={BRASS} turn={[PI / 2, 0, 0]} />
        <Cyl at={[c.x, 3.05, c.z]} r={0.75} top={1} h={0.5} color={BRASS} sides={28} />
        <Cyl at={[c.x, 3.9, c.z]} r={0.42} h={1.2} color={BRASS_LIGHT} />
        {Array.from({ length: 8 }, (_, i) => (
          <Cyl key={i} at={[c.x + Math.cos((i * PI) / 4 + 0.4) * 0.9, 1.7, c.z + Math.sin((i * PI) / 4 + 0.4) * 0.9]} r={0.035} h={2.2} color={BRASS} sides={8} />
        ))}
        <Pipe points={[[c.x, 4.2, c.z], [c.x + 1.2, 4.3, c.z - 1.4], [c.x + 2.8, 4.3, -24.6]]} r={0.16} />
        {/* West wall: screens above, status board, tape cabinets below. */}
        <ScreenBank at={[-8.92, 3.55, -19.4]} turn={PI / 2} size={[7.4, 1.5]} cols={9} rows={3} seed={2} />
        <StatusBoard at={[-8.92, 2.05, -23.3]} turn={PI / 2} size={[2.6, 1.3]} title="SERVICE STATUS · ALL STEADY" />
        <StatusBoard at={[-8.92, 2.05, -18.7]} turn={PI / 2} size={[2.6, 1.3]} title="SECTOR 01 · LATENCY" />
        {/* East wall behind the consoles. */}
        <ScreenBank at={[8.92, 3.35, -20.5]} turn={-PI / 2} size={[6.4, 1.9]} cols={8} rows={3} seed={4} />
        <BranchScreen at={[8.9, 1.75, -16.9]} turn={-PI / 2} size={[2.3, 1.3]} title="ROLLOUTS" states={['solved', 'solved', 'current', 'locked', 'locked']} />
        <StatusBoard at={[8.92, 1.85, -20.5]} turn={-PI / 2} size={[3.4, 0.95]} title="SECTORS 01-12 · UPTIME" />
        {/* Cable trays, a duct and lit ceiling panels. */}
        {[-5.5, 5.5].map((x) => (
          <group key={x}>
            <Block at={[x, 4.15, -20]} size={[0.5, 0.06, 9.8]} color={IRON} />
            {Array.from({ length: 16 }, (_, i) => (
              <Block key={i} at={[x, 4.2, -24.5 + i * 0.6]} size={[0.62, 0.05, 0.07]} color={BRASS} />
            ))}
          </group>
        ))}
        <Cyl at={[0, 4.05, -17]} r={0.22} h={18} color={BRASS_LIGHT} turn={[0, 0, PI / 2]} />
        {[-2.6, 2.6].map((x) => (
          <group key={x} position={[x, 4.3, -20]}>
            <Block at={[0, 0, 0]} size={[1.5, 0.08, 0.9]} color={BRASS} />
            <Block at={[0, -0.05, 0]} size={[1.36, 0.02, 0.76]} color="#FFE3A0" glow={1} />
          </group>
        ))}
        {/* The long console on the east side. */}
        <Block at={[mid(consoles).x + 0.4, 0.45, mid(consoles).z]} size={[0.9, 0.9, mid(consoles).d]} color="#7A5030" radius={0.12} />
        <Console at={[desk.x, 0, desk.z - 0.1]} turn={0} wide={desk.w} />
        {[-21.9, -19].map((z) => (
          <group key={z}>
            <Console at={[consoles.x0 + 0.45, 0, z]} turn={-PI / 2} wide={1.9} />
            <Chair at={[consoles.x0 - 0.25, 0, z]} turn={PI / 2} />
          </group>
        ))}
        {/* The brass line round the middle of the floor. */}
        <Ring at={[0.3, 0.015, -20.4]} r={4.6} tube={0.05} color={BRASS} turn={[PI / 2, 0, 0]} />
        <Block at={[c.x, 0.03, c.z + 1.25]} size={[2.4, 0.05, 0.14]} color={LIGHT_OAK} />
      </Static>
      {[-23.6, -22.5, -18.6, -17.5].map((z) => (
        <Reels key={z} at={[-8.65, 0, z]} turn={0} still={still} />
      ))}
      <Crowd people={operators} still={still} />
      <group userData={{ dynamic: true }} position={[c.x, 1.7, c.z]}>
        <group ref={heart}>
          {STRANDS.map((points, i) => (
            <Pipe key={i} points={points} r={0.035} color="#FFD27A" />
          ))}
          {STRANDS.map((points, i) => (
            <mesh key={i} position={points[8]}>
              <sphereGeometry args={[0.09, 10, 8]} />
              <meshBasicMaterial color="#FFF0C4" toneMapped={false} />
            </mesh>
          ))}
        </group>
        <mesh>
          <cylinderGeometry args={[0.2, 0.2, 2.1, 16, 1, true]} />
          <meshBasicMaterial color="#FFB347" transparent opacity={0.3} depthWrite={false} blending={THREE.AdditiveBlending} />
        </mesh>
        <mesh raycast={() => null}>
          <cylinderGeometry args={[0.88, 0.88, 2.1, 28, 1, true]} />
          <meshStandardMaterial color="#FFE7C0" transparent opacity={0.11} roughness={0.05} metalness={0.1} depthWrite={false} />
        </mesh>
      </group>
      <Ball at={[c.x, 0.68, c.z]} r={0.3} color={AMBER_LIT} glow={1} />
      <Glow at={[c.x, 1.7, c.z + 0.95]} size={[3.4, 3.4]} strength={0.5} />
      {[-4, 4].map((x) => (
        <ConeLamp key={x} at={[x, 3.35, -19]} drop={1} shaft={1.6} />
      ))}
    </group>
  );
}
