'use client';

// The Staff Canteen: a wall of automat doors, tufted booths, round tables, a
// counter with stools and urns, the notice board and the tube drop.

import { useMemo } from 'react';
import { Fan } from '../Ambient';
import { Ball, COCOA, CREAM, ConeLamp, Cyl, IRON, Many, Pipe, Ring, Shell, TERRACOTTA, type Bit } from '../kit';
import { BRASS, BRASS_LIGHT, Block, Glow, LIGHT_OAK, MANILA, OXBLOOD, PAPER, Sign, WALNUT } from '../parts';
import { Chair, Poster } from '../props';
import { Crowd, type Member } from '../Crowd';
import { Static } from '../Static';
import { Steam, Vend } from '../fx';
import { Counter, Lines, PI, mid, solids, type SpaceProps } from './common';

// Booth seats are 0.6 high and chairs 0.51. The counter is staffed from behind.
const DINERS: Member[] = [
  { x: -9.1, y: 0.6, z: 46.45, yaw: 0, look: 'diner_f', pose: 'eat' },
  { x: -8.3, y: 0.6, z: 48.15, yaw: Math.PI, look: 'diner_m', pose: 'sit' },
  { x: 9.1, y: 0.6, z: 46.45, yaw: 0, look: 'diner_m', pose: 'eat' },
  { x: 8.3, y: 0.6, z: 39.85, yaw: 0, look: 'diner_f', pose: 'sit' },
  { x: 8.6, y: 0.6, z: 41.55, yaw: Math.PI, look: 'diner_m', pose: 'eat' },
  { x: -3, y: 0.51, z: 41.18, yaw: 0, look: 'diner_m', pose: 'eat' },
  { x: 3, y: 0.51, z: 42.42, yaw: Math.PI, look: 'diner_f', pose: 'eat' },
  { x: -1.4, y: 0, z: 49.15, yaw: Math.PI, look: 'server', pose: 'work' },
  { x: 1.3, y: 0, z: 49.15, yaw: Math.PI, look: 'server', pose: 'idle_hold' },
];

export function Canteen({ still, onFloor }: SpaceProps) {
  const s = solids('canteen');
  const automat = useMemo(() => {
    const frames: Bit[] = [];
    const glass: Bit[] = [];
    const food: Bit[] = [];
    const knobs: Bit[] = [];
    for (let col = 0; col < 12; col += 1) {
      for (let row = 0; row < 4; row += 1) {
        const x = -4.4 + col * 0.8;
        const y = 1.15 + row * 0.55;
        frames.push({ at: [x, y, 49.86], size: [0.7, 0.48, 0.12], color: '#B8862A' });
        glass.push({ at: [x, y, 49.79], size: [0.6, 0.38, 0.02], color: '#FFE3A8' });
        const kind = (col * 5 + row * 3) % 4;
        food.push({ at: [x, y - 0.1, 49.77], size: kind === 0 ? [0.34, 0.12, 0.02] : kind === 1 ? [0.14, 0.18, 0.02] : [0.24, 0.24, 0.02], color: ['#B87333', '#F4E8D0', '#A8432A', '#C9962F'][kind] });
        knobs.push({ at: [x + 0.4, y, 49.78], size: [0.06, 0.1, 0.05], color: '#E0B45A' });
      }
    }
    return { frames, glass, food, knobs };
  }, []);
  return (
    <group>
      <Static>
        <Shell room="canteen" floor="#4A2E1E" wall="#6B4028" dado={TERRACOTTA} onFloor={onFloor} />
        {/* The automat wall. */}
        <Block at={[0, 2, 49.93]} size={[10.2, 2.7, 0.1]} color={WALNUT} />
        {[3.35, 3.55, 3.75].map((y) => (
          <Block key={y} at={[0, y, 49.88]} size={[10.6, 0.08, 0.12]} color={BRASS} />
        ))}
        <Sign text="THE CANTEEN · REFRESHMENTS & BREAKS" at={[0, 4.05, 49.86]} turn={PI} size={[7, 0.46]} />
        <Counter on={s.counter} height={0.95} top={CREAM} body={TERRACOTTA} />
        <Ring at={[0, 0.3, s.counter.z0 - 0.06]} r={0.01} tube={0.01} color={BRASS} />
        <Block at={[0, 0.25, s.counter.z0 - 0.08]} size={[7.2, 0.05, 0.05]} color={BRASS_LIGHT} />
        {/* Stools along the counter. */}
        {[-2.9, -1.7, -0.5, 0.7, 1.9, 3.1].map((x) => (
          <group key={x} position={[x, 0, s.counter.z0 - 0.45]}>
            <Cyl at={[0, 0.03, 0]} r={0.22} h={0.05} color={BRASS} />
            <Cyl at={[0, 0.33, 0]} r={0.04} h={0.62} color={BRASS_LIGHT} />
            <Cyl at={[0, 0.66, 0]} r={0.24} h={0.11} color={OXBLOOD} />
          </group>
        ))}
        {/* Urns, cups and a tray. */}
        {[2.2, 2.95].map((x) => (
          <group key={x} position={[x, 0.95, 48.3]}>
            <Cyl at={[0, 0.34, 0]} r={0.26} h={0.64} color={BRASS} />
            <Ball at={[0, 0.66, 0]} r={0.26} color={BRASS_LIGHT} squash={0.55} />
            <Ball at={[0, 0.83, 0]} r={0.06} color={IRON} />
            <Cyl at={[0, 0.16, -0.28]} r={0.025} h={0.12} color={IRON} turn={[PI / 2, 0, 0]} />
          </group>
        ))}
        {[-2.6, -1.1, 0.8].map((x) => (
          <group key={x} position={[x, 0.95, 48]}>
            <Cyl at={[0, 0.012, 0]} r={0.14} h={0.016} color={PAPER} />
            <Cyl at={[0, 0.075, 0]} r={0.065} h={0.11} color={PAPER} />
          </group>
        ))}
        {/* Booths: tufted backs and seats, a table between. */}
        {[s.boothWestNorth, s.boothWestSouth, s.boothEastNorth, s.boothEastSouth].map((r) => {
          const west = r.x0 < 0;
          const x = (r.x0 + r.x1) / 2;
          const z = (r.z0 + r.z1) / 2;
          return (
            <group key={`${r.x0}-${r.z0}`}>
              {[r.z0 + 0.2, r.z1 - 0.2].map((edge) => (
                <group key={edge}>
                  <Block at={[x, 0.3, edge]} size={[r.x1 - r.x0, 0.6, 0.42]} color={OXBLOOD} radius={0.16} />
                  {[0, 1, 2, 3, 4, 5].map((i) => (
                    <Block key={i} at={[r.x0 + 0.18 + i * 0.35, 1.02, edge + (edge < z ? -0.14 : 0.14)]} size={[0.33, 0.95, 0.24]} color="#7A3626" radius={0.11} />
                  ))}
                  <Block at={[x, 1.54, edge + (edge < z ? -0.14 : 0.14)]} size={[r.x1 - r.x0 + 0.06, 0.1, 0.28]} color={COCOA} />
                </group>
              ))}
              <Cyl at={[x, 0.4, z]} r={0.08} h={0.8} color={BRASS} />
              <Block at={[x, 0.82, z]} size={[1.7, 0.07, 0.8]} color={LIGHT_OAK} radius={0.035} />
              <Block at={[x + (west ? -0.55 : 0.55), 0.96, z]} size={[0.16, 0.2, 0.12]} color="#8C8A80" radius={0.03} />
              <Cyl at={[x + (west ? 0.2 : -0.2), 0.92, z + 0.1]} r={0.07} h={0.13} color={PAPER} />
            </group>
          );
        })}
        {/* Round tables. */}
        {[s.tableWest, s.tableEast].map((r) => {
          const t = mid(r);
          return (
            <group key={r.x0}>
              <Cyl at={[t.x, 0.03, t.z]} r={0.36} h={0.05} color={BRASS} />
              <Cyl at={[t.x, 0.4, t.z]} r={0.06} h={0.72} color={BRASS_LIGHT} />
              <Cyl at={[t.x, 0.79, t.z]} r={0.62} h={0.07} color={LIGHT_OAK} sides={32} />
              <Ring at={[t.x, 0.79, t.z]} r={0.62} tube={0.03} color={BRASS} turn={[PI / 2, 0, 0]} />
              <Block at={[t.x, 0.93, t.z]} size={[0.14, 0.2, 0.12]} color="#8C8A80" radius={0.03} />
              <Cyl at={[t.x + 0.25, 0.86, t.z + 0.15]} r={0.05} h={0.08} color={PAPER} />
              <Chair at={[t.x, 0, t.z - 0.62]} />
              <Chair at={[t.x, 0, t.z + 0.62]} turn={PI} />
            </group>
          );
        })}
        {/* The tube drop. */}
        <Pipe points={[[6.4, 4.5, 49.4], [6.4, 2.6, 49.4], [6.4, 1.6, 49.4]]} r={0.2} />
        {[3.4, 2.4].map((y) => (
          <Cyl key={y} at={[6.4, y, 49.4]} r={0.27} h={0.14} color={BRASS} />
        ))}
        <Block at={[6.4, 1.2, 49.45]} size={[0.66, 0.9, 0.6]} color={BRASS} radius={0.18} />
        <Block at={[6.4, 1.25, 49.14]} size={[0.26, 0.36, 0.02]} color={IRON} />
        <Cyl at={[6.4, 0.4, 49.45]} r={0.14} h={0.8} color={BRASS_LIGHT} />
        {/* The notice board's cork, and its posters. */}
        <Block at={[-9.95, 2.3, 44.9]} size={[0.06, 2, 3.6]} color="#B8864A" />
        <Poster at={[-9.9, 2.4, 45.8]} turn={PI / 2} head="TAKE YOUR" foot="MANDATORY BREAK" h={1.3} />
        <Poster at={[-9.9, 2.3, 46.9]} turn={PI / 2} head="UPTIME IS" foot="EVERYONE'S JOB" ground="#35506A" h={1} />
        {[0, 1, 2, 3].map((i) => (
          <Block key={i} at={[-9.9, 1.65 + (i % 2) * 0.3, 43.3 + i * 0.3]} size={[0.02, 0.3, 0.22]} color={i % 2 ? PAPER : MANILA} />
        ))}
      </Static>
      <Many bits={automat.frames} />
      <Many bits={automat.glass} />
      <Many bits={automat.food} />
      <Many bits={automat.knobs} />
      <Vend cells={automat.glass.map((g) => [g.at[0], g.at[1], g.at[2] - 0.03] as [number, number, number])} size={[0.6, 0.38]} still={still} />
      <Steam at={[6.4, 1.7, 49.05]} size={0.55} every={8} still={still} />
      <Steam at={[2.2, 1.9, 48.3]} size={0.3} rise={0.5} every={4} offset={1} still={still} />
      <Crowd people={DINERS} still={still} />
      <Lines title="NOTICE BOARD" lines={['Tea rota: whoever asked.', 'Quiz night: name that port.', 'Please rinse your own mug.']} at={[-9.9, 2.55, 43.9]} turn={PI / 2} size={[1.6, 1.1]} />
      <Glow at={[0, 2.2, 49.2]} size={[10, 3]} strength={0.16} />
      {[
        [-5, 43.5],
        [0, 45.5],
        [5, 43.5],
        [0, 40.5],
      ].map(([x, z]) => (
        <ConeLamp key={`${x}-${z}`} at={[x, 2.95, z]} drop={1.3} shaft={1.8} />
      ))}
      <Fan at={[8, 3.1, 38.1]} still={still} />
    </group>
  );
}
