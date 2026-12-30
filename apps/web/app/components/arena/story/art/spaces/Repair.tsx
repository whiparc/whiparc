'use client';

// The Repair Shop: timber trusses, chain hoists, tilted drafting boards, loaded
// benches, a tool wall, ducting and brass pipe.

import { useMemo } from 'react';
import * as THREE from 'three';
import { Fan } from '../Ambient';
import { AMBER_LIT, Ball, ConeLamp, Cyl, IRON, Many, Pipe, Ring, Shell, Spin, type Bit } from '../kit';
import { BRASS, BRASS_LIGHT, Block, Glow, LIGHT_OAK, OAK, PAPER, Sign, WALNUT } from '../parts';
import { DeskLamp, PaperStack } from '../props';
import { Crowd } from '../Crowd';
import { Static } from '../Static';
import { Steam } from '../fx';
import type { Rect, Vec3 } from '../../storyLogic';
import { PI, mid, solids, type SpaceProps } from './common';

function blueprint() {
  const c = document.createElement('canvas');
  c.width = 384;
  c.height = 240;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = '#EFE2C4';
    g.fillRect(0, 0, 384, 240);
    g.strokeStyle = '#7A6248';
    g.lineWidth = 2;
    g.strokeRect(10, 10, 364, 220);
    for (const [x, y, r] of [[110, 100, 44], [110, 100, 20], [280, 80, 30]]) {
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.stroke();
    }
    g.strokeRect(190, 130, 130, 60);
    g.strokeRect(40, 160, 90, 40);
    g.beginPath();
    g.moveTo(154, 100);
    g.lineTo(250, 80);
    g.lineTo(250, 130);
    g.stroke();
    for (let i = 0; i < 9; i += 1) g.fillRect(200, 140 + i * 5, 40 + ((i * 37) % 60), 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A workbench with a shelf under it and the things being mended on top. */
function Bench({ on, tubes = false }: { on: Rect; tubes?: boolean }) {
  const b = mid(on);
  return (
    <group position={[b.x, 0, b.z]}>
      <Block at={[0, 0.86, 0]} size={[b.w, 0.1, b.d]} color={LIGHT_OAK} radius={0.03} />
      <Block at={[0, 0.8, 0]} size={[b.w + 0.06, 0.05, b.d + 0.06]} color="#6B6660" />
      <Block at={[0, 0.28, 0]} size={[b.w - 0.2, 0.06, b.d - 0.2]} color={OAK} />
      {[-b.w / 2 + 0.1, b.w / 2 - 0.1].flatMap((x) => [-b.d / 2 + 0.1, b.d / 2 - 0.1].map((z) => <Block key={`${x}${z}`} at={[x, 0.42, z]} size={[0.12, 0.84, 0.12]} color={WALNUT} />))}
      {[-0.3, 0.25].map((k) => (
        <Block key={k} at={[k * b.w, 0.45, 0]} size={[0.55, 0.3, 0.45]} color={k < 0 ? '#6B6660' : '#8A4A2C'} radius={0.05} />
      ))}
      {/* A meter, a vice and a coil of cable. */}
      <Block at={[b.w * 0.28, 1.1, -b.d * 0.15]} size={[0.55, 0.36, 0.3]} color="#7A7A6A" radius={0.06} />
      <Block at={[b.w * 0.28 - 0.1, 1.14, -b.d * 0.15 + 0.16]} size={[0.22, 0.18, 0.01]} color={PAPER} glow={0.4} />
      <Block at={[-b.w * 0.4, 1.0, b.d * 0.2]} size={[0.28, 0.18, 0.24]} color={IRON} radius={0.05} />
      <Ring at={[b.w * 0.1, 0.95, b.d * 0.22]} r={0.16} tube={0.035} color="#B4402A" turn={[PI / 2, 0, 0]} />
      {tubes &&
        [0, 1, 2, 3].map((i) => (
          <group key={i} position={[-b.w * 0.2 + i * 0.22, 0.91, -b.d * 0.2]}>
            <Cyl at={[0, 0.04, 0]} r={0.08} h={0.08} color={BRASS} />
            <Cyl at={[0, 0.2, 0]} r={0.055} h={0.24} color="#FFC870" glow={0.9} />
            <Ball at={[0, 0.33, 0]} r={0.055} color="#FFC870" glow={0.9} />
          </group>
        ))}
      <PaperStack at={[-b.w * 0.05, 0.91, b.d * 0.15]} n={2} />
      <DeskLamp at={[b.w * 0.44, 0.91, -b.d * 0.3]} turn={PI} />
    </group>
  );
}

export function Repair({ still, onFloor }: SpaceProps) {
  const s = solids('repair');
  const h = s.hoist;
  const hx = (h.x0 + h.x1) / 2;
  const hz = (h.z0 + h.z1) / 2;
  const map = useMemo(() => blueprint(), []);
  const tools = useMemo(
    () => Array.from({ length: 48 }, (_, i): Bit => ({ at: [33.86, 1.55 + (i % 4) * 0.42, 28.6 + Math.floor(i / 4) * 0.42], size: [0.06, 0.3 - (i % 3) * 0.05, 0.07 + (i % 5) * 0.015], color: i % 3 === 0 ? '#E0B45A' : i % 3 === 1 ? '#8C8A80' : '#8A4A2C' })),
    [],
  );
  const chain = useMemo(() => {
    const out: Bit[] = [];
    for (const [x, z, long] of [[24.2, 26.5, 2.4], [28.2, 26.5, 1.8], [hx, hz, 1.4]]) {
      for (let y = 4.3; y > 4.3 - long; y -= 0.14) out.push({ at: [x, y, z], size: [0.07, 0.11, 0.025], color: '#8C8A80', turn: Math.round(y * 50) % 2 ? 0 : Math.PI / 2 });
    }
    return out;
  }, [hx, hz]);
  return (
    <group>
      <Static>
        <Shell room="repair" floor="#3A2A1C" wall="#5E3C26" onFloor={onFloor} />
        {/* Trusses. */}
        {[21, 26.5, 32].map((z) => (
          <group key={z}>
            <Block at={[26, 4.65, z]} size={[16, 0.24, 0.24]} color="#4A2A18" />
            {[-1, 1].map((side) => (
              <group key={side} position={[26 + side * 4, 5.02, z]} rotation={[0, 0, side * -0.1]}>
                <Block at={[0, 0, 0]} size={[8.1, 0.18, 0.18]} color="#4A2A18" />
              </group>
            ))}
            {[-4, 0, 4].map((dx) => (
              <Block key={dx} at={[26 + dx, 4.95, z]} size={[0.16, 0.7, 0.16]} color="#4A2A18" />
            ))}
          </group>
        ))}
        {/* The hoist rail and its blocks. */}
        <Block at={[26.2, 4.4, 26.5]} size={[11, 0.2, 0.18]} color={BRASS} />
        {[24.2, 28.2].map((x) => (
          <group key={x}>
            <Cyl at={[x, 4.3, 26.5]} r={0.24} h={0.14} color={BRASS_LIGHT} turn={[PI / 2, 0, 0]} />
            <Ring at={[x, 4.3 - (x < 26 ? 2.5 : 1.9), 26.5]} r={0.13} tube={0.04} color="#8C8A80" arc={PI * 1.5} />
          </group>
        ))}
        {/* Drafting boards. */}
        {[s.boardNorth, s.boardSouth].map((r) => {
          const b = mid(r);
          return (
            <group key={r.z0} position={[b.x, 0, b.z]}>
              {[-0.9, 0.9].map((x) => (
                <Block key={x} at={[x, 0.55, 0]} size={[0.12, 1.1, 0.8]} color="#6B4028" />
              ))}
              <group position={[0, 1.4, 0]} rotation={[r.z0 < 27 ? 0.95 : -0.95, 0, 0]}>
                <Block at={[0, 0, 0]} size={[2.3, 0.08, 1.4]} color={LIGHT_OAK} radius={0.03} />
                <mesh position={[0, 0.047, 0]} rotation={[-PI / 2, 0, r.z0 < 27 ? 0 : PI]}>
                  <planeGeometry args={[1.95, 1.2]} />
                  <meshBasicMaterial map={map} toneMapped={false} color="#D9CDB4" />
                </mesh>
              </group>
              <DeskLamp at={[0.95, 1.95, 0]} turn={PI} />
            </group>
          );
        })}
        <Bench on={s.bench} tubes />
        <Bench on={s.benchEast} />
        {/* The hoist frame and the half-built rack it holds. */}
        {[h.x0, h.x1].flatMap((x) => [h.z0, h.z1].map((z) => <Block key={`${x}${z}`} at={[x, 1.8, z]} size={[0.14, 3.6, 0.14]} color={BRASS} />))}
        <Block at={[hx, 3.6, hz]} size={[h.x1 - h.x0 + 0.2, 0.2, 0.3]} color={IRON} />
        <Block at={[hx, 1.5, hz]} size={[1, 1.3, 0.8]} color="#3B2A1E" radius={0.12} />
        {[1.1, 1.5, 1.9].map((y) => (
          <Block key={y} at={[hx, y, hz - 0.42]} size={[0.8, 0.08, 0.02]} color={AMBER_LIT} glow={0.6} />
        ))}
        {/* Shelving, lockers, ducts and pipes. */}
        {[0.5, 1.3, 2.1, 2.9].map((y) => (
          <group key={y}>
            <Block at={[33.6, y, 21]} size={[0.6, 0.06, 3]} color="#6B6660" />
            {[0, 1, 2, 3].map((i) => (
              <Block key={i} at={[33.6, y + 0.22, 19.9 + i * 0.72]} size={[0.45, 0.36 - ((i + Math.round(y)) % 3) * 0.06, 0.5]} color={i % 2 ? '#8A6A44' : '#6B4028'} radius={0.05} />
            ))}
          </group>
        ))}
        {[19.4, 20.2, 21].map((z) => (
          <group key={z}>
            <Block at={[18.35, 1, z]} size={[0.5, 2, 0.74]} color="#6B6660" radius={0.04} />
            <Block at={[18.62, 1.2, z + 0.24]} size={[0.03, 0.18, 0.05]} color={BRASS} />
          </group>
        ))}
        <Pipe points={[[18.2, 4.1, 20], [25, 4.2, 19.5], [33.6, 4.1, 20.4]]} r={0.14} />
        <Pipe points={[[33.7, 0.2, 24], [33.7, 3.6, 24], [33.7, 4.4, 27], [33.7, 4.4, 34]]} r={0.13} />
        <Pipe points={[[26, 5.4, 34.9], [28, 4.4, 34.4], [28.4, 2.6, 34.6]]} r={0.28} color="#7A7670" />
        <Block at={[28.4, 1.3, 34.5]} size={[1.3, 2.6, 0.7]} color="#A8793A" radius={0.12} />
        <Sign text="ENGINEERING" at={[24, 3.75, 34.9]} turn={PI} size={[3.4, 0.45]} />
        <Sign text="LABEL IT BEFORE YOU PULL IT" at={[33.9, 3.55, 30.8]} turn={-PI / 2} size={[4.6, 0.34]} />
      </Static>
      <Many bits={tools} />
      <Steam at={[s.bench.x0 + 0.5, 1.15, mid(s.bench).z]} size={0.22} rise={0.6} every={3.5} still={still} />
      <Steam at={[28.4, 2.75, 34.2]} size={0.7} every={7} offset={3} still={still} />
      <Many bits={chain} />
      <Crowd
        still={still}
        people={[
          { x: 25.2, y: 0, z: s.bench.z1 + 0.3, yaw: PI, look: 'tinker', pose: 'work' },
          { x: s.benchEast.x0 - 0.3, y: 0, z: 25.5, yaw: PI / 2, look: 'tinker', pose: 'work' },
        ]}
      />
      <Spin at={[21.6, 1.5, 34.7]} axis="z" speed={0.8} still={still}>
        <Ring at={[0, 0, 0]} r={0.8} tube={0.09} color={BRASS} />
        {[0, 1, 2].map((i) => (
          <group key={i} rotation={[0, 0, (i * PI) / 3]}>
            <Block at={[0, 0, 0]} size={[1.6, 0.08, 0.06]} color={BRASS_LIGHT} />
          </group>
        ))}
      </Spin>
      <Glow at={[24.8, 1.3, 31.2]} size={[1.8, 1]} strength={0.3} />
      <Fan at={[31, 3.2, 19.1]} still={still} />
      {(
        [
          [23, 3.5, 25],
          [30, 3.5, 23],
          [25.5, 3.5, 30.5],
          [31, 3.5, 30],
        ] as Vec3[]
      ).map(([x, y, z]) => (
        <ConeLamp key={`${x}-${z}`} at={[x, y, z]} drop={1.2} shaft={2} />
      ))}
    </group>
  );
}
