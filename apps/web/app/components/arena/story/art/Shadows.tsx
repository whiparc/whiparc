'use client';

// One lamp that casts real shadows, hung just under the ceiling of whichever
// room you are in. A single shadow map, so walls above and behind it cost
// nothing, and a low warm light from the floor stands in for bounced light.

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { ROOMS, type RoomId } from '../storyLogic';


/** Solid things cast and take shadows; glows, glass and painted light do not. */
function solid(object: THREE.Object3D) {
  const mesh = object as THREE.Mesh;
  if (!mesh.isMesh) return;
  const material = mesh.material as THREE.Material;
  const lit = material instanceof THREE.MeshStandardMaterial && !material.transparent;
  if (mesh.castShadow === lit && mesh.receiveShadow === lit) return;
  mesh.castShadow = lit;
  mesh.receiveShadow = lit;
}

export function KeyLight({ room }: { room: RoomId }) {
  const scene = useThree((s) => s.scene);
  const light = useRef<THREE.SpotLight>(null);
  const target = useMemo(() => new THREE.Object3D(), []);
  const next = useRef(0);
  const { rect, level, height } = ROOMS[room];
  const { x0, x1, z0, z1 } = rect;
  const hang = level + Math.min(height - 0.3, 6);
  const x = (x0 + x1) / 2;
  // The office is long: light the desk end, where you spend your time.
  const z = room === 'office' ? 1 : (z0 + z1) / 2;

  useEffect(() => {
    target.position.set(x, level, z);
    target.updateMatrixWorld();
  }, [target, x, level, z]);

  // Models and welded scenery arrive over time, so look again now and then.
  useFrame(({ clock }) => {
    if (clock.elapsedTime < next.current) return;
    next.current = clock.elapsedTime + 0.5;
    scene.traverse(solid);
  });

  return (
    <>
      <spotLight
        ref={light}
        position={[x + 2.6, hang, z + (room === 'office' ? 0.3 : 0.8)]}
        target={target}
        angle={1.3}
        penumbra={0.8}
        decay={1}
        intensity={5}
        color="#FFD9A0"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.025}
        shadow-radius={5}
        shadow-camera-near={0.3}
        shadow-camera-far={24}
      />
      {/* Light coming back up off the boards. */}
      <directionalLight position={[0.4, -1, 0.6]} intensity={0.28} color="#D08A50" />
    </>
  );
}
