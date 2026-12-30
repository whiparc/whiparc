'use client';

// Transit Hall: a vaulted roof with skylights, trams on overhead rails, the
// departures board, lit Sector Gates, the capsule train, turnstiles and a kiosk.

import { useMemo } from 'react';
import { Fan } from '../Ambient';
import { AMBER_LIT, ConeLamp, Cyl, IRON, Loop, Many, Ring, Shell, TERRACOTTA, type Bit } from '../kit';
import { BRASS, BRASS_LIGHT, Block, Glow, LIGHT_OAK, OAK, OXBLOOD, Sign, WALNUT } from '../parts';
import { Balcony, Dial, PaperStack, Suitcase, Swirl } from '../props';
import { Crowd, type Member } from '../Crowd';
import { Static } from '../Static';
import { streakBoard } from '../textures';
import { MONO } from '../parts';
import type { Vec3 } from '../../storyLogic';
import { Board, Counter, Lines, PI, mid, solids, type SpaceProps } from './common';

/** A boxy tram with lit windows, its roof hanger on top. */
function Tram() {
  return (
    <group>
      <Block at={[0, 0, 0]} size={[2.3, 1.05, 1.15]} color="#7A3B26" radius={0.3} />
      <Block at={[0, 0.16, 0]} size={[2.34, 0.42, 1.19]} color={BRASS} radius={0.08} />
      {[-0.75, -0.25, 0.25, 0.75].map((x) => (
        <Block key={x} at={[x, 0.16, 0]} size={[0.38, 0.32, 1.22]} color="#FFD27A" glow={0.8} radius={0.05} />
      ))}
      <Block at={[0, 0.6, 0]} size={[2, 0.16, 0.9]} color={BRASS_LIGHT} radius={0.08} />
      <Cyl at={[0, 0.86, 0]} r={0.04} h={0.42} color={IRON} />
      <Cyl at={[0, 1.08, 0]} r={0.12} h={0.3} color={IRON} turn={[PI / 2, 0, 0]} />
    </group>
  );
}

const GATES: Array<[number, string, boolean]> = [
  [-8.6, 'SECTOR GATE 01', true],
  [-4.2, 'SECTOR GATE 02', false],
  [4.2, 'SECTOR GATE 03', false],
];

// Waiting on the benches, and the attendant by the turnstiles.
const PASSENGERS: Member[] = [
  { x: -5.8, y: 0.48, z: 30.45, yaw: PI, look: 'traveller_m', pose: 'sit' },
  { x: 4, y: 0.48, z: 30.45, yaw: PI, look: 'traveller_f', pose: 'sit' },
  { x: 5, y: 0.48, z: 30.45, yaw: PI, look: 'traveller_m', pose: 'sit' },
  { x: 8.7, y: 0, z: 22.1, yaw: -PI / 3, look: 'attendant', pose: 'idle' },
];

export function Transit({ data, still, onFloor }: SpaceProps) {
  const s = solids('transit');
  const { current, best, week } = data.streak;
  const key = `${current}|${best}|${week.join()}|${data.activity.join()}`;
  const streak = useMemo(
    () => streakBoard(current, best, week, data.activity, MONO),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for all four
    [key],
  );
  const scorers =
    data.scorers === null ? ['Fetching the board...'] : data.scorers.length === 0 ? ['Nobody is on the board yet.', 'It could be you.'] : data.scorers.map((r) => `${r.rank}. ${r.handle.padEnd(16)} ${r.points}`);
  const gate = mid(s.turnstile);
  const train = mid(s.train);
  const kiosk = mid(s.kiosk);
  // Rail bed in front of the train.
  const sleepers = useMemo(() => Array.from({ length: 24 }, (_, i): Bit => ({ at: [4.4 + i * 0.4, 0.015, 21.1], size: [0.18, 0.03, 0.9], color: '#4A3222' })), []);
  return (
    <group>
      <Static>
        <Shell room="transit" floor="#5A4632" wall="#7A4E32" dado={TERRACOTTA} onFloor={onFloor} />
        {/* The vault: ribs springing over the hall, skylights between them. */}
        {[-13.4, -8, -2.7, 2.7, 8, 13.4].map((x) => (
          <group key={x} position={[x, 5.2, 27]} rotation={[0, PI / 2, 0]} scale={[1, 0.34, 1]}>
            <Ring at={[0, 0, 0]} r={7.9} tube={0.14} color={BRASS} arc={PI} />
          </group>
        ))}
        {[-10.7, -5.35, 0, 5.35, 10.7].map((x) => (
          <group key={x}>
            <Block at={[x, 7.94, 27]} size={[3.4, 0.05, 8.5]} color="#FFDFAE" glow={0.75} />
            {[-3, -1, 1, 3].map((dz) => (
              <Block key={dz} at={[x, 7.88, 27 + dz]} size={[3.6, 0.09, 0.11]} color={BRASS} />
            ))}
            <Block at={[x, 7.87, 27]} size={[0.11, 0.09, 8.7]} color={BRASS} />
          </group>
        ))}
        {/* Upper walk along both long walls. */}
        <Balcony from={[-14, 35]} to={[14, 35]} y={3.5} side={-1} />
        <Balcony from={[-14, 19]} to={[14, 19]} y={3.5} side={1} depth={0.9} />
        {/* Rails the trams hang from. */}
        {[23.6, 29.6].map((z) => (
          <group key={z}>
            <Block at={[0, 7.05, z]} size={[27.8, 0.18, 0.16]} color={IRON} />
            <Block at={[0, 6.93, z]} size={[27.8, 0.06, 0.24]} color={BRASS} />
          </group>
        ))}
        {/* The departures board, hung from the roof. */}
        <group position={[0, 5.4, 33.6]}>
          {[-3, 3].map((x) => (
            <Cyl key={x} at={[x, 1.8, 0]} r={0.035} h={1.6} color={IRON} />
          ))}
          <Block at={[0, 0, 0]} size={[8.2, 2.3, 0.2]} color={BRASS} radius={0.08} />
          <Block at={[0, 0, -0.11]} size={[7.9, 2.04, 0.02]} color="#201610" />
        </group>
        {/* Sector Gates: lit arches. */}
        {GATES.map(([x, label, open]) => (
          <group key={x} position={[x, 0, 34.92]}>
            <Block at={[0, 1.15, 0]} size={[1.9, 2.3, 0.1]} color={WALNUT} radius={0.05} />
            <Ring at={[0, 2.25, -0.1]} r={0.95} tube={0.14} color={BRASS} arc={PI} />
            <Ring at={[0, 2.25, -0.16]} r={0.8} tube={0.035} color={AMBER_LIT} arc={PI} glow={open ? 1 : 0.15} />
            {[-0.95, 0.95].map((px) => (
              <group key={px}>
                <Block at={[px, 1.15, -0.1]} size={[0.26, 2.3, 0.24]} color={BRASS} radius={0.06} />
                <Block at={[px, 1.15, -0.24]} size={[0.11, 0.22, 0.02]} color={open ? '#6FBF8B' : '#8C3A2A'} glow={0.9} />
              </group>
            ))}
            {!open && <Block at={[0, 1.15, -0.1]} size={[1.6, 2.2, 0.06]} color={IRON} />}
            <Sign text={label} at={[0, 3.42, -0.22]} turn={PI} size={[1.9, 0.28]} />
          </group>
        ))}
        {/* Dial clocks over the balcony doors. */}
        {[-11.5, 11.5].map((x) => (
          <group key={x}>
            <Block at={[x, 4.7, 34.95]} size={[1.5, 2.1, 0.08]} color={WALNUT} radius={0.05} />
            <Dial at={[x, 6.1, 34.88]} r={0.45} turn={PI} seed={x} />
          </group>
        ))}
        {/* The kiosk, its little screen and a heap of forms. */}
        <Counter on={s.kiosk} height={1.02} top={LIGHT_OAK} body={TERRACOTTA} />
        <Ring at={[kiosk.x, 0.55, kiosk.z]} r={1.25} tube={0.05} color={BRASS} turn={[PI / 2, 0, 0]} />
        <Block at={[kiosk.x + 0.7, 1.3, kiosk.z + 0.5]} size={[0.5, 0.4, 0.3]} color={IRON} radius={0.06} />
        <PaperStack at={[kiosk.x - 0.6, 1.02, kiosk.z + 0.4]} />
        {[s.benchWest, s.benchEast].map((r) => (
          <group key={r.x0}>
            <Block at={[(r.x0 + r.x1) / 2, 0.42, (r.z0 + r.z1) / 2]} size={[r.x1 - r.x0, 0.12, 0.7]} color={LIGHT_OAK} radius={0.05} />
            <Block at={[(r.x0 + r.x1) / 2, 0.82, r.z1 - 0.1]} size={[r.x1 - r.x0, 0.5, 0.12]} color={OAK} radius={0.05} />
            {[r.x0 + 0.2, r.x1 - 0.2].map((x) => (
              <Block key={x} at={[x, 0.2, (r.z0 + r.z1) / 2]} size={[0.12, 0.4, 0.6]} color={IRON} />
            ))}
          </group>
        ))}
        {/* The turnstile you stamp at, and two beside it that are for show. */}
        <Block at={[gate.x, 0.55, gate.z]} size={[0.55, 1.1, 0.8]} color={BRASS} radius={0.2} />
        <Cyl at={[gate.x, 1.16, gate.z]} r={0.14} h={0.1} color={OXBLOOD} />
        <Sign text="STAMP PASS" at={[gate.x, 0.75, s.turnstile.z0 - 0.01]} turn={PI} size={[0.5, 0.13]} />
        {[1.3, 2.6].map((dx) => (
          <group key={dx} position={[gate.x + dx, 0, gate.z]}>
            <Block at={[0, 0.5, 0]} size={[0.4, 1, 0.7]} color="#A8793A" radius={0.14} />
            {[-0.35, 0.35].map((a) => (
              <Cyl key={a} at={[-0.45, 0.82, a * 0.5]} r={0.028} h={0.7} color={BRASS_LIGHT} turn={[a, 0, PI / 2]} sides={8} />
            ))}
            <Block at={[0, 0.7, -0.36]} size={[0.14, 0.16, 0.02]} color="#6FBF8B" glow={0.9} />
          </group>
        ))}
        {/* The capsule train at the platform. */}
        <group position={[train.x, 0, train.z - 0.1]}>
          {[-3.05, 0, 3.05].map((x) => (
            <group key={x} position={[x, 0, 0]}>
              <Cyl at={[0, 0.95, 0]} r={0.72} h={2.9} color="#7A3B26" turn={[0, 0, PI / 2]} sides={24} />
              {[-1.45, 1.45].map((end) => (
                <Ring key={end} at={[end, 0.95, 0]} r={0.72} tube={0.08} color={BRASS} turn={[0, PI / 2, 0]} />
              ))}
              {[-0.9, -0.3, 0.3, 0.9].map((w) => (
                <Block key={w} at={[w, 1.15, 0.68]} size={[0.42, 0.42, 0.1]} color="#FFD27A" glow={0.75} radius={0.1} />
              ))}
              <Block at={[0, 0.72, 0.71]} size={[2.8, 0.07, 0.06]} color={BRASS} />
            </group>
          ))}
          <Block at={[0, 0.16, 0]} size={[9.1, 0.22, 1]} color={IRON} />
        </group>
        {/* The platform's rail fence, with a gap at the train door. */}
        {[0, 1, 2, 3].map((i) => (
          <group key={i} position={[5 + i * 1.5, 0, 21.75]}>
            <Cyl at={[0, 0.45, 0]} r={0.045} h={0.9} color={BRASS} />
            <Cyl at={[0.6, 0.88, 0]} r={0.035} h={1.2} color={BRASS_LIGHT} turn={[0, 0, PI / 2]} sides={8} />
          </group>
        ))}
        <Suitcase at={[-9.2, 0.15, 30.6]} turn={0.4} />
        <Suitcase at={[2.4, 0.15, 30.7]} turn={-0.3} color="#35506A" />
      </Static>
      <Many bits={sleepers} />
      <Crowd people={PASSENGERS} still={still} />
      {['DEPARTURES', 'SECTOR 01 · BOARDING', 'SECTOR 02 · SEALED', 'SECTOR 03 · SEALED'].map((text, i) => (
        <Sign key={text} text={text} at={[0, 6.12 - i * 0.46, 33.46]} turn={PI} size={[7.4, 0.42]} ink={i === 0 ? '#FFCF4A' : i === 1 ? '#FFB08A' : '#8C7560'} ground="#201610" edge="#201610" />
      ))}
      <Swirl at={[-8.6, 1.15, 34.83]} turn={PI} w={1.62} h={2.26} />
      <Board at={[-7.2, 1.75, 22.6]} turn={0} size={[1.5, 1]} map={streak} />
      <mesh position={[kiosk.x + 0.9, 1.35, kiosk.z]}>
        <coneGeometry args={[0.13, 0.46, 10]} />
        <meshBasicMaterial color={current > 0 ? '#FF9A3D' : '#3B2A1E'} toneMapped={false} />
      </mesh>
      <Lines title="TOP SCORERS · THIS SEASON" lines={scorers} at={[-13.88, 2.4, 22.4]} turn={PI / 2} size={[3, 1.75]} pixels={[768, 448]} />
      {[
        [23.6, 24, 0],
        [29.6, 30, 0.55],
        [23.6, 24, 0.5],
      ].map(([z, seconds, offset], i) => (
        <Loop key={i} from={[i === 1 ? 12.4 : -12.4, 5.85, z]} to={[i === 1 ? -12.4 : 12.4, 5.85, z]} seconds={seconds} offset={offset} still={still}>
          <Tram />
        </Loop>
      ))}
      {[
        [-9, 24.5],
        [0, 27],
        [9, 27],
      ].map(([x, z]) => (
        <ConeLamp key={x} at={[x, 4.6, z] as Vec3} drop={2.9} shaft={2.8} />
      ))}
      <Glow at={[-8.6, 1.4, 34]} size={[3.4, 3.8]} strength={0.45} />
      <Fan at={[-12.5, 3, 19.1]} still={still} />
    </group>
  );
}
