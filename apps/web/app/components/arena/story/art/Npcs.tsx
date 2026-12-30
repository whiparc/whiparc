'use client';

// Staff and travellers going about their rounds. They stop for you, turn their
// heads to you, greet you, and whoever you are facing waves back.

import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { useAnimations, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { NPCS, type Npc } from '../people';
import { floorY, roomOf, stepAlong, type RoomId } from '../storyLogic';
import type { Actors } from '../StoryScene';
import { DRACO, PEOPLE_URL, RIGHT_ARM, clothMaterial, crossfade, onlyBones, openMouth, playAt } from './models';
import { ContactShadow } from './parts';

const SPEED = 0.75;
/** Metres a second the walk clips cover, from their step length and time. */
const STRIDE_SPEED = { walk: 1.4, walk_hold: 1.4, walk_case: 1.4, walk_push: 1.05 };
/** Metres within which a walker is drawn in full. */
const NEAR = 7;
const CLIPS = {
  free: ['idle', 'walk'],
  hold: ['idle_hold', 'walk_hold'],
  case: ['idle_case', 'walk_case'],
  push: ['idle_push', 'walk_push'],
} as const;
/** Seconds before the same person greets you again. */
const GREET_AGAIN = 35;
const UP = new THREE.Vector3(0, 1, 0);

export interface NpcState {
  path: number;
  pause: number;
  heading: number;
  talkUntil: number;
  waveUntil: number;
  greetAfter: number;
  sawWave: number;
  look: number;
}

function Person({
  npc,
  index,
  actorsRef,
  reducedMotion,
  phone,
  onGreet,
  onWaveBack,
}: {
  npc: Npc;
  index: number;
  actorsRef: RefObject<Actors>;
  reducedMotion: boolean;
  phone: boolean;
  onGreet: (i: number) => void;
  onWaveBack: (i: number) => void;
}) {
  const gltf = useGLTF(PEOPLE_URL, DRACO);
  // One skeleton each, and only this person's two bodies: full and light.
  const [body] = useState(() => {
    const copy = clone(gltf.scene) as THREE.Group;
    const material = clothMaterial();
    const others: THREE.Object3D[] = [];
    let mesh: THREE.SkinnedMesh | null = null;
    let light: THREE.SkinnedMesh | null = null;
    copy.traverse((o) => {
      if (!(o as THREE.SkinnedMesh).isSkinnedMesh) return;
      const skinned = o as THREE.SkinnedMesh;
      if (o.name === npc.look) mesh = skinned;
      else if (o.name === `${npc.look}_lod`) light = skinned;
      else return void others.push(o);
      skinned.material = material;
      skinned.raycast = () => {};
    });
    others.forEach((o) => o.removeFromParent());
    return { copy, mesh: mesh as THREE.SkinnedMesh | null, light: light as THREE.SkinnedMesh | null, head: copy.getObjectByName('head') ?? null };
  });
  const clips = useMemo(() => gltf.animations.map((c) => (c.name === 'wave' ? onlyBones(c, RIGHT_ARM) : c)), [gltf]);
  const root = useRef<THREE.Group>(null);
  const playing = useRef<THREE.AnimationAction | null>(null);
  const headRest = useRef(new THREE.Quaternion());
  const turned = useRef(false);
  const state = useRef<NpcState>({ path: 1, pause: index * 0.4, heading: 0, talkUntil: 0, waveUntil: 0, greetAfter: 0, sawWave: 0, look: 0 });
  const spin = useMemo(() => new THREE.Quaternion(), []);

  // Before the clips run: take back last frame's head turn.
  useFrame(() => {
    if (turned.current && body.head) body.head.quaternion.copy(headRest.current);
    turned.current = false;
  });
  const { actions } = useAnimations(clips, root);
  useEffect(() => {
    playing.current = null;
  }, [actions]);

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
      // The person you face, within six metres.
      const facing = (-Math.sin(a.yaw) * (here.x - a.eye.x) - Math.cos(a.yaw) * (here.z - a.eye.z)) / (far || 1);
      if (near && far < 6 && facing > 0.82) {
        me.waveUntil = t + 1.5;
        me.talkUntil = t + 2.4;
        actions.wave?.reset().setLoop(THREE.LoopOnce, 1).setEffectiveWeight(60).fadeIn(0.1).play();
        onWaveBack(index);
      }
    }
    if (near && far < 1.9 && t > me.greetAfter) {
      me.greetAfter = t + GREET_AGAIN;
      me.talkUntil = t + 2.4;
      onGreet(index);
    }

    const attending = t < me.waveUntil || (near && far < 1.7);
    let walking = false;
    if (attending) {
      me.heading = Math.atan2(a.eye.x - here.x, a.eye.z - here.z);
    } else if (me.pause > 0) {
      me.pause -= dt;
    } else if (!reducedMotion) {
      // Slow down before stopping.
      const goal = npc.path[me.path];
      const left = Math.hypot(goal.x - here.x, goal.z - here.z);
      const step = stepAlong(here, [goal], SPEED * Math.min(1, 0.35 + left * 1.4) * dt);
      here = step.pos;
      a.people[index] = here;
      if (step.heading !== null) me.heading = step.heading;
      walking = step.path.length > 0;
      if (!walking) {
        me.path = (me.path + 1) % npc.path.length;
        me.pause = 1.5 + ((index * 7 + me.path * 3) % 4);
      }
    }

    const [idle, walk] = CLIPS[npc.carry];
    const want = actions[walking ? walk : idle];
    if (want) {
      playAt(want, walking ? SPEED / STRIDE_SPEED[walk] : reducedMotion ? 0 : 1);
      playing.current = crossfade(playing.current, want);
    }
    openMouth(body.mesh, t < me.talkUntil ? Math.abs(Math.sin(t * 11)) : 0);

    const group = root.current;
    if (!group) return;
    // The full body close to, the light one further off and on phones.
    const close = !phone && far < NEAR;
    showAs(body.mesh, close);
    showAs(body.light, !close);
    group.position.set(here.x, floorY(here), here.z);
    const turn = Math.atan2(Math.sin(me.heading - group.rotation.y), Math.cos(me.heading - group.rotation.y));
    group.rotation.y += turn * Math.min(1, dt * 7);

    // Heads follow you when you are close.
    const toYou = Math.atan2(a.eye.x - here.x, a.eye.z - here.z) - group.rotation.y;
    const around = Math.atan2(Math.sin(toYou), Math.cos(toYou));
    const wanted = near && far < 4 && Math.abs(around) < 1.6 ? Math.max(-1, Math.min(1, around)) : 0;
    me.look += (wanted - me.look) * Math.min(1, dt * 5);
    if (body.head && Math.abs(me.look) > 0.01) {
      headRest.current.copy(body.head.quaternion);
      body.head.quaternion.multiply(spin.setFromAxisAngle(UP, me.look));
      turned.current = true;
    }
  });

  return (
    <group ref={root}>
      <primitive object={body.copy} />
      <ContactShadow at={[0, 0.015, 0]} size={[0.75, 0.6]} />
    </group>
  );
}

/** Shows or hides a body. Called every frame, outside React's render. */
function showAs(mesh: THREE.SkinnedMesh | null, on: boolean) {
  if (mesh) mesh.visible = on;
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
  const [phone] = useState(() => window.matchMedia('(pointer: coarse)').matches);
  return (
    <>
      {/* Only the people in spaces that are built, and fewer on a phone. */}
      {NPCS.map((npc, i) => seen.has(npc.room) && !(phone && npc.extra) && <Person key={npc.name} npc={npc} index={i} phone={phone} {...props} />)}
    </>
  );
}
