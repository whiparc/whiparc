'use client';

// The small things that move by themselves, and the office's two surprises.

import { useMemo, useRef, useState, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Actors } from '../StoryScene';
import { DESK_TOP, type Vec3 } from '../storyLogic';
import { ball, box, rod, weldPieces } from './figure';
import { BRASS, BRASS_LIGHT, Block, Glow, PAPER, Sign, WALNUT } from './parts';

/** A slow exhaust fan in a round brass housing, facing +z before it is turned. */
export function Fan({ at, turn = 0, still }: { at: Vec3; turn?: number; still: boolean }) {
  const blades = useRef<THREE.Mesh>(null);
  const shape = useMemo(
    () =>
      weldPieces([
        ...[0, 1, 2, 3].map(
          (i) => [new THREE.BoxGeometry(0.15, 0.3, 0.012).rotateY(0.45).translate(0, 0.17, 0).rotateZ((i * Math.PI) / 2), '#8C7560'] as [THREE.BufferGeometry, string],
        ),
        [ball(0.06, 0, 0, 0.01), BRASS_LIGHT],
      ]),
    [],
  );
  useFrame((_, delta) => {
    if (blades.current && !still) blades.current.rotation.z += Math.min(delta, 0.05) * 1.4;
  });
  return (
    <group position={at} rotation={[0, turn, 0]}>
      <mesh position={[0, 0, 0.01]}>
        <circleGeometry args={[0.38, 24]} />
        <meshStandardMaterial color="#0E0B08" />
      </mesh>
      <mesh position={[0, 0, 0.05]}>
        <torusGeometry args={[0.38, 0.035, 8, 32]} />
        <meshStandardMaterial color={BRASS} emissive={BRASS} emissiveIntensity={0.15} metalness={0.5} roughness={0.35} />
      </mesh>
      <mesh ref={blades} geometry={shape} position={[0, 0, 0.05]} userData={{ dynamic: true }}>
        <meshStandardMaterial vertexColors metalness={0.3} roughness={0.5} />
      </mesh>
    </group>
  );
}

/** A tube light on its way out: mostly on, now and then a stutter. */
export function TubeLight({ at, still }: { at: Vec3; still: boolean }) {
  const tube = useRef<THREE.MeshBasicMaterial>(null);
  const glow = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime % 5.3;
    const stutter = !still && t > 4.2 && Math.sin(t * 61) * Math.sin(t * 23) > 0;
    tube.current?.color.set(stutter ? '#3A3428' : '#FFF3D0');
    if (glow.current) glow.current.visible = !stutter;
  });
  return (
    <group position={at} userData={{ dynamic: true }}>
      <Block at={[0, 0.06, 0]} size={[1.5, 0.05, 0.16]} color={WALNUT} />
      <mesh rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.035, 0.035, 1.36, 10]} />
        <meshBasicMaterial ref={tube} color="#FFF3D0" toneMapped={false} />
      </mesh>
      <group ref={glow}>
        <Glow at={[0, -0.05, 0]} size={[2.2, 0.6]} strength={0.4} />
      </group>
    </group>
  );
}

/** Loose sheets held at one end by a brass paperweight, lifting in the draught. */
export function Papers({ at, turn = 0, still }: { at: Vec3; turn?: number; still: boolean }) {
  const sheets = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (still) return;
    sheets.current?.children.forEach((sheet, i) => {
      const gust = Math.max(0, Math.sin(clock.elapsedTime * 1.3 + at[0] + i)) ** 3;
      sheet.rotation.z = gust * (0.18 + i * 0.1) + Math.max(0, Math.sin(clock.elapsedTime * 13 + i * 2)) * gust * 0.08;
    });
  });
  return (
    <group position={at} rotation={[0, turn, 0]}>
      <group ref={sheets} userData={{ dynamic: true }}>
        {[0, 1, 2].map((i) => (
          <group key={i} position={[-0.12, 0.004 + i * 0.003, (i - 1) * 0.015]} rotation={[0, (i - 1) * 0.09, 0]}>
            <mesh position={[0.13, 0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[0.26, 0.19]} />
              <meshStandardMaterial color={i === 1 ? '#E9D3A3' : PAPER} side={THREE.DoubleSide} />
            </mesh>
          </group>
        ))}
      </group>
      <mesh position={[-0.09, 0.035, 0]}>
        <sphereGeometry args={[0.045, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial color={BRASS_LIGHT} emissive={BRASS} emissiveIntensity={0.2} metalness={0.5} roughness={0.3} />
      </mesh>
    </group>
  );
}

/** Every so often the pneumatic tube spits a note into the tray below it. */
export function TubeNote({ still }: { still: boolean }) {
  const note = useRef<THREE.Group>(null);
  const clock = useRef(0);
  useFrame((_, delta) => {
    clock.current = (clock.current + Math.min(delta, 0.05)) % 28;
    const t = clock.current;
    const g = note.current;
    if (!g) return;
    // It waits in the tray between drops.
    const fall = still ? 1 : t < 5 ? 1 : Math.min(1, (t - 5) / 0.7);
    g.position.set(-3.0 + fall * 0.1, 1.45 - fall * fall * 0.49, -0.05);
    g.rotation.set(0, (1 - fall) * 5, t > 5 && fall < 1 ? (1 - fall) * 2 : 0);
  });
  return (
    <group>
      <Block at={[-2.94, 0.92, -0.05]} size={[0.34, 0.05, 0.42]} color={BRASS} />
      <group ref={note} userData={{ dynamic: true }}>
        <mesh rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.035, 0.035, 0.24, 10]} />
          <meshStandardMaterial color={PAPER} emissive={PAPER} emissiveIntensity={0.25} />
        </mesh>
      </group>
    </group>
  );
}

/** Surprise: a cat asleep on the records cabinets. Pet her and she stirs. */
export function Cat({ at, actorsRef }: { at: Vec3; actorsRef: RefObject<Actors> }) {
  const body = useRef<THREE.Group>(null);
  const tail = useRef<THREE.Group>(null);
  const parts = useMemo(
    () => ({
      body: weldPieces([
        [ball(0.17, 0, 0.11, 0, 1.25, 0.68, 1), '#B5723A'],
        [ball(0.095, 0.19, 0.15, 0.07), '#C9854A'],
        [new THREE.ConeGeometry(0.032, 0.07, 6).translate(0.15, 0.25, 0.08), '#8A4F25'],
        [new THREE.ConeGeometry(0.032, 0.07, 6).translate(0.24, 0.25, 0.07), '#8A4F25'],
        [box(0.035, 0.007, 0.007, 0.17, 0.165, 0.165), '#2A1D14'],
        [box(0.035, 0.007, 0.007, 0.23, 0.165, 0.16), '#2A1D14'],
      ]),
      tail: weldPieces([[rod(0.028, 0.035, 0.32, 0, 0, 0).rotateZ(Math.PI / 2).translate(0.15, 0, 0), '#A8652F']]),
    }),
    [],
  );
  useFrame(({ clock }) => {
    const awake = (performance.now() - actorsRef.current.petAt) / 1000 < 3;
    const t = clock.elapsedTime;
    body.current?.scale.set(1, 1 + Math.sin(t * (awake ? 9 : 1.6)) * (awake ? 0.05 : 0.025), 1);
    if (tail.current) tail.current.rotation.y = 0.5 + (awake ? Math.sin(t * 7) * 0.6 : Math.sin(t * 0.7) * 0.08);
  });
  return (
    <group position={at} rotation={[0, Math.PI / 2, 0]} userData={{ dynamic: true }}>
      <group ref={body}>
        <mesh geometry={parts.body}>
          <meshStandardMaterial vertexColors roughness={0.9} />
        </mesh>
      </group>
      <group ref={tail} position={[-0.17, 0.06, 0.07]}>
        <mesh geometry={parts.tail}>
          <meshStandardMaterial vertexColors roughness={0.9} />
        </mesh>
      </group>
    </group>
  );
}

/** Surprise: a rubber stamp nobody can explain. */
export function Stamp({ actorsRef }: { actorsRef: RefObject<Actors> }) {
  const handle = useRef<THREE.Group>(null);
  const [stamped, setStamped] = useState(false);
  useFrame(() => {
    const since = (performance.now() - actorsRef.current.stampAt) / 1000;
    const down = since < 0.5 ? Math.sin((since / 0.5) * Math.PI) : 0;
    if (handle.current) handle.current.position.y = DESK_TOP + 0.1 - down * 0.09;
    if (!stamped && since > 0.25 && since < 1) setStamped(true);
  });
  return (
    <group userData={{ dynamic: true }}>
      <mesh position={[1.0, DESK_TOP + 0.014, 2.36]} rotation={[-Math.PI / 2, 0, 0.1]}>
        <planeGeometry args={[0.26, 0.19]} />
        <meshStandardMaterial color={PAPER} />
      </mesh>
      <group visible={stamped} position={[1.0, DESK_TOP + 0.018, 2.36]} rotation={[-Math.PI / 2, 0, 0.25]}>
        <Sign text="APPROVED" at={[0, 0, 0]} size={[0.2, 0.06]} ink="#B3261E" ground={PAPER} edge="#B3261E" />
      </group>
      <group ref={handle} position={[1.0, DESK_TOP + 0.1, 2.36]}>
        <Block at={[0, -0.055, 0]} size={[0.13, 0.04, 0.09]} color="#5E2A22" />
        <Block at={[0, 0, 0]} size={[0.035, 0.08, 0.035]} color={BRASS} />
        <Block at={[0, 0.055, 0]} size={[0.07, 0.055, 0.07]} color="#7A5638" radius={0.027} />
      </group>
      <Sign text={'?'} at={[1.0, DESK_TOP + 0.006, 2.52]} size={[0.06, 0.06]} ink="#FFB08A" ground="#5E2A22" edge="#5E2A22" />
    </group>
  );
}
