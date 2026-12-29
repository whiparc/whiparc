'use client';

// You, from inside: there is no head, so your face is never shown. Look down for
// a white shirt, a dark brown tie, a brown jacket, brown trousers and black shoes.

import { useMemo, useRef, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Actors, Phase } from '../StoryScene';
import { ball, box, rod, weldPieces } from './figure';

const SHIRT = '#F4F1EA';
const TIE = '#3A2115';
const JACKET = '#7A5233';
const LAPEL = '#946842';
const TROUSERS = '#57402F';
/** The legs stand a little forward, so looking down finds them and the shoes. */
const STANCE = 0.48;
const LEG = 0.95;
const SKIN = '#C9946A';
const WAVE_SECONDS = 1.8;

export function Player({ actorsRef, phase }: { actorsRef: RefObject<Actors>; phase: Phase }) {
  const root = useRef<THREE.Group>(null);
  const legs = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)];
  const arms = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)];
  const last = useRef({ x: 0, z: 0, stride: 0 });

  const parts = useMemo(() => {
    // Built to be seen from above: the chest is tipped back so shirt and tie face
    // you, with the belt, legs and shoes beyond it.
    const chest = (g: THREE.BufferGeometry) => g.rotateX(0.85).translate(0, 1.08, 0.12);
    const vee = new THREE.Shape([new THREE.Vector2(-0.14, 0.182), new THREE.Vector2(0.14, 0.182), new THREE.Vector2(0, -0.165)]);
    const torso = weldPieces([
      [chest(box(0.44, 0.36, 0.13, 0, 0, 0)), JACKET],
      [chest(box(0.045, 0.39, 0.012, -0.095, 0.008, -0.072, 0, -0.38)), LAPEL],
      [chest(box(0.045, 0.39, 0.012, 0.095, 0.008, -0.072, 0, 0.38)), LAPEL],
      [chest(ball(0.012, 0, -0.17, -0.07)), '#2A1D14'],
      [box(0.36, 0.045, 0.14, 0, 0.885, 0.07), '#1A120B'],
      [box(0.065, 0.04, 0.015, 0, 0.885, -0.004), '#E0B45A'],
    ]);
    // Kept apart so the white stays white in the lamplight.
    const front = weldPieces([[chest(new THREE.ShapeGeometry(vee).rotateY(Math.PI).translate(0, 0, -0.067)), SHIRT]]);
    const tie = weldPieces([
      [chest(box(0.042, 0.27, 0.008, 0, 0.0, -0.072)), TIE],
      [chest(box(0.056, 0.04, 0.012, 0, 0.152, -0.074)), TIE],
    ]);
    const leg = weldPieces([
      [rod(0.082, 0.062, LEG, 0, -LEG / 2, 0, 10), TROUSERS],
      [box(0.014, LEG - 0.04, 0.014, 0, -LEG / 2, -0.074), '#8A6848'],
    ]);
    const shoe = weldPieces([
      [ball(0.078, 0, 0, -0.08, 1, 0.66, 1.85), '#0B0807'],
      [box(0.145, 0.022, 0.28, 0, -0.042, -0.07), '#050403'],
      [ball(0.024, -0.02, 0.048, -0.14, 0.8, 0.35, 1.9), '#C9C2B8'],
    ]);
    const arm = weldPieces([
      [rod(0.062, 0.046, 0.52, 0, -0.26, 0), JACKET],
      [rod(0.044, 0.044, 0.035, 0, -0.535, 0), SHIRT],
      [ball(0.048, 0, -0.6, 0, 0.8, 1.15, 0.6), SKIN],
      [ball(0.016, 0.042, -0.585, -0.008, 1, 1.8, 1), SKIN],
    ]);
    return { torso, front, tie, leg, shoe, arm };
  }, []);

  useFrame((state, delta) => {
    const a = actorsRef.current;
    const group = root.current;
    if (!group) return;
    // The camera shots on the handler unit and the case screen have no you in them.
    group.visible = phase !== 'dive' && phase !== 'win' && phase !== 'case';
    group.position.set(a.eye.x, 0, a.eye.z);
    group.rotation.y = a.yaw;

    const moved = Math.hypot(a.eye.x - last.current.x, a.eye.z - last.current.z);
    const walking = moved > delta * 0.3 && moved < 0.5;
    last.current.x = a.eye.x;
    last.current.z = a.eye.z;
    last.current.stride = walking ? last.current.stride + moved * 4.2 : 0;
    const swing = Math.sin(last.current.stride) * 0.42;
    legs.forEach((leg, i) => leg.current && (leg.current.rotation.x = STANCE + (i ? -swing : swing)));

    const since = (performance.now() - a.waveAt) / 1000;
    const waving = since < WAVE_SECONDS;
    arms.forEach((arm, i) => {
      if (!arm.current) return;
      const up = i === 1 && waving;
      const wantX = up ? 2.15 : (i ? swing : -swing) * 0.6;
      arm.current.rotation.x += (wantX - arm.current.rotation.x) * Math.min(1, delta * 12);
      arm.current.rotation.z = up ? Math.sin(state.clock.elapsedTime * 11) * 0.3 : (i ? 1 : -1) * 0.05;
      // A waving arm is held out ahead, or the hand would fill the view.
      const k = Math.min(1, delta * 12);
      arm.current.position.x += ((i ? 1 : -1) * (up ? 0.36 : 0.3) - arm.current.position.x) * k;
      arm.current.position.y += ((up ? 1.2 : 1.31) - arm.current.position.y) * k;
      arm.current.position.z += ((up ? -0.36 : 0.14) - arm.current.position.z) * k;
    });
  });

  const cloth = <meshStandardMaterial vertexColors roughness={0.75} emissive="#1E120A" />;
  return (
    <group ref={root}>
      <mesh geometry={parts.front} raycast={() => null}>
        <meshStandardMaterial vertexColors roughness={0.6} emissive="#55504A" />
      </mesh>
      <mesh geometry={parts.tie} raycast={() => null}>
        <meshStandardMaterial vertexColors roughness={0.5} />
      </mesh>
      <mesh geometry={parts.torso} raycast={() => null}>
        <meshStandardMaterial vertexColors roughness={0.75} emissive="#201008" />
      </mesh>
      {[-0.115, 0.115].map((x, i) => (
        <group key={x} ref={legs[i]} position={[x, 0.87, 0.02]} rotation-x={STANCE}>
          <mesh geometry={parts.leg} raycast={() => null}>{cloth}</mesh>
          {/* The shoe stays flat on the floor whatever the leg does. */}
          <mesh geometry={parts.shoe} position={[0, -LEG, 0]} rotation-x={-STANCE} raycast={() => null}>
            <meshStandardMaterial vertexColors metalness={0.55} roughness={0.18} />
          </mesh>
        </group>
      ))}
      {[-0.3, 0.3].map((x, i) => (
        <group key={x} ref={arms[i]} position={[x, 1.31, 0.14]}>
          <mesh geometry={parts.arm} raycast={() => null}>{cloth}</mesh>
        </group>
      ))}
    </group>
  );
}
