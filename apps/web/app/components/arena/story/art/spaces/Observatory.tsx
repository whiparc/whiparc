'use client';

// The Observatory: a glass dome with arched windows, great armillary rings round
// your cases drawn as a network, telescopes, a console pedestal and tall clocks.

import { useMemo } from 'react';
import { Ball, COCOA, Cyl, IRON, Ring, Shell, Spin } from '../kit';
import { BRASS, BRASS_LIGHT, Block, Glow, LIGHT_OAK, OXBLOOD, PAPER, Sign, WALNUT } from '../parts';
import { Dial } from '../props';
import { Crowd, type Member } from '../Crowd';
import { LightTree } from '../setpieces';
import { Static } from '../Static';
import { Pulses } from '../fx';
import { ROOMS, type Vec3 } from '../../storyLogic';
import { PI, mid, solids, type OfficeRecords, type SpaceProps } from './common';

/** Your cases drawn as one network over the observatory floor. */
function Network({ data, still }: { data: OfficeRecords; still: boolean }) {
  const y = ROOMS.observatory.level;
  const key = data.cases.map((c) => c.status).join();
  const { nodes, links } = useMemo(() => {
    const list = data.cases.length ? data.cases : [{ status: 'current' as const }];
    const nodes = list.slice(0, 24).map((c, i) => {
      // Spread evenly over a ball.
      const up = 1 - ((i + 0.5) / Math.min(24, list.length)) * 2;
      const r = Math.sqrt(1 - up * up);
      const a = i * 2.39996;
      return { at: [Math.cos(a) * r * 1.5, up * 1.3, Math.sin(a) * r * 1.5] as Vec3, status: c.status };
    });
    // A network, not a tree: each node joins its neighbour and one across.
    const links: number[] = [];
    nodes.forEach((n, i) => {
      for (const j of [(i + 1) % nodes.length, (i + 5) % nodes.length]) if (j !== i) links.push(...n.at, ...nodes[j].at);
    });
    return { nodes, links: new Float32Array(links) };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for the cases
  }, [key]);
  return (
    <Spin at={[-22, y + 3.3, -19]} speed={0.12} still={still}>
      <lineSegments key={key} raycast={() => null}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[links, 3]} />
        </bufferGeometry>
        <lineBasicMaterial color="#FFD27A" transparent opacity={0.85} />
      </lineSegments>
      <Pulses links={links} still={still} />
      {nodes.map((n, i) => (
        <mesh key={i} position={n.at}>
          <sphereGeometry args={[n.status === 'current' ? 0.18 : 0.12, 12, 8]} />
          <meshBasicMaterial color={n.status === 'solved' ? '#8FE0A8' : n.status === 'current' ? '#FF6A3D' : '#FFF0C4'} toneMapped={false} />
        </mesh>
      ))}
    </Spin>
  );
}

/** Invented figures of the trade, cast in bronze: [x, z, which way, look, name]. */
const STATUES: Array<[number, number, number, string, string]> = [
  [-29.2, -20.8, PI / 2, 'statue_lamp', 'THE NIGHT OPERATOR'],
  [-29.2, -24, PI / 2, 'statue_key', 'THE KEEPER OF KEYS'],
  [-14.8, -23.6, -PI / 2, 'clerk_m', 'THE FIRST ARCHIVIST'],
  [-14.8, -14.8, -PI / 2, 'statue_lamp', 'THE ON-CALL'],
  [-24.6, -25.2, 0, 'statue_key', 'THE GATEKEEPER'],
  [-19.4, -25.2, 0, 'elder', 'THE OLD SYSADMIN'],
];
const PLINTH = 0.7;

/** A tall arched window lit from outside, facing +z before it is turned. */
function Window({ at, turn }: { at: Vec3; turn: number }) {
  return (
    <group position={at} rotation={[0, turn, 0]}>
      <Block at={[0, 0, 0]} size={[1.9, 2.4, 0.06]} color="#FFD591" glow={0.65} />
      <mesh position={[0, 1.2, 0.01]}>
        <circleGeometry args={[0.95, 24, 0, PI]} />
        <meshBasicMaterial color="#FFD08A" toneMapped={false} />
      </mesh>
      <Ring at={[0, 1.2, 0.05]} r={0.98} tube={0.1} color={BRASS} arc={PI} />
      {[-0.98, 0, 0.98].map((x) => (
        <Block key={x} at={[x, 0, 0.06]} size={[x ? 0.16 : 0.07, 2.4, 0.06]} color={BRASS} />
      ))}
      {[-1.2, 0, 1.2].map((y) => (
        <Block key={y} at={[0, y, 0.06]} size={[1.96, 0.08, 0.06]} color={BRASS} />
      ))}
    </group>
  );
}

export function Observatory({ data, still, onFloor }: SpaceProps) {
  const s = solids('observatory');
  const y = ROOMS.observatory.level;
  const pedestal = mid(s.pedestal);
  const stars = useMemo(
    () =>
      new Float32Array(
        Array.from({ length: 240 }, (_, i) => {
          const a = i * 2.39996;
          const up = 0.12 + ((i * 37) % 100) / 120;
          const r = Math.sqrt(1 - up * up) * 11;
          return [-22 + Math.cos(a) * r, y + 2.4 + up * 10, -19 + Math.sin(a) * r];
        }).flat(),
      ),
    [y],
  );
  const statues = useMemo((): Member[] => STATUES.map(([x, z, yaw, look]) => ({ x, z, y: y + PLINTH, yaw, look, pose: 'idle', size: 1.75 })), [y]);
  return (
    <group>
      <Crowd people={statues} bronze="#8A5A34" still />
      <Static>
        {STATUES.map(([x, z, turn, , name], i) => (
          <group key={i} position={[x, y, z]} rotation={[0, turn, 0]}>
            <Block at={[0, PLINTH / 2, 0]} size={[0.95, PLINTH, 0.8]} color={WALNUT} radius={0.06} />
            <Block at={[0, PLINTH + 0.01, 0]} size={[1.02, 0.05, 0.86]} color={BRASS} />
            <Sign text={name} at={[0, PLINTH * 0.55, 0.42]} size={[0.86, 0.14]} />
            {/* A sunburst behind. */}
            <Ring at={[0, 2.5, -0.38]} r={0.75} tube={0.04} color={BRASS} />
          </group>
        ))}
        <Shell room="observatory" floor="#3A2416" wall="#4E2E1C" onFloor={onFloor} ceiling={false} />
        <group position={[0, y, 0]}>
          {/* The dome: ribs and rings. */}
          {Array.from({ length: 12 }, (_, i) => (
            <Ring key={i} at={[-22, 5, -19]} r={8} tube={0.07} color={BRASS} turn={[0, (i * PI) / 12, 0]} arc={PI} />
          ))}
          {[0, 2.8, 5, 6.8].map((h) => (
            <Ring key={h} at={[-22, 5 + h, -19]} r={Math.sqrt(64 - h * h)} tube={h ? 0.07 : 0.2} color={BRASS} turn={[PI / 2, 0, 0]} />
          ))}
          {[-27, -22, -17].map((x) => (
            <Window key={x} at={[x, 3.1, -25.93]} turn={0} />
          ))}
          {[-22.5, -15.8].map((z) => (
            <Window key={z} at={[-29.93, 3.1, z]} turn={PI / 2} />
          ))}
          {[-22.5, -15.8].map((z) => (
            <Window key={z} at={[-14.07, 3.1, z]} turn={-PI / 2} />
          ))}
          <Window at={[-25, 3.1, -12.07]} turn={PI} />
          <Window at={[-19, 3.1, -12.07]} turn={PI} />
          {/* The plinth and the rail round it. */}
          <Cyl at={[-22, 0.3, -19]} r={2} h={0.6} color={WALNUT} sides={40} />
          <Cyl at={[-22, 0.66, -19]} r={1.5} h={0.14} color="#FFD27A" glow={0.8} sides={40} />
          {[2, 1.5].map((r) => (
            <Ring key={r} at={[-22, 0.62, -19]} r={r} tube={0.07} color={BRASS_LIGHT} turn={[PI / 2, 0, 0]} />
          ))}
          <Ring at={[-22, 1.05, -19]} r={2.3} tube={0.045} color={BRASS_LIGHT} turn={[PI / 2, 0, 0]} />
          {Array.from({ length: 24 }, (_, i) => (
            <Cyl key={i} at={[-22 + Math.cos((i * PI) / 12) * 2.3, 0.52, -19 + Math.sin((i * PI) / 12) * 2.3]} r={0.03} h={1.04} color={BRASS} sides={6} />
          ))}
          <Cyl at={[-22, 1.2, -19]} r={0.12} h={1} color={BRASS} />
          {/* The console pedestal. */}
          <Block at={[pedestal.x, 0.45, pedestal.z]} size={[pedestal.w, 0.9, pedestal.d - 0.3]} color="#6B4028" radius={0.12} />
          <group position={[pedestal.x, 0.97, pedestal.z]} rotation={[0.25, 0, 0]}>
            <Block at={[0, 0, 0]} size={[pedestal.w + 0.15, 0.08, pedestal.d - 0.1]} color={OXBLOOD} radius={0.03} />
            <Block at={[0, 0.05, 0]} size={[0.5, 0.02, 0.4]} color="#FFE3A0" glow={1} />
            {[-0.55, -0.38, 0.4, 0.57].map((x) => (
              <Cyl key={x} at={[x, 0.06, 0]} r={0.07} h={0.03} color={PAPER} />
            ))}
          </group>
          {[s.scopeWest, s.scopeEast].map((r, i) => (
            <group key={r.x0} position={[(r.x0 + r.x1) / 2, 0, (r.z0 + r.z1) / 2]}>
              <Cyl at={[0, 0.6, 0]} r={0.09} h={1.2} color={IRON} />
              <Cyl at={[0, 0.06, 0]} r={0.5} h={0.12} color={BRASS} />
              <group position={[0, 1.4, 0]} rotation={[0.9, i ? -0.6 : 0.6, 0]}>
                <Cyl at={[0, 0.3, 0]} r={0.16} top={0.24} h={1.5} color={BRASS} />
                <Ring at={[0, 1.06, 0]} r={0.25} tube={0.035} color={BRASS_LIGHT} turn={[PI / 2, 0, 0]} />
                <Ring at={[0, 0.3, 0]} r={0.21} tube={0.035} color={BRASS_LIGHT} turn={[PI / 2, 0, 0]} />
              </group>
            </group>
          ))}
          {/* Tall clocks between the windows. */}
          {[
            [-29.6, -19, PI / 2],
            [-14.4, -17.5, -PI / 2],
            [-24.5, -25.6, 0],
            [-19.5, -25.6, 0],
          ].map(([x, z, turn]) => (
            <group key={`${x}-${z}`} position={[x, 0, z]} rotation={[0, turn, 0]}>
              <Block at={[0, 1.5, 0]} size={[0.7, 3, 0.4]} color={COCOA} radius={0.1} />
              <Dial at={[0, 2.5, 0.22]} r={0.25} seed={x} />
              <Ball at={[0, 1.1, 0.24]} r={0.13} color={BRASS_LIGHT} squash={1} />
              <Ring at={[0, 3, 0]} r={0.34} tube={0.06} color={BRASS} arc={PI} />
            </group>
          ))}
          {/* Curved walks round the floor, inlaid. */}
          {[3.6, 5.4].map((r) => (
            <Ring key={r} at={[-22, 0.012, -19]} r={r} tube={0.035} color={BRASS} turn={[PI / 2, 0, 0]} />
          ))}
          <Block at={[-22, 0.015, -13.6]} size={[2.4, 0.015, 3]} color={OXBLOOD} />
          <Block at={[-22, 0.02, -13.6]} size={[2, 0.015, 3]} color={LIGHT_OAK} />
        </group>
      </Static>
      {/* The dome's glass, amber with the evening behind it. */}
      <mesh position={[-22, y + 5, -19]} raycast={() => null} userData={{ dynamic: true }}>
        <sphereGeometry args={[8.05, 36, 14, 0, PI * 2, 0, PI / 2]} />
        <meshBasicMaterial color="#B98A4E" transparent opacity={0.22} depthWrite={false} side={2} />
      </mesh>
      {[0, 1, 2].map((i) => (
        <Spin key={i} at={[-22, y + 3.3, -19]} axis={i === 1 ? 'x' : 'y'} speed={0.1 + i * 0.05} still={still}>
          <Ring at={[0, 0, 0]} r={2.3 - i * 0.24} tube={0.065} color={BRASS_LIGHT} turn={[i * 0.9 + 0.4, i * 0.5, 0]} />
        </Spin>
      ))}
      <Network data={data} still={still} />
      <LightTree at={[-22, y + 0.75, -19]} height={4.3} spread={2.1} />
      <mesh position={[-22, y + 1.6, -19]} raycast={() => null} userData={{ dynamic: true }}>
        <cylinderGeometry args={[0.5, 1.3, 1.9, 24, 1, true]} />
        <meshBasicMaterial color="#FFC56B" transparent opacity={0.12} depthWrite={false} side={2} />
      </mesh>
      <Glow at={[-22, y + 3.3, -19]} size={[6, 6]} strength={0.3} />
      <Crowd still={still} people={[{ x: -28.2, y, z: -22.6, yaw: PI, look: 'member_brown', pose: 'work' }]} />
      <points raycast={() => null}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[stars, 3]} />
        </bufferGeometry>
        <pointsMaterial color="#FFF0D0" size={0.09} />
      </points>
    </group>
  );
}
