'use client';

// The Quarantine Wing: round glass cells on two levels holding rogue bots and
// impounded resources, a pole of surveillance screens, spiral stairs, the
// guard's desk and the barred vault gate.

import { Fan } from '../Ambient';
import { Ball, ConeLamp, Cyl, IRON, Pipe, Ring, Shell, Spin, SpiralStair } from '../kit';
import { BRASS, BRASS_LIGHT, Block, Glow, LIGHT_OAK, OXBLOOD, Sign, WALNUT } from '../parts';
import { Balcony, Chair, DeskLamp, PaperStack, ScreenBank, Typewriter } from '../props';
import { Crowd, type Member } from '../Crowd';
import { Static } from '../Static';
import { Steam, Trace } from '../fx';
import { PI, mid, solids, type SpaceProps } from './common';

/** Where the cells stand: along the east wall, and two by the north. */
const CELLS: Array<[number, number]> = [
  [32.1, 40.5],
  [32.1, 43.6],
  [32.1, 46.7],
  [32.1, 49.8],
];

// Who is held, cell by cell: the ground floor first, then the catwalk.
const HELD: Array<[string, Member['pose']]> = [
  ['held_captain', 'idle'],
  ['held_green', 'idle'],
  ['held_curly', 'sit'],
  ['held_capman', 'idle'],
  ['held_diver', 'sit'],
  ['held_fuzz', 'idle'],
  ['held_explorer', 'idle'],
  ['held_capman', 'idle'],
];
const INMATES: Member[] = HELD.map(([look, pose], i) => {
  const [x, z] = CELLS[i % 4];
  const floor = (i < 4 ? 0 : 3.3) + 0.25;
  // The diver floats; anyone sitting has a stool.
  const lift = look === 'held_diver' ? 0.95 : pose === 'sit' ? 0.5 : 0;
  return { x: x - 0.1, y: floor + lift, z, yaw: -Math.PI / 2, look, pose };
});

export function Quarantine({ still, onFloor }: SpaceProps) {
  const s = solids('quarantine');
  const guard = mid(s.guard);
  const pole = mid(s.console);
  const stair = mid(s.stair);
  return (
    <group>
      <Static>
        <Shell room="quarantine" floor="#2A2119" wall="#4A2E1E" onFloor={onFloor} />
        {[0, 3.3].flatMap((y) =>
          CELLS.map(([x, z], i) => (
            <group key={`${y}-${i}`} position={[x, y, z]}>
              <Cyl at={[0, 0.12, 0]} r={1.3} h={0.26} color={BRASS} sides={28} />
              <Cyl at={[0, 2.75, 0]} r={1.3} h={0.34} color={BRASS} sides={28} />
              <Cyl at={[0, 2.55, 0]} r={0.7} h={0.04} color="#FFF0C4" glow={1} />
              <Block at={[1.1, 1.45, 0]} size={[0.14, 2.4, 1.6]} color="#6B4A33" />
              {[-1.15, -0.45, 0.45, 1.15].map((dz) => (
                <Cyl key={dz} at={[-Math.sqrt(1.44 - dz * dz), 1.45, dz]} r={0.055} h={2.4} color={BRASS_LIGHT} sides={8} />
              ))}
              {/* The seat against the back wall. */}
              <Block at={[0.2, 0.47, 0]} size={[0.5, 0.1, 0.7]} color="#8A6038" radius={0.04} />
              <Block at={[0.2, 0.3, 0]} size={[0.36, 0.3, 0.5]} color="#5A3824" />
            </group>
          )),
        )}
        <Balcony from={[30.6, 38]} to={[30.6, 52]} y={3.1} side={1} depth={0.9} />
        <Balcony from={[18, 52]} to={[30.6, 52]} y={3.1} side={-1} depth={0.9} />
        <Balcony from={[18, 38]} to={[18, 42]} y={3.1} side={-1} depth={0.9} />
        <SpiralStair at={[stair.x, 0, stair.z]} height={3.3} />
        {/* The guard's desk. */}
        <Block at={[guard.x, 0.42, guard.z]} size={[guard.w, 0.84, guard.d]} color="#6B4028" radius={0.08} />
        <Block at={[guard.x, 0.88, guard.z]} size={[guard.w + 0.1, 0.07, guard.d + 0.1]} color={LIGHT_OAK} radius={0.03} />
        <Block at={[guard.x, 0.92, guard.z]} size={[1, 0.01, 0.7]} color={OXBLOOD} />
        <Typewriter at={[guard.x - 0.3, 0.93, guard.z]} />
        <DeskLamp at={[guard.x - 0.9, 0.92, guard.z + 0.2]} />
        <PaperStack at={[guard.x + 0.7, 0.92, guard.z]} n={5} />
        <Chair at={[guard.x, 0, s.guard.z0 - 0.3]} />
        {/* The pole of surveillance screens. */}
        <Block at={[pole.x, 0.5, pole.z]} size={[pole.w - 0.3, 1, pole.d - 0.3]} color="#7A5030" radius={0.14} />
        <Cyl at={[pole.x, 2.6, pole.z]} r={0.16} h={3.2} color={IRON} />
        {[2.2, 3.9].flatMap((y) =>
          [0, 1, 2, 3].map((i) => {
            const a = (i * PI) / 2 + PI / 4;
            return <ScreenBank key={`${y}-${i}`} at={[pole.x + Math.sin(a) * 0.72, y, pole.z + Math.cos(a) * 0.72]} turn={a} size={[1.1, 0.82]} cols={2} rows={2} seed={i + Math.round(y)} />;
          }),
        )}
        {/* The barred vault gate in the south wall. */}
        <group position={[25.4, 0, 51.85]}>
          <Block at={[0, 1.3, 0.08]} size={[2.4, 2.6, 0.08]} color={IRON} />
          {[-1.25, 1.25].map((x) => (
            <Block key={x} at={[x, 1.3, -0.05]} size={[0.24, 2.6, 0.22]} color={BRASS} radius={0.06} />
          ))}
          <Ring at={[0, 2.6, -0.05]} r={1.25} tube={0.13} color={BRASS} arc={PI} />
          {Array.from({ length: 9 }, (_, i) => (
            <Cyl key={i} at={[-1 + i * 0.25, 1.35, -0.06]} r={0.035} h={2.7} color={BRASS_LIGHT} sides={8} />
          ))}
          {[0.6, 1.9].map((y) => (
            <Block key={y} at={[0, y, -0.08]} size={[2.3, 0.09, 0.07]} color={BRASS} />
          ))}
        </group>
        <Sign text="HELD · DO NOT RETRY" at={[25.4, 4.35, 51.9]} turn={PI} size={[2.6, 0.32]} ink="#FF8A6A" />
        <Pipe points={[[18.2, 5.6, 40], [24, 6.1, 41], [33.6, 5.6, 40]]} r={0.2} />
        <Pipe points={[[18.2, 5.3, 49], [26, 5.9, 48], [33.6, 5.3, 49]]} r={0.14} />
        {[20.5, 29].map((x) => (
          <group key={x}>
            <Cyl at={[x, 4.4, 38.25]} r={0.1} top={0.34} h={0.5} color={WALNUT} turn={[PI / 2, 0, 0]} />
          </group>
        ))}
      </Static>
      {/* The glass, seen through, so it is never welded with the solid pieces. */}
      {[0, 3.3].flatMap((y) =>
        CELLS.map(([x, z]) => (
          <mesh key={`${y}-${z}`} position={[x, y + 1.42, z]} raycast={() => null} userData={{ dynamic: true }}>
            <cylinderGeometry args={[1.22, 1.22, 2.4, 24, 1, true]} />
            <meshStandardMaterial color="#FFD591" emissive="#FFB347" emissiveIntensity={0.25} transparent opacity={0.14} roughness={0.05} depthWrite={false} />
          </mesh>
        )),
      )}
      {[0, 1, 2, 3].map((i) => {
        const a = (i * PI) / 2 + PI / 4;
        return <Trace key={i} at={[pole.x + Math.sin(a) * 0.8, 3.05, pole.z + Math.cos(a) * 0.8]} turn={a} w={1} h={0.3} still={still} />;
      })}
      <Steam at={[18.5, 5.2, 49]} size={0.8} every={9} still={still} />
      <Crowd people={INMATES} still={still} />
      {/* The bubble the diver floats in. */}
      <mesh position={[CELLS[0][0] - 0.1, 3.3 + 1.65, CELLS[0][1]]} scale={[1, 0.95, 1]} raycast={() => null} userData={{ dynamic: true }}>
        <sphereGeometry args={[0.95, 28, 18]} />
        <meshStandardMaterial color="#E8F0C8" emissive="#C9D88A" emissiveIntensity={0.25} transparent opacity={0.22} roughness={0.05} depthWrite={false} />
      </mesh>
      <Crowd
        still={still}
        people={[
          { x: pole.x - 1.3, y: 0, z: pole.z, yaw: PI / 2, look: 'operator_m', pose: 'idle' },
          { x: mid(s.guard).x, y: 0.51, z: s.guard.z0 - 0.3, yaw: 0, look: 'clerk_m', pose: 'type' },
        ]}
      />
      {CELLS.map(([x, z]) => (
        <Glow key={z} at={[x - 1.4, 1.5, z]} size={[2.2, 2.6]} strength={0.14} />
      ))}
      <Spin at={[pole.x, 4.75, pole.z]} speed={1.4} still={still}>
        <Ball at={[0, 0, 0]} r={0.18} color="#FF4A3D" glow={1} />
        <Block at={[0.45, 0, 0]} size={[0.7, 0.04, 0.1]} color="#FF4A3D" glow={0.8} />
      </Spin>
      {[
        [21.5, 44],
        [28.6, 40.5],
        [28.6, 48],
      ].map(([x, z]) => (
        <ConeLamp key={`${x}-${z}`} at={[x, 5, z]} drop={1.5} shaft={3.2} />
      ))}
      <Fan at={[20, 3.9, 51.9]} still={still} />
    </group>
  );
}
