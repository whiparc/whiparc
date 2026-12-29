'use client';

// Clerks and porters going about their rounds. They stop for you, greet you and
// wave back. Porters wear our own long bottle-green coats and peaked caps.

import { useMemo, useRef, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { NPCS, type Npc } from '../people';
import { roomOf, stepAlong, type RoomId } from '../storyLogic';
import type { Actors } from '../StoryScene';
import { ball, box, rod, weldPieces, type Piece } from './figure';

const SKINS = ['#C9946A', '#8D5A3B', '#E0B48C', '#A87150'];
const SPEED = 0.75;
/** Seconds before the same person greets you again. */
const GREET_AGAIN = 35;

function figure(npc: Npc, i: number) {
  const skin = SKINS[i % SKINS.length];
  const porter = npc.kind === 'porter';
  const body: Piece[] = [
    porter ? [rod(0.19, 0.27, 0.84, 0, 0.96, 0, 10), npc.coat] : [rod(0.19, 0.17, 0.6, 0, 1.08, 0, 10), npc.coat],
    [ball(0.135, 0, 1.56, 0), skin],
    [rod(0.055, 0.06, 0.08, 0, 1.42, 0), skin],
    [ball(0.018, -0.048, 1.575, 0.124), '#1A120B'],
    [ball(0.018, 0.048, 1.575, 0.124), '#1A120B'],
    [box(0.07, 0.014, 0.014, 0, 1.51, 0.128), '#5E2A22'],
  ];
  if (porter) {
    body.push(
      [rod(0.15, 0.15, 0.07, 0, 1.68, 0, 12), npc.hair],
      [box(0.2, 0.02, 0.12, 0, 1.655, 0.13), '#141E17'],
      [box(0.3, 0.05, 0.02, 0, 0.98, 0.232), '#1A120B'],
      [ball(0.022, 0, 1.24, 0.21), '#E0B45A'],
      [ball(0.022, 0, 1.12, 0.228), '#E0B45A'],
      [box(0.1, 0.05, 0.05, -0.07, 1.36, 0.17, 0, 0.5), '#C9B48A'],
      [box(0.1, 0.05, 0.05, 0.07, 1.36, 0.17, 0, -0.5), '#C9B48A'],
    );
  } else {
    body.push(
      [ball(0.142, 0, 1.6, -0.02, 1, 0.82, 1), npc.hair],
      [box(0.1, 0.26, 0.02, 0, 1.22, 0.182), '#F4E8D0'],
      [box(0.035, 0.22, 0.012, 0, 1.2, 0.196), '#5E2A22'],
      [box(0.34, 0.06, 0.3, 0, 0.78, 0), '#2A1D14'],
    );
    // Every other clerk keeps a green eyeshade.
    if (i % 2 === 0) body.push([box(0.24, 0.02, 0.11, 0, 1.655, 0.14, 0.25), '#2F6B4A']);
  }
  const arm: Piece[] = [
    [rod(0.05, 0.04, 0.46, 0, -0.23, 0), npc.coat],
    [ball(0.045, 0, -0.5, 0), skin],
  ];
  if (!porter) arm.push([rod(0.052, 0.052, 0.03, 0, -0.17, 0), '#3B2A1E']);
  const lantern: Piece[] = [
    [rod(0.006, 0.006, 0.1, 0, -0.58, 0), '#B8862A'],
    [rod(0.05, 0.06, 0.11, 0, -0.68, 0), '#FFCF4A'],
    [rod(0.02, 0.066, 0.03, 0, -0.61, 0), '#B8862A'],
  ];
  return {
    body: weldPieces(body),
    arm: weldPieces(arm),
    carrying: porter ? weldPieces([...arm, ...lantern]) : null,
    leg: weldPieces([
      [rod(0.07, 0.055, 0.72, 0, -0.36, 0), porter ? '#2A1D14' : '#4A3222'],
      [ball(0.065, 0, -0.73, 0.04, 1, 0.6, 1.6), '#1A0F08'],
    ]),
  };
}

export interface NpcState {
  path: number;
  pause: number;
  heading: number;
  waveUntil: number;
  greetAfter: number;
  sawWave: number;
  stride: number;
}

function Person({
  npc,
  index,
  actorsRef,
  visible,
  reducedMotion,
  onGreet,
  onWaveBack,
}: {
  npc: Npc;
  index: number;
  actorsRef: RefObject<Actors>;
  visible: boolean;
  reducedMotion: boolean;
  onGreet: (i: number) => void;
  onWaveBack: (i: number) => void;
}) {
  const parts = useMemo(() => figure(npc, index), [npc, index]);
  const root = useRef<THREE.Group>(null);
  const limbs = [useRef<THREE.Group>(null), useRef<THREE.Group>(null), useRef<THREE.Group>(null), useRef<THREE.Group>(null)];
  const state = useRef<NpcState>({ path: 1, pause: index * 0.4, heading: 0, waveUntil: 0, greetAfter: 0, sawWave: 0, stride: 0 });

  useFrame(({ clock }, delta) => {
    const dt = Math.min(delta, 0.05);
    const a = actorsRef.current;
    const me = state.current;
    let here = a.people[index];
    const t = clock.elapsedTime;
    const far = Math.hypot(a.eye.x - here.x, a.eye.z - here.z);
    const near = roomOf(a.eye) === npc.room;

    if (a.waveAt > me.sawWave) {
      me.sawWave = a.waveAt;
      if (near && far < 6) {
        me.waveUntil = t + 2.2;
        onWaveBack(index);
      }
    }
    if (near && far < 1.9 && t > me.greetAfter) {
      me.greetAfter = t + GREET_AGAIN;
      onGreet(index);
    }

    const attending = t < me.waveUntil || (near && far < 1.7);
    let walking = false;
    if (attending) {
      me.heading = Math.atan2(a.eye.x - here.x, a.eye.z - here.z);
    } else if (me.pause > 0) {
      me.pause -= dt;
    } else if (!reducedMotion) {
      const step = stepAlong(here, [npc.path[me.path]], SPEED * dt);
      here = step.pos;
      a.people[index] = here;
      if (step.heading !== null) me.heading = step.heading;
      walking = step.path.length > 0;
      if (!walking) {
        me.path = (me.path + 1) % npc.path.length;
        me.pause = 1.5 + ((index * 7 + me.path * 3) % 4);
      }
    }

    const group = root.current;
    if (!group) return;
    group.position.set(here.x, 0, here.z);
    const turn = Math.atan2(Math.sin(me.heading - group.rotation.y), Math.cos(me.heading - group.rotation.y));
    group.rotation.y += turn * Math.min(1, dt * 7);
    me.stride = walking ? me.stride + dt * 7 : 0;
    const swing = Math.sin(me.stride) * 0.5;
    const [left, right, armL, armR] = limbs.map((l) => l.current);
    if (left) left.rotation.x = swing;
    if (right) right.rotation.x = -swing;
    if (armL) armL.rotation.x = -swing * 0.7;
    if (armR) {
      const waving = t < me.waveUntil;
      armR.rotation.x = waving ? 0 : swing * 0.7;
      armR.rotation.z = waving ? 2.55 + Math.sin(t * 10) * 0.3 : 0.08;
    }
  });

  const cloth = <meshStandardMaterial vertexColors roughness={0.8} emissive="#1A0E07" />;
  return (
    <group ref={root} visible={visible}>
      <mesh geometry={parts.body}>{cloth}</mesh>
      {[-0.09, 0.09].map((x, i) => (
        <group key={x} ref={limbs[i]} position={[x, 0.77, 0]}>
          <mesh geometry={parts.leg}>{cloth}</mesh>
        </group>
      ))}
      {[-0.23, 0.23].map((x, i) => (
        <group key={x} ref={limbs[i + 2]} position={[x, 1.33, 0]}>
          <mesh geometry={i === 0 && parts.carrying ? parts.carrying : parts.arm}>{cloth}</mesh>
        </group>
      ))}
    </group>
  );
}

export function Npcs({
  seen,
  ...props
}: {
  actorsRef: RefObject<Actors>;
  seen: ReadonlySet<RoomId>;
  reducedMotion: boolean;
  onGreet: (i: number) => void;
  onWaveBack: (i: number) => void;
}) {
  return (
    <>
      {NPCS.map((npc, i) => (
        <Person key={npc.name} npc={npc} index={i} visible={seen.has(npc.room)} {...props} />
      ))}
    </>
  );
}
