'use client';

// The Central Atrium: two rings of balconies, crossed tube bridges, cone lamps,
// a tower of televisions with Arcie's face on it and a counter round its foot.

import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { FaceName } from '../../../arciePoses';
import { FACE_CANVAS, drawFace } from '../../arcieFace';
import { AMBER_LIT, Ball, COCOA, CREAM, ConeLamp, Cyl, IRON, Many, Ring, Spin, TERRACOTTA, type Bit } from '../kit';
import { BRASS, BRASS_LIGHT, Block, Glow, LIGHT_OAK, OXBLOOD, Sign, Surface, WALNUT } from '../parts';
import { Balcony, Crt, DeskLamp, PaperStack, Poster } from '../props';
import { Crowd, type Member } from '../Crowd';
import { Static } from '../Static';
import { Steam } from '../fx';
import { planks } from '../textures';
import { Lines, PI, mid, solids } from './common';

/** The face screen on the tower, repainted when Arcie's expression changes. */
function TowerFace({ face }: { face: FaceName }) {
  const canvas = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = FACE_CANVAS.width;
    c.height = FACE_CANVAS.height;
    return c;
  }, []);
  const map = useMemo(() => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [canvas]);
  const mesh = useRef<THREE.Mesh>(null);
  useEffect(() => () => map.dispose(), [map]);
  useEffect(() => {
    const g = canvas.getContext('2d');
    if (g) drawFace(g, face, false, 'own');
    const material = mesh.current?.material as THREE.MeshBasicMaterial | undefined;
    if (material?.map) material.map.needsUpdate = true;
  }, [canvas, face]);
  return (
    <mesh ref={mesh} userData={{ dynamic: true }}>
      <planeGeometry args={[1.12, 1.01]} />
      <meshBasicMaterial map={map} toneMapped={false} />
    </mesh>
  );
}

/** The televisions of the tower: where, how wide, which way, which case. */
const SETS: Array<[number, number, number, number, number, string]> = [
  [-1.05, 1.45, 0.45, 1.0, -0.35, '#C9962F'],
  [0, 1.45, 0.7, 1.05, 0, '#6B3B26'],
  [1.08, 1.45, 0.45, 1.0, 0.35, '#C9962F'],
  [-0.62, 2.3, 0.5, 1.15, -0.2, '#8A4A2C'],
  [0.62, 2.3, 0.5, 1.15, 0.2, '#C9962F'],
  [-0.95, 4.55, 0.35, 0.8, -0.4, '#C9962F'],
  [0, 4.6, 0.45, 0.95, 0.05, '#8A4A2C'],
  [0.95, 4.55, 0.35, 0.85, 0.4, '#C9962F'],
  [-0.45, 5.35, 0.3, 0.9, -0.15, '#C9962F'],
  [0.55, 5.3, 0.3, 0.75, 0.25, '#6B3B26'],
];

function Tower({ face, still }: { face: FaceName; still: boolean }) {
  const { x, z } = mid(solids('office').tower);
  // Both faces of the tower: towards your desk and towards the Transit Hall.
  return (
    <group position={[x, 0, z]}>
      <Static>
        <Cyl at={[0, 0.5, 0]} r={1.25} top={1.15} h={1} color={COCOA} sides={28} />
        <Ring at={[0, 1.02, 0]} r={1.16} tube={0.07} color={BRASS} turn={[PI / 2, 0, 0]} />
        <Cyl at={[0, 3, 0]} r={0.3} h={4.4} color={IRON} />
        {[0, PI].map((face180) => (
          <group key={face180} rotation={[0, face180, 0]}>
            {SETS.map(([px, py, pz, w, turn, color]) => (
              <Crt key={`${px}-${py}`} at={[px, py, -pz]} w={w} turn={PI + turn} color={color} lit={Math.abs(px * 10) % 3 < 1} ears={py > 5} />
            ))}
            {/* The big pair in the middle: Arcie's face and the welcome. */}
            <Block at={[-0.78, 3.4, -0.45]} size={[1.55, 1.25, 0.75]} color="#C9962F" radius={0.14} />
            <Block at={[0.82, 3.4, -0.45]} size={[1.55, 1.25, 0.75]} color="#6B3B26" radius={0.14} />
            {[3.6, 3.25].map((y) => (
              <Cyl key={y} at={[-0.15, y, -0.85]} r={0.08} h={0.07} color={WALNUT} turn={[PI / 2, 0, 0]} />
            ))}
          </group>
        ))}
      </Static>
      {[0, PI].map((face180) => (
        <group key={face180} rotation={[0, face180, 0]}>
          {/* Seen from the desk, x runs the other way. */}
          <group position={[0.92, 3.4, -0.84]} rotation={[0, PI, 0]}>
            <TowerFace face={face} />
          </group>
          <Lines title="WELCOME TO THE ATRIUM" lines={['KEEP IT RUNNING', 'Six ways out.', 'Your desk is one of them.']} at={[-0.82, 3.4, -0.85]} turn={PI} size={[1.2, 0.92]} pixels={[640, 480]} />
        </group>
      ))}
      <Spin at={[0, 5.9, 0]} speed={0.25} still={still}>
        <Ring at={[0, 0, 0]} r={0.7} tube={0.03} color={BRASS_LIGHT} turn={[PI / 2, 0, 0]} />
        <Ball at={[0.7, 0, 0]} r={0.09} color={AMBER_LIT} glow={1} />
      </Spin>
      <Glow at={[0, 3.4, -1.3]} size={[3.6, 2.6]} strength={0.2} />
    </group>
  );
}

/** The curved counter round the foot of the tower. */
function Counters() {
  const arcs = useMemo(() => {
    const body: Bit[] = [];
    const top: Bit[] = [];
    for (let i = 0; i < 40; i += 1) {
      const a = (i / 40) * PI * 2;
      // Gaps front and back, where staff step in.
      if (Math.abs(Math.sin(a)) < 0.22) continue;
      const at: [number, number] = [Math.sin(a) * 1.85, Math.cos(a) * 1.55];
      body.push({ at: [at[0], 0.45, at[1]], size: [0.34, 0.9, 0.3], color: WALNUT, turn: a });
      top.push({ at: [at[0], 0.93, at[1]], size: [0.36, 0.07, 0.42], color: LIGHT_OAK, turn: a });
    }
    return { body, top };
  }, []);
  const { x, z } = mid(solids('office').tower);
  return (
    <group position={[x, 0, z]}>
      <Many bits={arcs.body} />
      <Many bits={arcs.top} />
    </group>
  );
}

// Reception, inside the curved counter.
const STAFF: Member[] = [
  { x: -1.2, y: 0, z: 9.3, yaw: PI + 0.6, look: 'clerk_f', pose: 'work' },
  { x: 1.25, y: 0, z: 9.35, yaw: PI - 0.6, look: 'clerk_m', pose: 'idle' },
  { x: -1.4, y: 0, z: 11.4, yaw: -0.7, look: 'member_cream', pose: 'idle' },
];

export function Atrium({ face, still }: { face: FaceName; still: boolean }) {
  const upper = useMemo(() => planks('#6B4A33', [14, 1.7]), []);
  const stairBits = useMemo(() => {
    const s = solids('office').stairs;
    return Array.from({ length: 14 }, (_, i): Bit => ({
      at: [(s.x0 + s.x1) / 2, ((i + 1) * 3.6) / 14 / 2, s.z0 + 0.18 + i * 0.35],
      size: [s.x1 - s.x0, ((i + 1) * 3.6) / 14, 0.36],
      color: i % 2 ? '#5A3824' : '#4A2E1E',
    }));
  }, []);
  const stairs = solids('office').stairs;
  return (
    <group>
      <Static>
        {/* The north wall carries on above the monitors to the high ceiling. */}
        <Surface at={[0, 6.45, -3]} size={[22, 5.1]} turn={[0, 0, 0]} map={upper} />
        {/* Two rings of balconies. */}
        {[3.6, 6.4].map((y) => (
          <group key={y}>
            <Balcony from={[-11, -3]} to={[-11, 15]} y={y} side={-1} />
            <Balcony from={[11, -3]} to={[11, 15]} y={y} side={1} />
            <Balcony from={[-11, 15]} to={[11, 15]} y={y} side={-1} />
            <Balcony from={[-11, -3]} to={[11, -3]} y={y} side={1} depth={0.8} />
            {/* The round bays at the far corners. */}
            {[-9.8, 9.8].map((x) => (
              <group key={x} position={[x, y, 13.8]}>
                <Cyl at={[0, 0, 0]} r={1.5} h={0.3} color={COCOA} sides={28} />
                <Ring at={[0, 0.12, 0]} r={1.52} tube={0.07} color={BRASS} turn={[PI / 2, 0, 0]} />
                <Ring at={[0, 1.05, 0]} r={1.5} tube={0.04} color={BRASS_LIGHT} turn={[PI / 2, 0, 0]} />
                {Array.from({ length: 16 }, (_, i) => (
                  <Cyl key={i} at={[Math.cos((i * PI) / 8) * 1.5, 0.6, Math.sin((i * PI) / 8) * 1.5]} r={0.025} h={0.9} color={BRASS} sides={6} />
                ))}
              </group>
            ))}
            {/* Doors along the upper walk. */}
            {[-10.93, 10.93].flatMap((x) =>
              [0.5, 3, 9.5, 12].map((z) => (
                <group key={`${x}-${z}`} position={[x, y + 0.12, z]}>
                  <Block at={[0, 0.95, 0]} size={[0.08, 1.9, 1]} color={COCOA} radius={0.04} />
                  <Block at={[x < 0 ? 0.06 : -0.06, 1.4, 0]} size={[0.03, 0.5, 0.6]} color={AMBER_LIT} glow={0.5} />
                </group>
              )),
            )}
          </group>
        ))}
        {/* Fluted columns up through the balconies. */}
        {[-9.9, 9.9].flatMap((x) =>
          [0, 8.2, 13.9].map((z) => (
            <group key={`${x}-${z}`} position={[x, 0, z]}>
              <Cyl at={[0, 4.5, 0]} r={0.24} h={9} color={TERRACOTTA} />
              {[0.2, 3.4, 6.2, 8.8].map((y) => (
                <Cyl key={y} at={[0, y, 0]} r={0.34} h={0.24} color={BRASS} />
              ))}
              {Array.from({ length: 6 }, (_, i) => (
                <Cyl key={i} at={[Math.cos((i * PI) / 3) * 0.24, 4.5, Math.sin((i * PI) / 3) * 0.24]} r={0.025} h={8.6} color={BRASS} sides={6} />
              ))}
            </group>
          )),
        )}
        {/* The stair up to the first ring, scenery against the west wall. */}
        <group>
          {[stairs.x0, stairs.x1].map((x) => (
            <group key={x} position={[x, 2.25, (stairs.z0 + stairs.z1) / 2]} rotation={[-Math.atan2(3.6, 5), 0, 0]}>
              <Block at={[0, 0, 0]} size={[0.09, 0.09, 6.2]} color={BRASS} />
              {[-2.6, -1.3, 0, 1.3, 2.6].map((z) => (
                <Block key={z} at={[0, -0.45, z]} size={[0.05, 0.9, 0.05]} color={BRASS} />
              ))}
            </group>
          ))}
        </group>
        {/* The reception deck: your desk's own island. */}
        <Ring at={[0, 0.02, 2]} r={3.1} tube={0.06} color={BRASS} turn={[PI / 2, 0, 0]} />
        {(['pillarWest', 'pillarEast'] as const).map((key) => {
          const p = solids('office')[key];
          return <Block key={key} at={[(p.x0 + p.x1) / 2 + (key === 'pillarWest' ? -0.1 : 0.1), 1.75, (p.z0 + p.z1) / 2]} size={[0.5, 3.5, p.z1 - p.z0]} color={TERRACOTTA} radius={0.18} />;
        })}
        <Ring at={[0, 0.02, 10.4]} r={3} tube={0.07} color={BRASS} turn={[PI / 2, 0, 0]} />
        {/* Desk lamps and papers on the tower's counter. */}
        <DeskLamp at={[-1.55, 0.97, 9.7]} turn={0.5} />
        <DeskLamp at={[1.55, 0.97, 9.7]} turn={2.6} />
        <PaperStack at={[-0.9, 0.97, 9]} />
        <PaperStack at={[1.05, 0.97, 9.05]} n={5} />
        {/* Directory stands either side of the tower. */}
        {(['standWest', 'standEast'] as const).map((key) => {
          const s = mid(solids('office')[key]);
          return (
            <group key={key} position={[s.x, 0, s.z]}>
              <Cyl at={[0, 0.25, 0]} r={0.28} top={0.2} h={0.5} color={WALNUT} />
              <Block at={[0, 1.1, 0]} size={[0.74, 1.2, 0.16]} color={BRASS} radius={0.05} />
              <Block at={[0, 1.1, -0.09]} size={[0.6, 1.04, 0.01]} color="#F4E8D0" glow={0.35} />
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <Block key={i} at={[0, 1.45 - i * 0.14, -0.1]} size={[0.42 - (i % 3) * 0.08, 0.03, 0.005]} color={OXBLOOD} />
              ))}
            </group>
          );
        })}
        {/* The glass lift column, for show: it carries the air round. */}
        <group position={[9.4, 0, 3.4]}>
          {[0.2, 2.2, 4.2, 6.2, 8.2].map((y) => (
            <Ring key={y} at={[0, y, 0]} r={0.55} tube={0.08} color={BRASS} turn={[PI / 2, 0, 0]} />
          ))}
          {[0, 1, 2, 3].map((i) => (
            <Cyl key={i} at={[Math.cos((i * PI) / 2) * 0.55, 4.5, Math.sin((i * PI) / 2) * 0.55]} r={0.04} h={9} color={BRASS_LIGHT} sides={8} />
          ))}
        </group>
      </Static>
      <Many bits={stairBits} />
      <Counters />
      <Crowd people={STAFF} still={still} />
      {/* Glass tube bridges, crossing overhead. */}
      {[
        [7.55, 0.68],
        [7.55, -0.68],
      ].map(([y, turn], i) => (
        <group key={turn} position={[0, y + i * 0.12, 6]} rotation={[0, turn, 0]}>
          <Static>
            {[-9, -6, -3, 0, 3, 6, 9].map((x) => (
              <Ring key={x} at={[x, 0, 0]} r={0.52} tube={0.08} color={BRASS} turn={[0, PI / 2, 0]} />
            ))}
            <Block at={[0, -0.56, 0]} size={[21, 0.14, 0.9]} color={IRON} />
            <Cyl at={[0, 0.5, 0]} r={0.05} h={21} color={BRASS_LIGHT} turn={[0, 0, PI / 2]} />
          </Static>
          <mesh rotation={[0, 0, PI / 2]} raycast={() => null} userData={{ dynamic: true }}>
            <cylinderGeometry args={[0.5, 0.5, 21, 18, 1, true]} />
            <meshStandardMaterial color="#FFE7C0" transparent opacity={0.16} roughness={0.08} metalness={0.2} depthWrite={false} />
          </mesh>
        </group>
      ))}
      <Ball at={[0, 7.6, 6]} r={0.8} color={BRASS} />
      {[
        [-5.5, 2.5],
        [5.5, 2.5],
        [-6.5, 11],
        [6.5, 11],
      ].map(([x, z]) => (
        <ConeLamp key={`${x}-${z}`} at={[x, 5.2, z]} drop={3.8} glow={0.4} shaft={3.4} />
      ))}
      <Sign text="LEVEL 2 · RECORDS" at={[-9.7, 4.1, 5]} turn={PI / 2} size={[2.4, 0.3]} ground="#E9D3A3" ink="#2A1D14" />
      <Sign text="LEVEL 2 · DISPATCH" at={[9.7, 4.1, 7]} turn={-PI / 2} size={[2.4, 0.3]} ground="#E9D3A3" ink="#2A1D14" />
      <Poster at={[-10.88, 2.2, 11.5]} turn={PI / 2} head="LABEL IT" foot="THEN PULL IT" />
      <Poster at={[10.88, 2.2, 10]} turn={-PI / 2} head="KEEP CALM" foot="CHECK THE LOGS" ground="#35506A" />
      <Poster at={[10.88, 2.2, 1.5]} turn={-PI / 2} head="TAG IT" foot="OWN IT" ground="#8A6A2E" />
      <Ball at={[0, 6.2, -2.9]} r={0.3} color={BRASS_LIGHT} squash={1} />
      <Sign text="KEEP IT RUNNING" at={[0, 5.3, -2.95]} size={[4.2, 0.5]} ground="#E9D3A3" ink="#2A1D14" />
      <Cyl at={[0, 9, 6]} r={3.4} h={0.1} color={CREAM} glow={0.25} sides={36} />
      <Tower face={face} still={still} />
      <Steam at={[mid(solids('office').tower).x, 7.3, mid(solids('office').tower).z]} size={0.8} rise={0.9} every={7} still={still} />
    </group>
  );
}
