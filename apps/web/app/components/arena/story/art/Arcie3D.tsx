'use client';

// Arcie as the boards draw them: a yellow retro TV with rabbit ears, two knobs,
// thin arms with cream gloves and legs in brown boots, rigged in Blender. The
// face is the 2D Arcie's own artwork on the glass.

import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { useAnimations, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { FaceName } from '../../arciePoses';
import { FACE_CANVAS, drawFace } from '../arcieFace';
import { floorY, pathBetween, roomOf, stepAlong, surfaceAt } from '../storyLogic';
import { ARCIE_SPOTS, type ArcieSpot } from '../things';
import type { Actors, Phase } from '../StoryScene';
import { ARCIE_RIGHT_ARM, ARCIE_URL, DRACO, clothMaterial, crossfade, onlyBones, playAt } from './models';
import { ContactShadow } from './parts';

const ARCIE_SPEED = 1.7;
/** Metres a second the walk clip covers: a 0.35 m step every 0.28 s. */
const STRIDE_SPEED = 1.25;
/** Seconds you stand still before he finds something to lean, sit or point at. */
const SETTLE_AFTER = 3.5;
/** From his feet to the underside of the set, so he sits on a top and not in it. */
const SEAT_DROP = 0.34;
/** How long one action takes to give way to the next. */
const STAND_SECONDS = 0.8;

export function Arcie3D({
  actorsRef,
  phase,
  face,
  talking,
  speaking,
  celebrating,
  reducedMotion,
  children,
}: {
  actorsRef: RefObject<Actors>;
  phase: Phase;
  face: FaceName;
  talking: boolean;
  speaking: boolean;
  celebrating: boolean;
  reducedMotion: boolean;
  /** What rides above their head. */
  children?: ReactNode;
}) {
  const gltf = useGLTF(ARCIE_URL, DRACO);
  const [model] = useState(() => {
    const copy = clone(gltf.scene) as THREE.Group;
    const material = clothMaterial(0.6);
    copy.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      mesh.material = material;
      mesh.raycast = () => {};
      mesh.frustumCulled = false;
    });
    return copy;
  });
  const clips = useMemo(() => gltf.animations.map((c) => (c.name === 'wave' ? onlyBones(c, ARCIE_RIGHT_ARM) : c)), [gltf]);
  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const playing = useRef<THREE.AnimationAction | null>(null);
  const screen = useRef<THREE.MeshBasicMaterial | null>(null);
  const drawn = useRef('');
  const height = useRef<number | null>(null);
  const squash = useRef(0);
  const waveSeen = useRef(-1e9);
  const settle = useRef<{ spot: ArcieSpot | null; blend: number; stillSince: number; last: { x: number; z: number }; standing: number; seat: [number, number, number] }>({ spot: null, blend: 0, stillSince: 0, last: { x: 0, z: 0 }, standing: 0, seat: [0, 0, 0] });
  const { actions } = useAnimations(clips, body);
  useEffect(() => {
    playing.current = null;
  }, [actions]);

  // The glass is drawn here and rides on the body bone.
  useEffect(() => {
    const bone = model.getObjectByName('body');
    if (!bone) return;
    const canvas = document.createElement('canvas');
    canvas.width = FACE_CANVAS.width;
    canvas.height = FACE_CANVAS.height;
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshBasicMaterial({ map, toneMapped: false });
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.37, 0.335), material);
    glass.raycast = () => {};
    model.updateWorldMatrix(true, true);
    const world = model.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(-0.075, 0.61, 0.2255));
    bone.matrixWorld.clone().invert().multiply(world).decompose(glass.position, glass.quaternion, glass.scale);
    bone.add(glass);
    screen.current = material;
    drawn.current = '';
    return () => {
      glass.removeFromParent();
      glass.geometry.dispose();
      material.dispose();
      map.dispose();
      screen.current = null;
    };
  }, [model]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    const a = actorsRef.current;
    const walking = a.arciePath.length > 0;

    if (walking) {
      // Out in the building they hurry to keep up with you.
      const behind = phase === 'hub' && Math.hypot(a.eye.x - a.arcie.x, a.eye.z - a.arcie.z) > 4;
      const next = stepAlong(a.arcie, a.arciePath, ARCIE_SPEED * (behind ? 2.4 : 1) * dt);
      a.arcie = next.pos;
      a.arciePath = next.path;
      if (next.heading !== null) a.heading = next.heading;
    }

    const group = root.current;
    const inner = body.current;
    if (!group || !inner) return;

    // Into the handler unit: a hop from where they stand to its glass.
    const diving = phase === 'dive';
    if (diving) {
      const toward = 1 - Math.exp(-dt * 5);
      a.arcie = {
        x: a.arcie.x + (a.unit[0] - a.arcie.x) * toward,
        z: a.arcie.z + (a.unit[2] + 0.3 - a.arcie.z) * toward,
      };
    }

    // Stand still a while and he makes himself at home.
    const idle = settle.current;
    if (Math.hypot(a.eye.x - idle.last.x, a.eye.z - idle.last.z) > 0.15 || phase !== 'hub') {
      idle.last.x = a.eye.x;
      idle.last.z = a.eye.z;
      idle.stillSince = t;
    }
    if (idle.spot && (walking || phase !== 'hub' || Math.hypot(a.eye.x - idle.spot.floor.x, a.eye.z - idle.spot.floor.z) > 3.4)) {
      if (idle.spot.clip === 'sit') idle.standing = t + STAND_SECONDS;
      idle.spot = null;
    }
    if (!idle.spot && !walking && !a.deck && phase === 'hub' && !talking && surfaceAt(a.arcie) === 0 && t - idle.stillSince > SETTLE_AFTER) {
      const room = roomOf(a.eye);
      const spot = ARCIE_SPOTS.find((s) => s.room === room);
      if (spot && Math.hypot(a.eye.x - spot.floor.x, a.eye.z - spot.floor.z) < 2.7) {
        if (Math.hypot(a.arcie.x - spot.floor.x, a.arcie.z - spot.floor.z) < 0.25) idle.spot = spot;
        else if (Math.hypot(a.arcie.x - spot.floor.x, a.arcie.z - spot.floor.z) < 5) a.arciePath = pathBetween(a.arcie, spot.floor);
      }
    }
    const perched = idle.spot;
    if (perched?.perch) idle.seat = perched.perch;
    idle.blend = reducedMotion ? (perched?.perch ? 1 : 0) : idle.blend + ((perched?.perch ? 1 : 0) - idle.blend) * (1 - Math.exp(-dt * 7));

    // Up on a desk or table, down on the floor: a hop between the two.
    const surface = a.lift === null ? surfaceAt(a.arcie) : 0;
    height.current = height.current === null || reducedMotion ? surface : height.current + (surface - height.current) * (1 - Math.exp(-dt * 9));
    group.position.set(a.arcie.x, (a.lift ?? floorY(a.arcie)) + height.current, a.arcie.z);
    // Full height on the floor; smaller up on a desk, where the boards put them.
    group.scale.setScalar(1 - 0.3 * Math.min(1, height.current / 0.7) - 0.2 * idle.blend);
    if (idle.blend > 0.001) {
      const [px, py, pz] = idle.seat;
      const k = idle.blend;
      group.position.x += (px - group.position.x) * k;
      group.position.z += (pz - group.position.z) * k;
      // An arc over the edge on the way up and down.
      group.position.y += (py - SEAT_DROP * group.scale.y - group.position.y + floorY(a.arcie)) * k + Math.sin(k * Math.PI) * 0.25;
    }

    // They walk facing where they are going, and turn their screen to you when they stop.
    const toCamera = Math.atan2(state.camera.position.x - a.arcie.x, state.camera.position.z - a.arcie.z);
    const aim = perched?.at ? Math.atan2(perched.at.x - a.arcie.x, perched.at.z - a.arcie.z) + 1.02 : (perched?.yaw ?? toCamera);
    const wanted = walking ? a.heading : perched ? aim : toCamera;
    const turn = Math.atan2(Math.sin(wanted - group.rotation.y), Math.cos(wanted - group.rotation.y));
    group.rotation.y += turn * (reducedMotion ? 1 : 1 - Math.exp(-dt * 8));

    const still = reducedMotion;
    // Wave at them and they spin round and wave back.
    const waved = (performance.now() - a.arcieWaveAt) / 1000;
    inner.rotation.y = !still && waved < 0.8 ? (waved / 0.8) * Math.PI * 2 : 0;
    if (a.arcieWaveAt > waveSeen.current) {
      waveSeen.current = a.arcieWaveAt;
      if (waved < 1) actions.wave?.reset().setLoop(THREE.LoopRepeat, 2).setEffectiveWeight(60).fadeIn(0.15).play();
    }
    if (waved > 2.2) actions.wave?.fadeOut(0.2);

    // A look about now and then while he waits.
    const name = walking ? 'walk' : celebrating ? 'cheer' : perched ? perched.clip : t < idle.standing ? 'stand_up' : talking ? 'talk' : t % 13 > 9.4 ? 'look' : 'idle';
    const want = actions[name];
    if (want) {
      playAt(want, walking ? ARCIE_SPEED / STRIDE_SPEED : still ? 0 : 1);
      playing.current = crossfade(playing.current, want, 0.2);
    }
    inner.position.y = diving ? 0.45 : 0;

    // Squash and stretch: stretch while rising to a desk, settle on landing.
    const rise = surface - (height.current ?? surface);
    const hop = still ? 0 : walking ? Math.sin(t * 22.4) * 0.025 : celebrating ? Math.sin(t * 14) * 0.07 : 0;
    squash.current += (rise * 0.35 + hop - squash.current) * Math.min(1, dt * 18);
    const s = Math.max(-0.16, Math.min(0.2, squash.current));
    inner.scale.set(1 - s * 0.5, 1 + s, 1 - s * 0.5);

    const blinking = t % 4.8 > 4.65;
    const lips = !speaking ? 'own' : (['shut', 'open', 'own'] as const)[Math.floor(t * 9) % 3];
    const key = `${face}${blinking}${lips}`;
    const material = screen.current;
    if (material?.map && key !== drawn.current) {
      const image = material.map.image as HTMLCanvasElement;
      const g = image.getContext('2d');
      if (g) drawFace(g, face, blinking, lips);
      material.map.needsUpdate = true;
      drawn.current = key;
    }
  });

  return (
    <group ref={root}>
      <ContactShadow at={[0, 0.02, 0]} size={[0.95, 0.7]} />
      <group ref={body}>
        <primitive object={model} />
      </group>
      {children}
    </group>
  );
}
