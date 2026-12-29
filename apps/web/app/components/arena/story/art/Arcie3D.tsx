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
import { stepAlong, surfaceAt } from '../storyLogic';
import type { Actors, Phase } from '../StoryScene';
import { ARCIE_RIGHT_ARM, ARCIE_URL, DRACO, clothMaterial, crossfade, onlyBones, playAt } from './models';
import { ContactShadow } from './parts';

const ARCIE_SPEED = 1.7;
/** Metres a second the walk clip covers: a 0.35 m step every 0.28 s. */
const STRIDE_SPEED = 1.25;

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
      const next = stepAlong(a.arcie, a.arciePath, ARCIE_SPEED * dt);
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

    // Up on a desk or table, down on the floor: a hop between the two.
    const surface = surfaceAt(a.arcie);
    height.current = height.current === null || reducedMotion ? surface : height.current + (surface - height.current) * (1 - Math.exp(-dt * 9));
    group.position.set(a.arcie.x, height.current, a.arcie.z);
    // Full height on the floor; smaller up on a desk, where the boards put them.
    group.scale.setScalar(1 - 0.3 * Math.min(1, height.current / 0.7));

    // They walk facing where they are going, and turn their screen to you when they stop.
    const toCamera = Math.atan2(state.camera.position.x - a.arcie.x, state.camera.position.z - a.arcie.z);
    const wanted = walking ? a.heading : toCamera;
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

    const name = walking ? 'walk' : celebrating ? 'cheer' : talking ? 'talk' : 'idle';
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
    const mouthShut = speaking && Math.floor(t * 7) % 2 === 0;
    const key = `${face}${blinking}${mouthShut}`;
    const material = screen.current;
    if (material?.map && key !== drawn.current) {
      const image = material.map.image as HTMLCanvasElement;
      const g = image.getContext('2d');
      if (g) drawFace(g, face, blinking, mouthShut);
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
