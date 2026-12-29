'use client';

// Arcie as the boards draw them: a yellow retro TV with rabbit ears, two knobs,
// thin arms with white gloves and legs in brown shoes. The face is the 2D
// Arcie's own artwork on the glass.

import { useMemo, useRef, type ReactNode, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import type { FaceName } from '../../arciePoses';
import { FACE_CANVAS, drawFace } from '../arcieFace';
import { stepAlong, surfaceAt } from '../storyLogic';
import type { Actors, Phase } from '../StoryScene';
import { ContactShadow, YELLOW } from './parts';

const ARCIE_SPEED = 1.7;
/** About a third of a door, as on the boards. */
const SIZE = 0.68;
const GOLD = '#E5A92B';
const GLOVE = '#F6EEDC';
const SHOE = '#6B4426';

function tube(points: [number, number, number][], radius: number) {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), 20, radius, 8);
}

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
  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const leftArm = useRef<THREE.Group>(null);
  const rightArm = useRef<THREE.Group>(null);
  const leftLeg = useRef<THREE.Group>(null);
  const rightLeg = useRef<THREE.Group>(null);
  const screen = useRef<THREE.MeshBasicMaterial>(null);
  const drawn = useRef('');
  const height = useRef<number | null>(null);
  const canvas = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = FACE_CANVAS.width;
    c.height = FACE_CANVAS.height;
    return c;
  }, []);
  const shapes = useMemo(
    () => ({
      // Each arm is drawn from its shoulder, so it can swing about it.
      arm: tube([[0, 0, 0], [0.14, -0.03, 0.02], [0.2, -0.13, 0.03], [0.2, -0.24, 0.04]], 0.022),
      leg: tube([[0, 0, 0], [0.012, -0.13, 0], [0, -0.27, 0]], 0.022),
    }),
    [],
  );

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

    // They walk facing where they are going, and turn their screen to you when they stop.
    const toCamera = Math.atan2(state.camera.position.x - a.arcie.x, state.camera.position.z - a.arcie.z);
    const wanted = walking ? a.heading : toCamera;
    const turn = Math.atan2(Math.sin(wanted - group.rotation.y), Math.cos(wanted - group.rotation.y));
    group.rotation.y += turn * (reducedMotion ? 1 : 1 - Math.exp(-dt * 8));

    const still = reducedMotion;
    // Wave at them and they spin round and wave back.
    const waved = (performance.now() - a.arcieWaveAt) / 1000;
    const cheering = celebrating || waved < 2.4;
    inner.rotation.y = !still && waved < 1 ? waved * Math.PI * 2 : 0;
    const bounce = still
      ? 0
      : cheering
        ? Math.abs(Math.sin(t * 6)) * 0.22
        : walking
          ? Math.abs(Math.sin(t * 9)) * 0.07
          : Math.sin(t * 2.4) * 0.015;
    inner.position.y = bounce + (diving ? 0.45 : 0);

    const step = walking && !still ? Math.sin(t * 9) * 0.55 : 0;
    if (leftLeg.current) leftLeg.current.rotation.x = step;
    if (rightLeg.current) rightLeg.current.rotation.x = -step;

    // Arms: both up to cheer, one waving while talking, swinging on the walk.
    const wave = still ? 0 : Math.sin(t * 5) * 0.22;
    const raise = cheering ? 2.3 : 0;
    if (rightArm.current) {
      rightArm.current.rotation.z = raise || (talking && !walking ? 1.9 + wave : 0);
      rightArm.current.rotation.x = -step * 0.8;
    }
    if (leftArm.current) {
      leftArm.current.rotation.z = raise;
      leftArm.current.rotation.x = step * 0.8;
    }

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

  const plastic = (color: string) => <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.16} roughness={0.45} />;

  return (
    <group ref={root} scale={SIZE}>
      <ContactShadow at={[0, 0.02, 0]} size={[0.85, 0.55]} />
      <group ref={body}>
        {/* The set: a gold back behind a yellow front. */}
        <RoundedBox args={[0.62, 0.5, 0.26]} radius={0.11} smoothness={4} position={[-0.025, 0.6, -0.07]}>
          {plastic(GOLD)}
        </RoundedBox>
        <RoundedBox args={[0.64, 0.5, 0.2]} radius={0.095} smoothness={4} position={[0, 0.58, 0.07]}>
          {plastic(YELLOW)}
        </RoundedBox>
        <RoundedBox args={[0.42, 0.4, 0.03]} radius={0.014} smoothness={3} position={[-0.075, 0.58, 0.172]}>
          <meshStandardMaterial color="#2A1D14" roughness={0.6} />
        </RoundedBox>
        <mesh position={[-0.075, 0.58, 0.189]}>
          <planeGeometry args={[0.37, 0.335]} />
          <meshBasicMaterial ref={screen} toneMapped={false}>
            <canvasTexture attach="map" args={[canvas]} colorSpace={THREE.SRGBColorSpace} />
          </meshBasicMaterial>
        </mesh>
        {[0.69, 0.58].map((y) => (
          <mesh key={y} position={[0.225, y, 0.18]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.038, 0.042, 0.035, 16]} />
            <meshStandardMaterial color="#5A3E2B" roughness={0.5} />
          </mesh>
        ))}
        {[0.48, 0.45, 0.42].map((y) => (
          <mesh key={y} position={[0.225, y, 0.172]}>
            <boxGeometry args={[0.1, 0.012, 0.006]} />
            <meshStandardMaterial color="#A8741C" />
          </mesh>
        ))}

        {/* Rabbit ears on their little dome. */}
        <mesh position={[0, 0.83, 0]} scale={[1, 0.45, 1]}>
          <sphereGeometry args={[0.07, 14, 10]} />
          <meshStandardMaterial color="#5A3E2B" />
        </mesh>
        {[-1, 1].map((side) => (
          <group key={side} position={[side * 0.02, 0.85, 0]} rotation={[0, 0, -side * 0.55]}>
            <mesh position={[0, 0.16, 0]}>
              <cylinderGeometry args={[0.007, 0.007, 0.32, 6]} />
              <meshStandardMaterial color="#8C6A4A" />
            </mesh>
            <mesh position={[0, 0.33, 0]}>
              <sphereGeometry args={[0.025, 10, 8]} />
              {plastic('#E9B98E')}
            </mesh>
          </group>
        ))}

        {[-1, 1].map((side) => (
          <group key={side} position={[side * 0.3, 0.57, 0.03]} scale={[side, 1, 1]}>
            <group ref={side === 1 ? rightArm : leftArm}>
              <mesh geometry={shapes.arm}>{plastic(GOLD)}</mesh>
              <mesh position={[0.2, -0.27, 0.045]}>
                <sphereGeometry args={[0.052, 14, 10]} />
                {plastic(GLOVE)}
              </mesh>
            </group>
          </group>
        ))}

        {[-1, 1].map((side) => (
          <group key={side} ref={side === 1 ? rightLeg : leftLeg} position={[side * 0.13, 0.34, 0.02]}>
            <mesh geometry={shapes.leg}>{plastic(GOLD)}</mesh>
            <mesh position={[side * 0.02, -0.3, 0.035]} scale={[1.15, 0.6, 1.5]}>
              <sphereGeometry args={[0.062, 14, 10]} />
              <meshStandardMaterial color={SHOE} roughness={0.5} />
            </mesh>
          </group>
        ))}
      </group>
      {children}
    </group>
  );
}
