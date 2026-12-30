'use client';

// You, from inside: there is no head, so your face is never shown. Look down for
// the field jacket, striped tie, brown trousers, black shoes and the handler
// card with your handle. G brings your hand up to wave.

import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { useAnimations, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Actors, Phase } from '../StoryScene';
import { heightAt } from '../storyLogic';
import { DRACO, PEOPLE_URL, RIGHT_ARM, clothMaterial, crossfade, onlyBones, playAt } from './models';
import { ContactShadow, MONO } from './parts';

/** How far behind your eyes your spine stands, so looking down finds your shoes. */
const BEHIND_EYES = 0.34;
/** Nearer while you wave, so your hand is out where you can see it. Nothing else of you shows then. */
const BEHIND_WAVING = 0.02;
const STRIDE_SPEED = 1.4;
const WAVE_SECONDS = 1.1;

function cardTexture(handle: string) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 160;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = '#E9D3A3';
    g.fillRect(0, 0, 256, 160);
    g.fillStyle = '#7A5638';
    g.fillRect(14, 44, 62, 70);
    g.fillStyle = '#5E2A22';
    g.font = `700 24px ${MONO}`;
    g.fillText('HANDLER', 92, 62);
    g.fillStyle = '#1A120B';
    g.font = `700 ${handle.length > 10 ? 19 : 28}px ${MONO}`;
    g.fillText(`@${handle}`.slice(0, 16), 92, 104, 154);
    g.fillRect(14, 134, 228, 4);
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

export function Player({ actorsRef, phase, handle }: { actorsRef: RefObject<Actors>; phase: Phase; handle: string }) {
  const gltf = useGLTF(PEOPLE_URL, DRACO);
  const [body] = useState(() => {
    const copy = clone(gltf.scene) as THREE.Group;
    const material = clothMaterial(0.2);
    const others: THREE.Object3D[] = [];
    copy.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      if (mesh.name !== 'you') return void others.push(mesh);
      mesh.material = material;
      mesh.raycast = () => {};
      mesh.frustumCulled = false;
    });
    others.forEach((o) => o.removeFromParent());
    return copy;
  });
  const clips = useMemo(() => gltf.animations.map((c) => (c.name === 'wave_you' ? onlyBones(c, RIGHT_ARM) : c)), [gltf]);
  const root = useRef<THREE.Group>(null);
  const playing = useRef<THREE.AnimationAction | null>(null);
  const last = useRef({ x: 0, z: 0, wave: -1e9 });
  const { actions } = useAnimations(clips, root);
  useEffect(() => {
    playing.current = null;
  }, [actions]);

  // The card is pinned to the chest, so it rides with the jacket.
  useEffect(() => {
    const chest = body.getObjectByName('chest');
    if (!chest) return;
    const map = cardTexture(handle);
    const card = new THREE.Mesh(new THREE.PlaneGeometry(0.075, 0.047), new THREE.MeshBasicMaterial({ map, color: '#D8D2C4' }));
    card.raycast = () => {};
    body.updateWorldMatrix(true, true);
    const local = new THREE.Matrix4().compose(
      new THREE.Vector3(0.108, 1.215, 0.232),
      // Lying on the chest, top away from you, so you read it looking down.
      new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.95, 0, Math.PI - 0.08)),
      new THREE.Vector3(1, 1, 1),
    );
    // Placed in the model's own space, then handed to the bone.
    const world = body.matrixWorld.clone().multiply(local);
    chest.matrixWorld.clone().invert().multiply(world).decompose(card.position, card.quaternion, card.scale);
    chest.add(card);
    return () => {
      card.removeFromParent();
      card.geometry.dispose();
      card.material.dispose();
      map.dispose();
    };
  }, [body, handle]);

  useFrame((_, delta) => {
    const a = actorsRef.current;
    const group = root.current;
    if (!group) return;
    // The camera shots on the handler unit and the case screen have no you in them.
    group.visible = phase !== 'dive' && phase !== 'win' && phase !== 'case' && !a.seat;
    const waving = performance.now() - a.waveAt < WAVE_SECONDS * 1000 && a.pitch > -0.6;
    const behind = waving ? BEHIND_WAVING : BEHIND_EYES;
    group.position.set(a.eye.x + Math.sin(a.yaw) * behind, a.lift ?? heightAt(a.eye, a.deck), a.eye.z + Math.cos(a.yaw) * behind);
    group.rotation.y = a.yaw + Math.PI;

    const moved = Math.hypot(a.eye.x - last.current.x, a.eye.z - last.current.z);
    const walking = moved > delta * 0.3 && moved < 0.5;
    last.current.x = a.eye.x;
    last.current.z = a.eye.z;
    const want = actions[walking ? 'walk' : 'idle'];
    if (want) {
      playAt(want, walking ? Math.min(1.7, moved / Math.max(delta, 0.001) / STRIDE_SPEED) : 1);
      playing.current = crossfade(playing.current, want);
    }
    if (a.waveAt > last.current.wave) {
      last.current.wave = a.waveAt;
      if (performance.now() - a.waveAt < WAVE_SECONDS * 1000) {
        actions.wave_you?.reset().setLoop(THREE.LoopOnce, 1).setEffectiveWeight(60).play();
      }
    }
  });

  return (
    <group ref={root}>
      <primitive object={body} />
      <ContactShadow at={[0, 0.012, 0.05]} size={[0.7, 0.6]} />
    </group>
  );
}
