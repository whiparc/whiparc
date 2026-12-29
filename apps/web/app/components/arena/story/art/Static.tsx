'use client';

// Scenery that never moves is welded into a few meshes, so the graphics card
// draws a room in a handful of calls instead of one per plank and knob.
//
// The originals stay in the scene, hidden: clicks still land on them. Anything
// that moves or changes marks itself with userData.dynamic and is left alone;
// `version` says when the rest has changed and must be welded again.

import { useLayoutEffect, useRef, type ReactNode } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type Flat = THREE.MeshStandardMaterial | THREE.MeshBasicMaterial;

/** A material that takes its colour, and its own light, from each corner. */
function weldedMaterial(source: Flat, map: THREE.Texture | null): THREE.Material {
  const common = {
    map,
    vertexColors: true,
    side: source.side,
    transparent: source.transparent,
    opacity: source.opacity,
    depthWrite: source.depthWrite,
    toneMapped: source.toneMapped,
  };
  if (source instanceof THREE.MeshBasicMaterial) return new THREE.MeshBasicMaterial(common);
  const shiny = source.metalness > 0.2;
  const material = new THREE.MeshStandardMaterial({
    ...common,
    metalness: shiny ? 0.45 : 0,
    roughness: shiny ? 0.34 : 0.82,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'attribute vec3 emit;\nvarying vec3 vEmit;\nvoid main() {\nvEmit = emit;');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'varying vec3 vEmit;\nvoid main() {')
      .replace(
        '#include <emissivemap_fragment>',
        // Board light, plus a faint warm edge where surfaces turn away.
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vEmit;\ntotalEmissiveRadiance += diffuseColor.rgb * pow(1.0 - saturate(dot(normalize(vViewPosition), normal)), 3.0) * 0.35;',
      );
  };
  material.customProgramCacheKey = () => 'welded';
  return material;
}

/** One piece in the group's own space, carrying its colour on every corner. */
function baked(mesh: THREE.Mesh, material: Flat, toGroup: THREE.Matrix4): THREE.BufferGeometry | null {
  const source = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  const position = source.getAttribute('position');
  const normal = source.getAttribute('normal');
  if (!position || !normal) return null;
  const count = position.count;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', position.clone());
  geometry.setAttribute('normal', normal.clone());
  const uv = source.getAttribute('uv')?.clone() ?? new THREE.BufferAttribute(new Float32Array(count * 2), 2);
  const repeat = material.map?.repeat;
  if (repeat) for (let i = 0; i < count; i += 1) uv.setXY(i, uv.getX(i) * repeat.x, uv.getY(i) * repeat.y);
  geometry.setAttribute('uv', uv);
  const colour = new Float32Array(count * 3);
  const emit = new Float32Array(count * 3);
  const glow =
    material instanceof THREE.MeshStandardMaterial
      ? material.emissive.clone().multiplyScalar(material.emissiveIntensity)
      : new THREE.Color(0);
  for (let i = 0; i < count; i += 1) {
    material.color.toArray(colour, i * 3);
    glow.toArray(emit, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colour, 3));
  geometry.setAttribute('emit', new THREE.BufferAttribute(emit, 3));
  geometry.applyMatrix4(toGroup.clone().multiply(mesh.matrixWorld));
  source.dispose();
  return geometry;
}

function weld(root: THREE.Group): () => void {
  root.updateWorldMatrix(true, true);
  const toGroup = root.matrixWorld.clone().invert();
  const batches = new Map<string, { material: Flat; parts: THREE.BufferGeometry[]; meshes: THREE.Mesh[] }>();
  const visit = (object: THREE.Object3D) => {
    if (object.userData.dynamic) return;
    const mesh = object as THREE.Mesh;
    const material = mesh.material as Flat;
    const plain = material instanceof THREE.MeshStandardMaterial || material instanceof THREE.MeshBasicMaterial;
    if (mesh.isMesh && plain && mesh.visible && material.visible) {
      const kind = material instanceof THREE.MeshStandardMaterial ? (material.metalness > 0.2 ? 'shiny' : 'matt') : 'lit';
      const key = [kind, material.map?.source.uuid, material.side, material.transparent, material.opacity, material.toneMapped].join();
      const part = baked(mesh, material, toGroup);
      if (part) {
        const batch = batches.get(key) ?? { material, parts: [], meshes: [] };
        batch.parts.push(part);
        batch.meshes.push(mesh);
        batches.set(key, batch);
      }
    }
    object.children.forEach(visit);
  };
  visit(root);

  const made: THREE.Mesh[] = [];
  const hidden: THREE.Mesh[] = [];
  for (const { material, parts, meshes } of batches.values()) {
    const geometry = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    if (!geometry) continue;
    let map: THREE.Texture | null = null;
    if (material.map) {
      map = material.map.clone();
      map.repeat.set(1, 1);
      map.needsUpdate = true;
    }
    const mesh = new THREE.Mesh(geometry, weldedMaterial(material, map));
    mesh.raycast = () => {};
    // Welded pieces must not be welded again.
    mesh.userData.dynamic = true;
    root.add(mesh);
    made.push(mesh);
    for (const original of meshes) {
      // Hiding the material, not the mesh, leaves any children on show.
      original.userData.material = original.material;
      original.material = new THREE.MeshBasicMaterial({ visible: false });
      hidden.push(original);
    }
  }

  return () => {
    for (const mesh of made) {
      root.remove(mesh);
      mesh.geometry.dispose();
      const material = mesh.material as Flat;
      material.map?.dispose();
      material.dispose();
    }
    for (const original of hidden) {
      (original.material as THREE.Material).dispose();
      original.material = original.userData.material as THREE.Material;
    }
  };
}

export function Static({ version = '', children }: { version?: string; children: ReactNode }) {
  const root = useRef<THREE.Group>(null);
  useLayoutEffect(() => (root.current ? weld(root.current) : undefined), [version]);
  return <group ref={root}>{children}</group>;
}
