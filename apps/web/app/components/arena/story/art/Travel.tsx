'use client';

// The rides: where you board them, what you ride in, and the wandering cat and
// brass tokens you find between.

import { useRef, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Actors } from '../StoryScene';
import { TOKENS, worldY } from '../things';
import { RIDES, leverAt, stationYaw, type Ride, type RideKind, type RoomId, type Station } from '../storyLogic';
import { AMBER_LIT, Ball, COCOA, CREAM, Cyl, IRON, Loop, Ring, TERRACOTTA } from './kit';
import { BRASS, BRASS_LIGHT, Block, Glow, LIGHT_OAK, OXBLOOD, Sign } from './parts';
import { Static } from './Static';

const PI = Math.PI;

/** Where a ride happens: high over the building, out of everything's way. */
export const RIDE_Y = 60;

const LABEL: Record<RideKind, string> = { lift: 'LIFT', train: 'CAPSULE TRAIN', gondola: 'AIR GONDOLA', capsule: 'PNEUMATIC' };

/** The door you board by, facing +z. */
function Door({ kind }: { kind: RideKind }) {
  return (
    <group>
      {kind === 'capsule' ? (
        <>
          <Cyl at={[0, 1.5, -0.2]} r={0.62} h={0.2} color={BRASS} />
          <Cyl at={[0, 0.1, -0.2]} r={0.7} h={0.2} color={IRON} />
          <Cyl at={[0, 3, -0.2]} r={0.34} h={3} color={BRASS_LIGHT} />
        </>
      ) : (
        <>
          <Block at={[0, 2.45, 0]} size={[1.9, 0.32, 0.5]} color={BRASS} radius={0.12} />
          {[-0.9, 0.9].map((x) => (
            <Cyl key={x} at={[x, 1.2, 0]} r={0.11} h={2.4} color={BRASS} />
          ))}
          <Block at={[0, 1.2, -0.18]} size={[1.7, 2.35, 0.08]} color={COCOA} />
        </>
      )}
      <Sign text={LABEL[kind]} at={[0, 2.78, 0.1]} size={[1.5, 0.26]} />
    </group>
  );
}

/** One end of a ride, with its sliding doors and lever. */
function Stop({ ride, end, actorsRef }: { ride: Ride; end: 0 | 1; actorsRef: RefObject<Actors> }) {
  const station: Station = ride.ends[end];
  const doors = useRef<THREE.Group>(null);
  const lever = useRef<THREE.Group>(null);
  const key = `${ride.id}:${end}`;
  useFrame((_, delta) => {
    const a = actorsRef.current;
    const called = a.called[key];
    const open = ride.kind !== 'lift' || (called !== undefined && performance.now() - called > 1600);
    const ease = Math.min(1, Math.min(delta, 0.05) * 5);
    doors.current?.children.forEach((leaf, i) => {
      leaf.position.x += ((i ? 1 : -1) * (open ? 0.72 : 0.36) - leaf.position.x) * ease;
    });
    if (lever.current) lever.current.rotation.x += ((called !== undefined ? 0.8 : -0.6) - lever.current.rotation.x) * ease;
  });
  const [x, , z] = station.control;
  const y = station.control[1] - 1.2;
  const post = leverAt(station);
  return (
    <group>
      <group position={[x, y, z]} rotation={[0, stationYaw(station), 0]}>
        <Static>
          <Door kind={ride.kind} />
        </Static>
        {ride.kind !== 'capsule' && (
          <group ref={doors} userData={{ dynamic: true }}>
            {[-1, 1].map((side) => (
              <group key={side} position={[side * 0.36, 1.2, -0.08]}>
                <Block at={[0, 0, 0]} size={[0.7, 2.3, 0.07]} color={ride.kind === 'lift' ? '#8A6A2E' : TERRACOTTA} radius={0.03} />
                <Block at={[0, 0.45, 0.04]} size={[0.4, 0.55, 0.02]} color={AMBER_LIT} glow={0.5} radius={0.1} />
              </group>
            ))}
          </group>
        )}
      </group>
      {ride.kind === 'lift' && (
        <group position={[post[0], y, post[2]]} rotation={[0, stationYaw(station), 0]}>
          <Cyl at={[0, 0.45, 0]} r={0.07} h={0.9} color={IRON} />
          <Block at={[0, 0.95, 0]} size={[0.24, 0.22, 0.24]} color={BRASS} radius={0.06} />
          <group ref={lever} position={[0, 1, 0]} userData={{ dynamic: true }}>
            <Cyl at={[0, 0.2, 0]} r={0.025} h={0.4} color={BRASS_LIGHT} />
            <Ball at={[0, 0.42, 0]} r={0.07} color={OXBLOOD} />
          </group>
        </group>
      )}
    </group>
  );
}

export function Stations({ seen, actorsRef }: { seen: ReadonlySet<RoomId>; actorsRef: RefObject<Actors> }) {
  return (
    <>
      {RIDES.flatMap((ride) => ([0, 1] as const).filter((end) => seen.has(ride.ends[end].room)).map((end) => <Stop key={`${ride.id}-${end}`} ride={ride} end={end} actorsRef={actorsRef} />))}
    </>
  );
}

/** What slides past outside while you ride. */
function Outside({ ride, up, still }: { ride: Ride; up: number; still: boolean }) {
  if (ride.kind === 'lift') {
    return (
      <>
        {Array.from({ length: 5 }, (_, i) => (
          <Loop key={i} from={[0, up > 0 ? 5 : -2, -2.3]} to={[0, up > 0 ? -2 : 5, -2.3]} seconds={3.5} offset={i / 5} still={still}>
            <Block at={[0, 0, 0]} size={[4, 0.28, 0.2]} color={BRASS} />
            <Block at={[0, 0.5, -0.05]} size={[1.2, 0.5, 0.1]} color={AMBER_LIT} glow={0.6} />
          </Loop>
        ))}
      </>
    );
  }
  if (ride.kind === 'gondola') {
    return (
      <>
        {Array.from({ length: 24 }, (_, i) => (
          <Loop key={i} from={[((i * 37) % 23) - 11, -5 - (i % 4), -22]} to={[((i * 37) % 23) - 11, -5 - (i % 4), 10]} seconds={9} offset={i / 24} still={still}>
            <Block at={[0, 0, 0]} size={[1.6 + (i % 3), 1.4, 1.8]} color={i % 2 ? '#3B2A1E' : '#5A3E2B'} radius={0.3} />
            <Block at={[0, 0.72, 0]} size={[0.5, 0.05, 0.5]} color={AMBER_LIT} glow={1} />
          </Loop>
        ))}
        <Block at={[0, 3.2, -10]} size={[0.06, 0.06, 30]} color={BRASS} />
        {[-7, 7].map((x) => (
          <Cyl key={x} at={[x, -2.6, -8]} r={0.22} h={30} color={BRASS_LIGHT} turn={[PI / 2, 0, 0]} />
        ))}
      </>
    );
  }
  const fast = ride.kind === 'capsule';
  return (
    <>
      {Array.from({ length: 8 }, (_, i) => (
        <Loop key={i} from={[0, 1.3, -18]} to={[0, 1.3, 4]} seconds={fast ? 1.4 : 3} offset={i / 8} still={still}>
          <Ring at={[0, 0, 0]} r={fast ? 1.9 : 2.6} tube={0.09} color={fast ? BRASS_LIGHT : TERRACOTTA} />
          <Ball at={[0, fast ? 1.75 : 2.4, 0]} r={0.14} color={AMBER_LIT} glow={1} />
        </Loop>
      ))}
    </>
  );
}

/** The car you ride in, with its front towards -z. */
export function Vehicle({ ride, up, still }: { ride: Ride; up: number; still: boolean }) {
  const closed = ride.kind !== 'gondola';
  return (
    <group position={[0, RIDE_Y, 0]}>
      <Static version={ride.id}>
        <Block at={[0, -0.06, -0.2]} size={[2.6, 0.12, 3.4]} color={LIGHT_OAK} radius={0.05} />
        {[-1.3, 1.3].map((x) => (
          <group key={x}>
            <Block at={[x, 0.5, -0.2]} size={[0.14, 1, 3.4]} color={TERRACOTTA} radius={0.06} />
            <Block at={[x, 1.03, -0.2]} size={[0.18, 0.08, 3.4]} color={BRASS} radius={0.03} />
            {[-1.85, -0.2, 1.45].map((z) => (
              <Cyl key={z} at={[x, 1.7, z]} r={0.06} h={1.4} color={BRASS} />
            ))}
          </group>
        ))}
        <Block at={[0, 0.5, 1.5]} size={[2.6, 1, 0.14]} color={TERRACOTTA} radius={0.06} />
        <Block at={[0, 2.5, -0.2]} size={[2.75, 0.22, 3.55]} color={closed ? COCOA : BRASS} radius={0.1} />
        <Ball at={[0, 2.34, -0.4]} r={0.14} color={CREAM} glow={1} />
        {ride.kind === 'lift' ? (
          [-0.9, -0.45, 0, 0.45, 0.9].map((x) => <Cyl key={x} at={[x, 1.25, -1.9]} r={0.025} h={2.4} color={BRASS} />)
        ) : (
          <Block at={[0, 0.45, -1.9]} size={[2.6, 0.9, 0.14]} color={TERRACOTTA} radius={0.06} />
        )}
        {/* A seat along the back. */}
        <Block at={[0, 0.35, 1.2]} size={[1.9, 0.35, 0.45]} color={OXBLOOD} radius={0.12} />
      </Static>
      <Outside ride={ride} up={up} still={still} />
      <Glow at={[0, 2.3, -0.5]} size={[1.2, 0.7]} strength={0.3} />
    </group>
  );
}

/** The brass tokens still to be found. */
export function Tokens({ seen, found }: { seen: ReadonlySet<RoomId>; found: ReadonlySet<string> }) {
  const group = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    group.current?.children.forEach((coin) => (coin.rotation.y = clock.elapsedTime * 1.4));
  });
  return (
    <group ref={group}>
      {TOKENS.filter((t) => seen.has(t.room) && !found.has(t.id)).map((t) => (
        <group key={t.id} position={[t.at[0], worldY(t.room, t.at[1]), t.at[2]]}>
          <mesh rotation={[PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.13, 0.13, 0.03, 20]} />
            <meshStandardMaterial color={BRASS_LIGHT} emissive={BRASS} emissiveIntensity={0.55} metalness={0.5} roughness={0.3} />
          </mesh>
        </group>
      ))}
    </group>
  );
}
