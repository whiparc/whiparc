// Small writes to things the frame loop moves, outside React's render.

import type * as THREE from 'three';

export function rest(object: THREE.Object3D | null, axis: 'x' | 'y' | 'z', angle: number) {
  if (object) object.rotation[axis] = angle;
}

export function animate<T extends object, K extends keyof T>(target: T | null, key: K, value: T[K]) {
  if (target) target[key] = value;
}
