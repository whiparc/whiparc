'use client';

// Labels pinned to things in the world. The scene holds only empty anchors; the
// labels are ordinary page elements, moved to their anchor each frame. drei's
// Html gives every label a React root of its own, which React cannot unmount
// cleanly from inside another render.

import { useMemo, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Vec3 } from '../storyLogic';

export type Pins = Map<string, HTMLElement>;

/** Where a label belongs, in the scene. */
export function Anchor({ id, position }: { id: string; position: Vec3 }) {
  return <group name={`pin:${id}`} position={position} />;
}

/** Moves every label over its anchor. Mount it after whatever moves the camera. */
export function Projector({ pinsRef }: { pinsRef: RefObject<Pins> }) {
  const point = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera, scene, size }) => {
    camera.updateMatrixWorld();
    for (const [id, el] of pinsRef.current) {
      const anchor = scene.getObjectByName(`pin:${id}`);
      if (!anchor) continue;
      anchor.getWorldPosition(point).project(camera);
      // Past the far end of the view means it is behind you.
      el.style.setProperty('visibility', point.z < 1 ? 'visible' : 'hidden');
      el.style.setProperty('transform', `translate3d(${((point.x + 1) / 2) * size.width}px, ${((1 - point.y) / 2) * size.height}px, 0)`);
    }
  });
  return null;
}

/** The page element for one anchor. */
export function Label({ id, pinsRef, children }: { id: string; pinsRef: RefObject<Pins>; children: React.ReactNode }) {
  return (
    <div
      className="st-pin"
      ref={(el) => {
        if (!el) return;
        const pins = pinsRef.current;
        pins.set(id, el);
        return () => void pins.delete(id);
      }}
    >
      {children}
    </div>
  );
}
