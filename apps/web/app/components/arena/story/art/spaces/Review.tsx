'use client';

// The Review Board: a raised three-seat bench with its stairs, a great clock,
// two tall clocks, banked galleries, chain lamps and the speaker's stand.

import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { Fan } from '../Ambient';
import { Ball, COCOA, Cyl, IRON, Many, Rail, Ring, Shell, type Bit } from '../kit';
import { BRASS, BRASS_LIGHT, Block, Glow, LIGHT_OAK, OAK, OXBLOOD, PAPER, Sign, WALNUT } from '../parts';
import { Dial, PaperStack } from '../props';
import { Crowd, type Member } from '../Crowd';
import { Balance, DialBranches, Seal } from '../setpieces';
import { Static } from '../Static';
import { Flare } from '../fx';
import { ROOMS } from '../../storyLogic';
import { Lines, PI, mid, solids, type SpaceProps } from './common';


export function Review({ data, still, onFloor }: SpaceProps) {
  const s = solids('review');
  const y = ROOMS.review.level;
  const signed = data.cases.filter((c) => c.status === 'solved').map((c) => `${String(c.num).padStart(2, '0')}  ${c.title}  SIGNED`);
  const hands = useRef<THREE.Group>(null);
  useFrame(() => {
    const now = new Date();
    const [hour, minute] = hands.current?.children ?? [];
    if (hour) hour.rotation.z = -(((now.getHours() % 12) + now.getMinutes() / 60) / 12) * PI * 2;
    if (minute) minute.rotation.z = -(now.getMinutes() / 60) * PI * 2;
  });
  const galleries = [s.galleryWest, s.galleryEast];
  const audience = useMemo(() => {
    // Grey, navy, cream and brown: the Board in front, then the gallery.
    const looks = ['member_grey', 'member_navy', 'member_cream', 'member_brown'];
    const out: Member[] = [
      { x: 20, y: y + 1.75, z: -24, yaw: 0, look: 'member_navy', pose: 'sit' },
      { x: 22, y: y + 2, z: -24, yaw: 0, look: 'member_grey', pose: 'type' },
      { x: 24, y: y + 1.75, z: -24, yaw: 0, look: 'member_cream', pose: 'sit' },
    ];
    const banks = solids('review');
    for (const r of [banks.galleryWest, banks.galleryEast]) {
      const west = r.x0 < 22;
      for (const tier of [0, 1, 2]) {
        for (let z = r.z0 + 0.45; z < r.z1 - 0.3; z += 0.85) {
          if (Math.sin(z * 5 + tier * 3) < -0.55) continue;
          out.push({ x: (west ? r.x1 - 0.55 - tier * 0.55 : r.x0 + 0.55 + tier * 0.55), y: y + 0.32 + tier * 0.4, z, yaw: west ? PI / 2 : -PI / 2, look: looks[out.length % 4], pose: 'sit' });
        }
      }
    }
    return out;
  }, [y]);
  const inlay = useMemo(
    () => Array.from({ length: 40 }, (_, i): Bit => ({ at: [i < 20 ? 17.6 : 26.4, y + 0.012, -20.6 + (i % 20) * 0.45], size: [0.22, 0.012, 0.22], color: '#C9962F', turn: PI / 4 })),
    [y],
  );
  const lectern = mid(s.lectern);
  return (
    <group>
      <Static>
        <Shell room="review" floor="#4A2A16" wall="#4E2E1C" onFloor={onFloor} />
        <group position={[0, y, 0]}>
          {/* The raised bench and the steps before it. */}
          <Block at={[22, 0.7, -23.6]} size={[8, 1.4, 2]} color={WALNUT} radius={0.12} />
          <Block at={[22, 1.45, -22.7]} size={[6.4, 0.5, 0.3]} color="#6B4028" radius={0.08} />
          <Block at={[22, 1.72, -22.7]} size={[6.6, 0.09, 0.42]} color={BRASS} />
          {[-2.6, -1.3, 0, 1.3, 2.6].map((dx) => (
            <Block key={dx} at={[22 + dx, 0.7, -22.58]} size={[1, 0.95, 0.05]} color={COCOA} radius={0.04} />
          ))}
          {[0, 1, 2, 3, 4].map((i) => (
            <Block key={i} at={[22, 0.14 + i * 0.26, -21.75 - i * 0.18]} size={[2.2, 0.27, 0.2]} color={i % 2 ? LIGHT_OAK : OAK} />
          ))}
          <Rail from={[18.1, 1.4, -22.55]} to={[20.7, 1.4, -22.55]} />
          <Rail from={[23.3, 1.4, -22.55]} to={[25.9, 1.4, -22.55]} />
          {[20, 22, 24].map((x, i) => (
            <group key={x} position={[x, 0, -24.3]}>
              <Block at={[0, 2.15 + (i === 1 ? 0.25 : 0), 0]} size={[0.95, 1.5, 0.24]} color={OXBLOOD} radius={0.22} />
              <Ring at={[0, 2.9 + (i === 1 ? 0.25 : 0), 0]} r={0.3} tube={0.06} color={BRASS} arc={PI} />
              <Cyl at={[0.3, 1.85, 1.6]} r={0.07} top={0.04} h={0.16} color={BRASS_LIGHT} />
            </group>
          ))}
          {[19, 25].map((x) => (
            <group key={x}>
              <Cyl at={[x, 2, -22.7]} r={0.03} h={0.5} color={BRASS} />
              <Ball at={[x, 2.34, -22.7]} r={0.13} color="#FFEBC2" glow={1} />
            </group>
          ))}
          {/* Banked galleries. */}
          {galleries.map((r) => {
            const west = r.x0 < 22;
            const d = r.z1 - r.z0;
            const z = (r.z0 + r.z1) / 2;
            return (
              <group key={r.x0}>
                {[0, 1, 2].map((tier) => {
                  const x = west ? r.x1 - 0.55 - tier * 0.55 : r.x0 + 0.55 + tier * 0.55;
                  return (
                    <group key={tier}>
                      <Block at={[x, 0.16 + tier * 0.2, z]} size={[0.55, 0.32 + tier * 0.4, d]} color={tier % 2 ? '#6B4028' : WALNUT} />
                      <Block at={[x + (west ? -0.22 : 0.22), 0.85 + tier * 0.4, z]} size={[0.1, 0.55, d]} color={OXBLOOD} radius={0.05} />
                    </group>
                  );
                })}
                <Block at={[west ? r.x1 : r.x0, 0.5, z]} size={[0.16, 1, d + 0.2]} color="#6B4028" radius={0.05} />
                <Block at={[west ? r.x1 : r.x0, 1.03, z]} size={[0.24, 0.08, d + 0.3]} color={BRASS} />
              </group>
            );
          })}
          {/* The speaker's stand. */}
          <Block at={[lectern.x, 0.55, lectern.z]} size={[lectern.w, 1.1, lectern.d - 0.15]} color="#6B4028" radius={0.1} />
          <Block at={[lectern.x, 1.13, lectern.z]} size={[lectern.w + 0.1, 0.07, lectern.d]} color={LIGHT_OAK} radius={0.03} />
          <PaperStack at={[lectern.x - 0.25, 1.17, lectern.z]} n={3} />
          <Cyl at={[lectern.x + 0.3, 1.35, lectern.z]} r={0.015} h={0.38} color={BRASS} sides={6} />
          <Ball at={[lectern.x + 0.3, 1.57, lectern.z]} r={0.06} color={IRON} />
          {/* The great clock. */}
          <Cyl at={[22, 4.35, -25.86]} r={1.4} h={0.14} color={BRASS} turn={[PI / 2, 0, 0]} sides={48} />
          <Cyl at={[22, 4.35, -25.77]} r={1.2} h={0.06} color={PAPER} turn={[PI / 2, 0, 0]} sides={48} />
          <Ring at={[22, 4.35, -25.73]} r={1.28} tube={0.07} color={BRASS_LIGHT} />
          <Ring at={[22, 4.35, -25.73]} r={0.62} tube={0.018} color={BRASS} />
          {Array.from({ length: 12 }, (_, i) => (
            <group key={i} position={[22, 4.35, -25.72]} rotation={[0, 0, (i * PI) / 6]}>
              <Block at={[0, 1.02, 0]} size={[0.06, 0.2, 0.02]} color={IRON} />
            </group>
          ))}
          <Sign text="REVIEW BOARD · SOLVED CASES ARE SIGNED OFF HERE" at={[22, 6.15, -25.9]} size={[6.4, 0.38]} />
          <Seal at={[18.6, 3.2, -25.86]} r={0.72} />
          <Seal at={[25.4, 3.2, -25.86]} r={0.72} />
          {[19.3, 24.7].map((x) => (
            <Balance key={x} at={[x, 1.76, -22.7]} />
          ))}
          {/* Two tall clocks. */}
          {[16.4, 27.6].map((x) => (
            <group key={x} position={[x, 0, -25.6]}>
              <Block at={[0, 1.4, 0]} size={[0.75, 2.8, 0.45]} color="#6B4028" radius={0.1} />
              <Dial at={[0, 2.35, 0.24]} r={0.25} seed={x} />
              <Block at={[0, 1.1, 0.23]} size={[0.38, 1.1, 0.02]} color={IRON} />
              <Ball at={[0, 0.85, 0.26]} r={0.13} color={BRASS_LIGHT} squash={1} />
              <Ring at={[0, 2.8, 0]} r={0.36} tube={0.06} color={BRASS} arc={PI} />
            </group>
          ))}
          {/* Chain lamps. */}
          {[
            [17.5, -20],
            [26.5, -20],
            [19, -14.5],
            [25, -14.5],
          ].map(([x, z]) => (
            <group key={`${x}-${z}`} position={[x, 4.3, z]}>
              <Cyl at={[0, 1.25, 0]} r={0.02} h={1.4} color={BRASS} sides={6} />
              {[-0.4, 0.4].map((dx) => (
                <group key={dx} position={[dx / 2, 0.45, 0]} rotation={[0, 0, dx * 1.4]}>
                  <Cyl at={[0, 0, 0]} r={0.012} h={0.75} color={BRASS} sides={6} />
                </group>
              ))}
              <Ring at={[0, 0.14, 0]} r={0.55} tube={0.05} color={BRASS} turn={[PI / 2, 0, 0]} />
              <Cyl at={[0, -0.05, 0]} r={0.14} top={0.52} h={0.36} color="#FFE3A0" glow={1} sides={8} />
            </group>
          ))}
          <Block at={[22, 0.008, -17.6]} size={[9, 0.012, 0.07]} color={BRASS} />
          <Block at={[22, 0.008, -20.9]} size={[9, 0.012, 0.07]} color={BRASS} />
          <Block at={[22, 5.9, -19]} size={[15.8, 0.18, 0.3]} color={COCOA} />
        </group>
      </Static>
      <Many bits={inlay} />
      <Flare at={[22, y + 4.35, -25.6]} r={1.25} still={still} />
      <DialBranches at={[22, y + 4.35, -25.68]} r={1.15} />
      <Crowd people={audience} still={still} />
      <group ref={hands} position={[22, y + 4.35, -25.66]} userData={{ dynamic: true }}>
        {[0.62, 0.95].map((long, i) => (
          <group key={long}>
            <mesh position={[0, long / 2 - 0.08, i * 0.02]}>
              <boxGeometry args={[i ? 0.06 : 0.1, long, 0.02]} />
              <meshBasicMaterial color={IRON} />
            </mesh>
          </group>
        ))}
      </group>
      <Lines title="SIGNED OFF" lines={signed.length ? signed.slice(0, 8) : ['No case has come up yet.', 'Solve one and it is read here.']} at={[29.93, y + 2.6, -20]} turn={-PI / 2} size={[2.6, 1.8]} />
      {[
        [17.5, -20],
        [26.5, -20],
      ].map(([x, z]) => (
        <Glow key={x} at={[x, y + 4.2, z]} size={[2.4, 1.6]} strength={0.3} />
      ))}
      <Fan at={[15, y + 3.6, -25.8]} still={still} />
    </group>
  );
}
