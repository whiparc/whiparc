'use client';

import type { Vec3 } from '../storyLogic';
import { AMBER, BRASS, BRASS_LIGHT, Block, CRT, Glow, WALNUT } from './parts';

/** A handler unit: walnut bezel, two knobs, amber glass, facing +z. */
export function Unit({ at, restored = false }: { at: Vec3; restored?: boolean }) {
  return (
    <group position={at}>
      <Block at={[0, 0, -0.05]} size={[0.52, 0.34, 0.1]} color={WALNUT} radius={0.045} />
      <Block at={[-0.045, 0, 0.006]} size={[0.36, 0.26, 0.012]} color={CRT} />
      <mesh position={[-0.045, 0, 0.015]}>
        <planeGeometry args={[0.32, 0.22]} />
        <meshBasicMaterial color={restored ? '#1F5B36' : '#9A4424'} toneMapped={false} />
      </mesh>
      {[0.07, -0.02].map((y) => (
        <Block key={y} at={[0.195, y, 0.012]} size={[0.05, 0.05, 0.02]} color={BRASS_LIGHT} radius={0.024} />
      ))}
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * 0.13, 0.25, -0.05]} rotation={[0, 0, -side * 0.45]}>
          <cylinderGeometry args={[0.006, 0.006, 0.18, 6]} />
          <meshStandardMaterial color={BRASS} />
        </mesh>
      ))}
      <Block at={[0, -0.19, -0.04]} size={[0.34, 0.05, 0.16]} color={BRASS} />
      <Glow at={[-0.045, 0, 0.1]} size={[0.62, 0.45]} strength={restored ? 0.1 : 0.22} />
      <mesh visible={false}>
        <boxGeometry args={[0.56, 0.46, 0.2]} />
        <meshBasicMaterial color={AMBER} />
      </mesh>
    </group>
  );
}
