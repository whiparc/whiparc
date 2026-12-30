'use client';

// Briefing Theater: a curtained stage, a curved screen showing your cases as a
// map of the network, stacked televisions, tape reels, rows of seats and two
// projectors throwing light over them.

import { useMemo } from 'react';
import * as THREE from 'three';
import { Papers } from '../Ambient';
import { Ball, COCOA, Cyl, IRON, Many, Ring, Shell, Spin, TERRACOTTA, type Bit } from '../kit';
import { BRASS, BRASS_LIGHT, Block, Glow, LIGHT_OAK, OAK, WALNUT } from '../parts';
import { Crt, Poster, ScreenBank } from '../props';
import { Crowd, type Member } from '../Crowd';
import { BranchScreen } from '../setpieces';
import { Static } from '../Static';

import { Counter, Lines, PI, mark, mid, solids, type SpaceProps } from './common';

// A few already in for the briefing.
const AUDIENCE: Member[] = (
  [
    [19, 1.94, 'clerk_f'],
    [19, 3.14, 'operator_m'],
    [19, 8.94, 'clerk_m'],
    [16.2, 4.34, 'sorter_f'],
    [16.2, 9.54, 'member_grey'],
  ] as const
).map(([x, z, look]) => ({ x: x + (z - 6) * (z - 6) * 0.018, y: 0.53, z, yaw: Math.PI / 2, look, pose: 'sit' }));

export function Theater({ data, still, onFloor }: SpaceProps) {
  const s = solids('theater');
  const stage = mid(s.stage);
  const lines = data.cases.map((c) => `${mark[c.status]} ${String(c.num).padStart(2, '0')}  ${c.status === 'locked' ? 'Sealed case' : c.title}`);
  const seats = useMemo(() => {
    const backs: Bit[] = [];
    const pads: Bit[] = [];
    const arms: Bit[] = [];
    const rows = solids('theater');
    for (const r of [rows.seatsFront, rows.seatsFrontSouth, rows.seatsBack, rows.seatsBackSouth]) {
      const x = (r.x0 + r.x1) / 2;
      for (let z = r.z0 + 0.34; z < r.z1 - 0.2; z += 0.6) {
        // The rows bow round the stage.
        const bow = ((z - 6) * (z - 6)) * 0.018;
        backs.push({ at: [x - 0.3 + bow, 0.78, z], size: [0.14, 0.72, 0.5], color: '#6B3326' });
        pads.push({ at: [x + 0.02 + bow, 0.46, z], size: [0.55, 0.14, 0.48], color: '#5E2A22' });
        arms.push({ at: [x - 0.05 + bow, 0.62, z - 0.29], size: [0.55, 0.07, 0.07], color: '#7A5638' });
        arms.push({ at: [x - 0.05 + bow, 0.3, z - 0.29], size: [0.42, 0.6, 0.05], color: '#4A2E1E' });
      }
    }
    return [...backs, ...pads, ...arms];
  }, []);
  return (
    <group>
      <Static>
        <Shell room="theater" floor="#3A2016" wall="#4A2A22" onFloor={onFloor} />
        {/* The stage, its steps and footlights. */}
        <Block at={[stage.x, 0.22, stage.z]} size={[stage.w, 0.44, stage.d]} color={LIGHT_OAK} radius={0.06} />
        <Block at={[s.stage.x0 - 0.02, 0.4, stage.z]} size={[0.1, 0.12, stage.d]} color={BRASS} />
        {Array.from({ length: 11 }, (_, i) => (
          <Ball key={i} at={[s.stage.x0 + 0.02, 0.22, s.stage.z0 + 0.5 + i * 0.86]} r={0.06} color="#FFEBC2" glow={1} />
        ))}
        {/* Curtains drawn back to either side. */}
        {[s.stage.z0 + 0.35, s.stage.z1 - 0.35].map((z) => (
          <group key={z}>
            {[-0.24, -0.08, 0.08, 0.24].map((dz) => (
              <Cyl key={dz} at={[28.55, 2.75, z + dz]} r={0.13} top={0.17} h={4.6} color={dz % 0.16 === 0 ? '#7A2A1E' : '#8A3222'} />
            ))}
            <Ring at={[28.4, 1.8, z]} r={0.34} tube={0.05} color={BRASS} turn={[PI / 2, 0, 0]} />
          </group>
        ))}
        <Block at={[28.6, 5.2, stage.z]} size={[0.5, 0.55, stage.d]} color="#7A2A1E" radius={0.2} />
        <Block at={[28.4, 4.9, stage.z]} size={[0.14, 0.14, stage.d]} color={BRASS} />
        {/* The screen. */}
        <Block at={[28.9, 2.55, stage.z]} size={[0.2, 3.9, 6.6]} color={LIGHT_OAK} radius={0.18} />
        <Block at={[28.76, 2.55, stage.z]} size={[0.08, 3.6, 6.3]} color="#1E1610" radius={0.14} />
        {/* Stacks of televisions either side of the screen. */}
        {[s.stage.z0 + 1.15, s.stage.z1 - 1.15].flatMap((z) =>
          [0.95, 1.9, 2.85].map((y, i) => <Crt key={`${z}-${y}`} at={[28.45, y, z]} w={1.05} turn={-PI / 2 + (i - 1) * 0.06} color={i === 1 ? '#6B3B26' : '#A8793A'} lit />),
        )}
        {/* Console and tape reels under the screen. */}
        <Block at={[27.9, 0.85, 6.9]} size={[0.7, 0.82, 2.4]} color="#7A5030" radius={0.1} />
        <ScreenBank at={[27.53, 1.02, 6.9]} turn={-PI / 2} size={[2, 0.28]} cols={4} rows={1} seed={9} />
        <Block at={[27.9, 1.05, 4.7]} size={[0.6, 1.2, 1]} color={WALNUT} radius={0.08} />
        {/* The podium. */}
        <Block at={[26.6, 0.95, 5]} size={[0.42, 1.05, 0.62]} color={TERRACOTTA} radius={0.1} />
        <Block at={[26.56, 1.5, 5]} size={[0.56, 0.08, 0.76]} color={LIGHT_OAK} radius={0.03} />
        <Cyl at={[26.5, 1.72, 5]} r={0.012} h={0.4} color={IRON} turn={[0, 0, 0.5]} sides={6} />
        <Ball at={[26.4, 1.9, 5]} r={0.055} color={IRON} />
        {/* Speakers, wall lamps and padded panels. */}
        {[-0.8, 12.8].map((z) => (
          <group key={z}>
            <Block at={[25.2, 4, z]} size={[0.8, 1.2, 0.35]} color={WALNUT} radius={0.08} />
            {[3.7, 4.3].map((y) => (
              <Cyl key={y} at={[25.2, y, z + (z < 6 ? 0.19 : -0.19)]} r={0.22} h={0.05} color={IRON} turn={[PI / 2, 0, 0]} />
            ))}
            {[15.2, 18.6, 22].map((x) => (
              <group key={x}>
                <Cyl at={[x, 2.6, z]} r={0.14} h={0.62} color="#FFE3A0" glow={1} />
                <Ring at={[x, 2.93, z]} r={0.15} tube={0.03} color={BRASS} turn={[PI / 2, 0, 0]} />
                <Ring at={[x, 2.27, z]} r={0.15} tube={0.03} color={BRASS} turn={[PI / 2, 0, 0]} />
              </group>
            ))}
          </group>
        ))}
        {/* Projector booth on the back wall. */}
        {[3.2, 8.8].map((z) => (
          <group key={z} position={[13.5, 4.3, z]}>
            <Block at={[0, -0.45, 0]} size={[0.9, 0.14, 1.2]} color={OAK} />
            <Block at={[0, -0.1, 0]} size={[0.8, 0.5, 0.42]} color={IRON} radius={0.1} />
            <Cyl at={[0.5, -0.1, 0]} r={0.14} h={0.3} color={BRASS} turn={[0, 0, PI / 2]} />
            <Ball at={[0.66, -0.1, 0]} r={0.1} color="#FFF2C8" glow={1} />
          </group>
        ))}
        <Counter on={s.mapTable} height={0.85} top="#2A1D14" />
        {data.cases.map((c, i) => (
          <Cyl key={c.num} at={[23.3 + (i % 4) * 0.36, 0.92, 5.5 + Math.floor(i / 4) * 0.36]} r={0.06} h={0.12} color={c.status === 'solved' ? BRASS_LIGHT : c.status === 'current' ? '#D9531E' : '#4A3222'} />
        ))}
        {/* Brass lines round the floor, bowed like the rows. */}
        {[4.6, 7.8].map((r) => (
          <Ring key={r} at={[25.6, 0.014, 6]} r={r} tube={0.035} color={BRASS} turn={[PI / 2, 0, PI * 0.72]} arc={PI * 0.56} />
        ))}
        <Block at={[14.4, 3.45, 6]} size={[2.6, 0.2, 14]} color={COCOA} />
      </Static>
      {/* The screen: your cases as branches off the main line. */}
      <BranchScreen at={[28.7, 2.55, stage.z]} turn={-PI / 2} size={[6.1, 3.43]} title="SECTOR 01 · MISSION BRIEFING" states={data.cases.map((c) => c.status)} />
      <Many bits={seats} />
      <Crowd people={AUDIENCE} still={still} />
      {[3.2, 8.8].map((z) => (
        <group key={z}>
          {[4.5, 3.9].map((y, i) => (
            <Spin key={y} at={[13.5, y, z + (i ? 0.26 : -0.02)]} axis="z" speed={1.6} still={still}>
              <Ring at={[0, 0, 0]} r={0.26} tube={0.04} color={IRON} />
              {[0, 1, 2].map((k) => (
                <group key={k} rotation={[0, 0, (k * PI) / 3]}>
                  <Block at={[0, 0, 0]} size={[0.5, 0.05, 0.03]} color={BRASS} />
                </group>
              ))}
            </Spin>
          ))}
          {/* The beam of light. */}
          <mesh position={[21.4, 3.45, (z + 6) / 2]} rotation={[0, Math.atan2(6 - z, 15) * -1, PI / 2 - 0.09]} raycast={() => null} userData={{ dynamic: true }}>
            <cylinderGeometry args={[1.25, 0.08, 15, 20, 1, true]} />
            <meshBasicMaterial color="#FFDFA0" transparent opacity={0.04} depthWrite={false} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} />
          </mesh>
        </group>
      ))}
      <Lines title="CASES ON FILE" lines={lines} at={[17, 2.6, -0.93]} turn={0} size={[2.2, 2.2]} pixels={[768, 768]} />
      <Lines title="THE STORY SO FAR" lines={['The building keeps the world running.', 'Each sector is one system.', 'When one breaks, a file drops.', 'Chapter 1: the network wing.', 'Chapter 2: sealed.']} at={[17, 2.4, 12.93]} turn={PI} size={[2.8, 1.65]} pixels={[768, 448]} />
      <Poster at={[20.2, 2.2, -0.93]} head="PROTECT" foot="YOUR UPTIME" />
      <Poster at={[23.6, 2.2, -0.93]} head="TEST THE" foot="RESTORE" ground="#35506A" />
      <Poster at={[24.8, 2.2, 12.93]} turn={PI} head="ROLL BACK" foot="NO SHAME" ground="#8A6A2E" />
      <Papers at={[23.8, 0.9, 6.4]} turn={-0.5} still={still} />
      <Glow at={[28.2, 2.6, stage.z]} size={[7, 4.5]} strength={0.16} />
      <Glow at={[27, 0.6, stage.z]} size={[5, 2]} strength={0.14} />
      {[18, 23].map((x) => (
        <group key={x} position={[x, 5.92, 6]}>
          <Cyl at={[0, 0, 0]} r={0.6} h={0.08} color="#FFD591" glow={0.8} />
          <Ring at={[0, -0.04, 0]} r={0.64} tube={0.06} color={BRASS} turn={[PI / 2, 0, 0]} />
        </group>
      ))}
    </group>
  );
}
