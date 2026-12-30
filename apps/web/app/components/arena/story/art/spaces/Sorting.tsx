'use client';

// The Sorting Hub: a tall brass manifold hung with dials and lamps, pipes
// fanning across the roof, belts of canisters, chutes, a catwalk and bins.

import { AMBER_LIT, Ball, ConeLamp, Cyl, IRON, Loop, Pipe, Ring, Shell, Spin, type Bit, Many } from '../kit';
import { BRASS, BRASS_LIGHT, Block, Glow, LIGHT_OAK, OXBLOOD, Sign, WALNUT } from '../parts';
import { Balcony, Conveyor, DeskLamp, Dial, PaperStack } from '../props';
import { Crowd } from '../Crowd';
import { Static } from '../Static';
import { Steam } from '../fx';
import { useMemo } from 'react';
import type { Vec3 } from '../../storyLogic';
import { PI, mid, solids, type SpaceProps } from './common';

export function Sorting({ still, onFloor }: SpaceProps) {
  const s = solids('sorting');
  const m = mid(s.manifold);
  const belt = mid(s.belt);
  const desk = mid(s.dispatch);
  const { x, z } = m;
  const around = (r: number, a: number, y: number): Vec3 => [x + Math.cos(a) * r, y, z + Math.sin(a) * r];
  const parcels = useMemo(
    () => Array.from({ length: 18 }, (_, i): Bit => ({ at: [-33.4 + (i % 2) * 0.5, 0.25 + (i % 3) * 0.32, 40.4 + Math.floor(i / 2) * 1.15], size: [0.5, 0.3, 0.6], color: i % 3 ? '#A8793A' : '#8A6A44', turn: Math.sin(i * 7) * 0.2 })),
    [],
  );
  return (
    <group>
      <Static>
        <Shell room="sorting" floor="#2E2117" wall="#4A2E1E" onFloor={onFloor} />
        {/* The manifold: three drums banded in brass. */}
        <Cyl at={[x, 0.5, z]} r={1.75} h={1} color={WALNUT} sides={32} />
        <Cyl at={[x, 1.85, z]} r={1.6} h={1.7} color="#6B3326" sides={32} />
        <Cyl at={[x, 3.55, z]} r={1.7} h={1.5} color="#7A4A30" sides={32} />
        <Cyl at={[x, 4.75, z]} r={1.45} h={0.9} color={BRASS} sides={32} />
        {[1, 2.7, 4.3, 5.2].map((y) => (
          <Ring key={y} at={[x, y, z]} r={y > 5 ? 1.45 : 1.72} tube={0.1} color={BRASS} turn={[PI / 2, 0, 0]} />
        ))}
        {/* Dials, lamps and the ports canisters leave from. */}
        {Array.from({ length: 8 }, (_, i) => {
          const a = (i * PI) / 4;
          return (
            <group key={i}>
              <Dial at={around(1.73, a, 3.55)} r={0.42} turn={PI / 2 - a} seed={i + 2} />
              <Ball at={around(1.5, a + PI / 8, 4.75)} r={0.15} color="#FFD27A" glow={1} />
              <Block at={around(1.62, a + PI / 8, 2.2)} size={[0.44, 0.18, 0.44]} color="#FFC56B" glow={0.8} radius={0.08} />
              <group position={around(1.7, a + PI / 8, 1.55)} rotation={[0, -(a + PI / 8), 0]}>
                <Cyl at={[0.15, 0, 0]} r={0.3} h={0.5} color={BRASS} turn={[0, 0, PI / 2]} />
                <Cyl at={[0.41, 0, 0]} r={0.2} h={0.04} color={IRON} turn={[0, 0, PI / 2]} />
              </group>
            </group>
          );
        })}
        {/* Pipes fanning out across the roof and down the walls. */}
        {Array.from({ length: 14 }, (_, i) => {
          const a = (i * PI * 2) / 14 + 0.12;
          return <Pipe key={i} points={[around(0.9, a, 5.1), around(1.5, a, 6.3), around(3.6, a, 6.55 - (i % 2) * 0.35), around(7.2, a, 6.4 - (i % 2) * 0.35)]} r={0.15} color={i % 3 ? BRASS : BRASS_LIGHT} />;
        })}
        {[41, 44, 47, 50].map((pz) => (
          <group key={pz}>
            <Pipe points={[[-33.75, 6.6, pz], [-33.75, 3, pz], [-33.6, 2.1, pz]]} r={0.18} />
            <Block at={[-33.4, 1.75, pz]} size={[0.8, 0.1, 0.5]} color={BRASS} />
          </group>
        ))}
        {/* The catwalk on two sides. */}
        <Balcony from={[-34, 38]} to={[-18, 38]} y={3.4} side={1} depth={1.1} />
        <Balcony from={[-34, 38]} to={[-34, 52]} y={3.4} side={-1} depth={1} />
        <Balcony from={[-34, 52]} to={[-18, 52]} y={3.4} side={-1} depth={1.1} />
        {/* Belts: the long one west, two short ones out of the manifold. */}
        <Conveyor x={belt.x} z={belt.z} long={belt.d} wide={belt.w - 0.2} />
        <Conveyor x={(s.belt.x1 + s.manifold.x0) / 2} z={z} long={s.manifold.x0 - s.belt.x1} wide={0.8} along="x" />
        {/* The dispatch desk and its levers. */}
        <Block at={[desk.x, 0.42, desk.z]} size={[desk.w, 0.84, desk.d]} color="#6B4028" radius={0.07} />
        <Block at={[desk.x, 0.88, desk.z]} size={[desk.w + 0.1, 0.07, desk.d + 0.1]} color={LIGHT_OAK} radius={0.03} />
        <Block at={[desk.x, 0.92, desk.z]} size={[0.8, 0.01, 0.6]} color={OXBLOOD} />
        {[0.45, 0.6, 0.75].map((dx) => (
          <group key={dx} position={[desk.x + dx, 0.92, desk.z]}>
            <Cyl at={[0, 0.16, 0]} r={0.018} h={0.32} color={BRASS_LIGHT} turn={[-0.3, 0, 0]} sides={8} />
            <Ball at={[0, 0.31, -0.05]} r={0.045} color="#B4402A" />
          </group>
        ))}
        <DeskLamp at={[desk.x - 0.8, 0.92, desk.z]} />
        <PaperStack at={[desk.x - 0.35, 0.92, desk.z + 0.2]} n={4} />
        {[['SECTOR 01', 40.6], ['SECTOR 02', 43], ['URGENT', 48], ['REPORTS', 50.4]].map(([label, bz]) => (
          <group key={label}>
            <Block at={[-30.4, 0.28, bz as number]} size={[0.6, 0.55, 1]} color="#6B6660" radius={0.07} />
            <Sign text={label as string} at={[-30.08, 0.32, bz as number]} turn={PI / 2} size={[0.8, 0.18]} ground="#F4E8D0" ink="#2A1D14" />
          </group>
        ))}
        <Sign text="MAIN ROUTING · EVERY SECTOR CONNECTED" at={[x, 2.9, z - 1.76]} turn={PI} size={[2.6, 0.24]} />
      </Static>
      <Many bits={parcels} />
      {[0.4, 2.5, 4.6].map((a, i) => (
        <Steam key={a} at={[x + Math.cos(a) * 1.75, 5.1, z + Math.sin(a) * 1.75]} size={0.9} every={6} offset={i * 2} still={still} />
      ))}
      <Crowd
        still={still}
        people={[
          { x: -30.85, y: 0, z: 42.1, yaw: -PI / 2, look: 'sorter_m', pose: 'work' },
          { x: -30.85, y: 0, z: 45, yaw: -PI / 2, look: 'sorter_f', pose: 'work' },
          { x: -30.85, y: 0, z: 46.6, yaw: -PI / 2, look: 'sorter_m', pose: 'work' },
          { x: desk.x + 0.1, y: 0, z: s.dispatch.z1 + 0.3, yaw: PI, look: 'sorter_f', pose: 'work' },
        ]}
      />
      {Array.from({ length: 6 }, (_, i) => (
        <Loop key={i} from={[belt.x, 0.95, s.belt.z0 + 0.3]} to={[belt.x, 0.95, s.belt.z1 - 0.3]} seconds={16} offset={i / 6} still={still}>
          <Cyl at={[0, 0, 0]} r={0.15} h={0.55} color={BRASS_LIGHT} turn={[PI / 2, 0, 0]} />
          {[-0.22, 0.22].map((e) => (
            <Ring key={e} at={[0, 0, e]} r={0.155} tube={0.025} color={BRASS} />
          ))}
        </Loop>
      ))}
      <Spin at={[x, 5.55, z]} speed={0.4} still={still}>
        <Ring at={[0, 0, 0]} r={1.2} tube={0.04} color={AMBER_LIT} turn={[PI / 2, 0, 0]} glow={0.8} />
        <Ball at={[1.2, 0, 0]} r={0.12} color="#FFF0C4" glow={1} />
      </Spin>
      <Glow at={[x + 2, 3, z]} size={[4, 4]} strength={0.16} />
      {[
        [-31, 41],
        [-31, 49],
        [-21, 41],
        [-21, 48],
      ].map(([lx, lz]) => (
        <ConeLamp key={`${lx}-${lz}`} at={[lx, 4.6, lz]} drop={1.7} shaft={2.8} />
      ))}
    </group>
  );
}
