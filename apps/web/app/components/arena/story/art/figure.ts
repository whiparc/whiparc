// Low-poly people, each moving part welded into one coloured piece.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type Piece = [THREE.BufferGeometry, string];

export function weldPieces(pieces: Piece[]): THREE.BufferGeometry {
  const parts = pieces.map(([geometry, colour]) => {
    const part = geometry.index ? geometry.toNonIndexed() : geometry;
    part.deleteAttribute('uv');
    const count = part.getAttribute('position').count;
    const colours = new Float32Array(count * 3);
    const c = new THREE.Color(colour);
    for (let i = 0; i < count; i += 1) c.toArray(colours, i * 3);
    part.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    return part;
  });
  return mergeGeometries(parts);
}

export const box = (w: number, h: number, d: number, x: number, y: number, z: number, tilt = 0, roll = 0) =>
  new THREE.BoxGeometry(w, h, d).rotateX(tilt).rotateZ(roll).translate(x, y, z);

export const rod = (top: number, bottom: number, h: number, x: number, y: number, z: number, sides = 8) =>
  new THREE.CylinderGeometry(top, bottom, h, sides).translate(x, y, z);

export const ball = (r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) =>
  new THREE.SphereGeometry(r, 12, 8).scale(sx, sy, sz).translate(x, y, z);
