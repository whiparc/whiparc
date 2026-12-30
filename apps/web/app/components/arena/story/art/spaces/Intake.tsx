'use client';

// Intake Hall: belts of luggage through glowing scanner arches, vault doors,
// chutes, a glassed-in booth, filing drawers and the inspection desk.

import { useMemo } from 'react';
import { Papers } from '../Ambient';
import { AMBER_LIT, ConeLamp, Cyl, IRON, Loop, Many, Pipe, Ring, Shell, type Bit } from '../kit';
import { BRASS, BRASS_LIGHT, Block, Glow, LIGHT_OAK, OXBLOOD, Sign, WALNUT } from '../parts';
import { Chair, Conveyor, DeskLamp, PaperStack, Poster, Suitcase, Typewriter } from '../props';
import { Crowd } from '../Crowd';
import { Static } from '../Static';
import { Arcs, Steam } from '../fx';
import { Lines, PI, mid, solids, type SpaceProps } from './common';

const CASES = ['#8A4A2C', '#8C8A80', '#4A4640', '#A8793A', '#6B3326'];

/** A vault door with a wheel, facing +x before it is turned. */
function Vault({ at, turn = 0 }: { at: [number, number, number]; turn?: number }) {
  return (
    <group position={at} rotation={[0, turn, 0]}>
      <Block at={[0, 0, 0]} size={[0.16, 2.9, 2]} color={BRASS} radius={0.5} />
      <Block at={[0.1, 0, 0]} size={[0.06, 2.5, 1.66]} color="#8A6A2E" radius={0.4} />
      <Ring at={[0.16, 0.72, 0]} r={0.24} tube={0.05} color={BRASS_LIGHT} turn={[0, PI / 2, 0]} />
      <Ring at={[0.2, -0.2, 0]} r={0.36} tube={0.05} color={BRASS_LIGHT} turn={[0, PI / 2, 0]} />
      {[0, 1, 2].map((i) => (
        <group key={i} position={[0.2, -0.2, 0]} rotation={[(i * PI) / 3, 0, 0]}>
          <Block at={[0, 0, 0]} size={[0.05, 0.82, 0.05]} color={BRASS_LIGHT} />
        </group>
      ))}
      {[-1.1, 1.1].map((y) => (
        <Cyl key={y} at={[0.08, y, 0.95]} r={0.09} h={0.4} color={BRASS_LIGHT} />
      ))}
    </group>
  );
}

export function Intake({ data, still, onFloor }: SpaceProps) {
  const s = solids('intake');
  const lines = [`Handle   ${data.handle}`, `Points   ${data.points}`, `Rank     ${data.rank ?? 'not ranked yet'}`, `Solved   ${data.solved}`, `Badges   ${data.badges}`, `Plan     ${data.plan}`];
  const belts = [s.beltWest, s.beltEast].map(mid);
  const desk = mid(s.desk);
  const kiosk = mid(s.kiosk);
  const booth = mid(s.booth);
  const drawers = useMemo(() => {
    const out: Bit[] = [];
    for (let col = 0; col < 9; col += 1) {
      for (let row = 0; row < 7; row += 1) {
        out.push({ at: [-33.82, 0.3 + row * 0.36, 19.7 + col * 0.42], size: [0.3, 0.3, 0.37], color: '#5A3824' });
        out.push({ at: [-33.65, 0.3 + row * 0.36, 19.7 + col * 0.42], size: [0.03, 0.05, 0.14], color: '#E0B45A' });
      }
    }
    return out;
  }, []);
  return (
    <group>
      <Static>
        <Shell room="intake" floor="#33261C" wall="#5A3824" onFloor={onFloor} />
        {belts.map((b) => (
          <group key={b.x}>
            <Conveyor x={b.x} z={b.z} long={b.d} wide={b.w - 0.1} />
            {/* The hopper each belt comes out of. */}
            <Block at={[b.x, 1.45, b.z + b.d / 2 + 0.45]} size={[1.5, 1.5, 0.9]} color="#7A5030" radius={0.14} />
            <Block at={[b.x, 1.2, b.z + b.d / 2 + 0.02]} size={[1.1, 0.8, 0.1]} color={IRON} />
            <Cyl at={[b.x, 3.85, b.z + b.d / 2 + 0.45]} r={0.34} h={3.3} color="#7A7670" />
            {[2.4, 3.9, 5.3].map((y) => (
              <Cyl key={y} at={[b.x, y, b.z + b.d / 2 + 0.45]} r={0.4} h={0.14} color={BRASS} />
            ))}
            {/* Two lit scanner arches. */}
            {[24, 29].map((z) => (
              <group key={z} position={[b.x, 0, z]}>
                {[-0.85, 0.85].map((x) => (
                  <Block key={x} at={[x, 0.95, 0]} size={[0.3, 1.9, 0.5]} color={BRASS} radius={0.1} />
                ))}
                <Ring at={[0, 1.9, 0]} r={0.85} tube={0.17} color={BRASS} arc={PI} />
                {[-0.27, 0.27].map((dz) => (
                  <group key={dz} position={[0, 0, dz]}>
                    <Ring at={[0, 1.9, 0]} r={0.69} tube={0.035} color={AMBER_LIT} arc={PI} glow={1} />
                    {[-0.69, 0.69].map((x) => (
                      <Cyl key={x} at={[x, 1.3, 0]} r={0.035} h={1.2} color={AMBER_LIT} glow={1} sides={8} />
                    ))}
                  </group>
                ))}
                <Block at={[0, 2.95, 0]} size={[0.9, 0.24, 0.12]} color={WALNUT} />
              </group>
            ))}
          </group>
        ))}
        {/* Vaults on the north wall, drawers on the west. */}
        <Vault at={[-30.6, 1.5, 19.12]} turn={-PI / 2} />
        <Vault at={[-27.2, 1.5, 19.12]} turn={-PI / 2} />
        <Vault at={[-33.9, 1.5, 24.6]} />
        <Vault at={[-33.9, 1.5, 28.4]} />
        <Sign text="EVIDENCE VAULT" at={[-28.9, 3.45, 19.06]} size={[2.6, 0.3]} />
        <Sign text="INTAKE · EVERY NEW FILE STARTS HERE" at={[-26, 4.4, 34.92]} turn={PI} size={[9, 0.45]} />
        {/* The inspection desk. */}
        <Block at={[desk.x, 0.4, desk.z]} size={[desk.w, 0.8, desk.d]} color="#6B4028" radius={0.08} />
        <Block at={[desk.x, 0.83, desk.z]} size={[desk.w + 0.08, 0.07, desk.d + 0.08]} color={LIGHT_OAK} radius={0.03} />
        <Block at={[desk.x, 0.87, desk.z]} size={[0.7, 0.01, 0.5]} color={OXBLOOD} />
        <PaperStack at={[desk.x + 0.7, 0.87, desk.z]} n={7} />
        <DeskLamp at={[desk.x - 0.8, 0.87, desk.z]} />
        <Chair at={[desk.x, 0, desk.z + 1.05]} turn={PI} />
        {/* The processing kiosk. */}
        <Block at={[kiosk.x, 0.45, kiosk.z]} size={[kiosk.w, 0.9, kiosk.d]} color="#6B4028" radius={0.08} />
        <Block at={[kiosk.x, 0.93, kiosk.z]} size={[kiosk.w + 0.1, 0.07, kiosk.d + 0.1]} color={LIGHT_OAK} radius={0.03} />
        <Typewriter at={[kiosk.x + 0.6, 0.97, kiosk.z]} turn={0.3} />
        <DeskLamp at={[kiosk.x - 0.85, 0.97, kiosk.z - 0.2]} turn={-0.3} />
        <PaperStack at={[kiosk.x + 0.05, 0.97, kiosk.z + 0.3]} n={6} />
        {/* The clerk's booth, its frame. */}
        <Block at={[booth.x, 0.45, booth.z]} size={[booth.w, 0.9, booth.d]} color={WALNUT} radius={0.05} />
        {[s.booth.z0, booth.z, s.booth.z1].map((z) => (
          <Cyl key={z} at={[s.booth.x0, 1.6, z]} r={0.05} h={1.4} color={BRASS} />
        ))}
        <Block at={[booth.x, 2.32, booth.z]} size={[booth.w, 0.1, booth.d]} color={BRASS} />
        {/* Brass rails beside the walkway. */}
        {[-30.2, -26.4].map((x) => (
          <group key={x}>
            <Cyl at={[x, 0.85, 27]} r={0.035} h={9} color={BRASS_LIGHT} turn={[PI / 2, 0, 0]} sides={8} />
            {[22.6, 25.5, 28.5, 31.4].map((z) => (
              <Cyl key={z} at={[x, 0.42, z]} r={0.05} h={0.86} color={BRASS} />
            ))}
          </group>
        ))}
        <Pipe points={[[-19, 5.5, 22], [-19, 3, 22], [-18.6, 1.6, 22]]} r={0.17} />
        <Block at={[-18.5, 1.3, 22]} size={[0.5, 0.7, 0.7]} color={BRASS} radius={0.1} />
        <Poster at={[-18.08, 2.2, 30.2]} turn={-PI / 2} head="DECLARE" foot="EVERY SECRET" />
      </Static>
      <Many bits={drawers} />
      <Crowd
        still={still}
        people={[
          { x: desk.x, y: 0.51, z: desk.z + 1.05, yaw: PI, look: 'attendant', pose: 'type' },
          { x: booth.x, y: 0, z: booth.z, yaw: -PI / 2, look: 'typist', pose: 'work' },
        ]}
      />
      <mesh position={[s.booth.x0, 1.6, booth.z]} rotation={[0, -PI / 2, 0]} raycast={() => null} userData={{ dynamic: true }}>
        <planeGeometry args={[booth.d, 1.4]} />
        <meshStandardMaterial color="#FFE7C0" transparent opacity={0.12} roughness={0.05} depthWrite={false} />
      </mesh>
      {belts.map((b, belt) =>
        [0, 1, 2, 3].map((i) => (
          <Loop key={`${b.x}-${i}`} from={[b.x, 0.95, b.z + b.d / 2 - 0.4]} to={[b.x, 0.95, b.z - b.d / 2 + 0.4]} seconds={18} offset={i / 4 + belt * 0.11} still={still}>
            <Suitcase at={[0, 0, 0]} turn={(i % 3) * 0.2 - 0.2} color={CASES[(i + belt * 2) % CASES.length]} />
          </Loop>
        )),
      )}
      {belts.flatMap((b) => [24, 29].map((z) => <Arcs key={`${b.x}-${z}`} at={[b.x, 1.6, z]} r={0.62} still={still} />))}
      <Steam at={[belts[0].x, 2.3, belts[0].z + belts[0].d / 2 - 0.05]} size={0.5} every={7} still={still} />
      <Lines title="PERSONNEL FILE" lines={lines} at={[-21.5, 2, 34.93]} turn={PI} size={[2.2, 1.65]} />
      <Papers at={[desk.x - 0.3, 0.9, desk.z]} turn={0.4} still={still} />
      {belts.flatMap((b) => [24, 29].map((z) => <Glow key={`${b.x}${z}`} at={[b.x, 1.5, z]} size={[2.2, 2.4]} strength={0.22} />))}
      {[
        [-29.6, 23],
        [-29.6, 30],
        [-22, 26],
      ].map(([x, z]) => (
        <ConeLamp key={`${x}-${z}`} at={[x, 3.7, z]} drop={1.6} shaft={2.2} />
      ))}
    </group>
  );
}
