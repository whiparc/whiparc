// The Blender-built characters (scripts/arena_characters.py) and the soft,
// rim-lit cloth they are drawn with.

import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';

export const PEOPLE_URL = '/arena/story/people.glb';
export const ARCIE_URL = '/arena/story/arcie.glb';
/** The mesh decoder is served by the app itself, copied from three. */
export const DRACO = '/arena/story/draco/';

useGLTF.preload(PEOPLE_URL, DRACO);
useGLTF.preload(ARCIE_URL, DRACO);

/** A warm edge light, strongest where a surface turns away from you. */
export function rimLit(material: THREE.MeshStandardMaterial, strength = 0.5): THREE.MeshStandardMaterial {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      float rim = pow(1.0 - saturate(dot(normalize(vViewPosition), normal)), 3.0);
      totalEmissiveRadiance += vec3(1.0, 0.62, 0.32) * rim * ${strength.toFixed(2)};
      totalEmissiveRadiance += diffuseColor.rgb * 0.12;`,
    );
  };
  material.customProgramCacheKey = () => `rim-${strength}`;
  return material;
}

export const clothMaterial = (strength = 0.45) =>
  rimLit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0 }), strength);

/** The clips named, keeping only the tracks of the bones given. */
export function onlyBones(clip: THREE.AnimationClip, bones: readonly string[]): THREE.AnimationClip {
  const tracks = clip.tracks.filter((t) => bones.includes(t.name.split('.')[0]));
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}

/** The loader drops the dot from a bone's name: upperarm.R arrives as upperarmR. */
export const RIGHT_ARM = ['shoulderR', 'upperarmR', 'forearmR', 'handR'];
export const ARCIE_RIGHT_ARM = ['arm_upR', 'arm_lowR', 'handR'];

/** Moves from one looping action to another without a jump. */
export function crossfade(from: THREE.AnimationAction | null, to: THREE.AnimationAction, seconds = 0.2) {
  if (from === to) return to;
  to.reset().setEffectiveWeight(1).fadeIn(from ? seconds : 0).play();
  from?.fadeOut(seconds);
  return to;
}

/** Sets how fast an action plays. Called every frame, outside React's render. */
export function playAt(action: THREE.AnimationAction, speed: number) {
  action.timeScale = speed;
}

/** Opens a talking mouth: the first shape key, 0 shut to 1 open. */
export function openMouth(mesh: THREE.SkinnedMesh | null, amount: number) {
  if (mesh?.morphTargetInfluences) mesh.morphTargetInfluences[0] = amount;
}
