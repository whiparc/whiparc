'use client';

// The staff who stay put: sat at consoles and tables, or stood at a bench.
// Each body in each activity is posed once into a short loop of shapes, then
// drawn as instances, so a full gallery costs no more draw calls than one face.
// Near you they are the full body; further off, and on phones, the light one.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { DRACO, PEOPLE_URL, clothMaterial, rimLit } from './models';

export type Pose = 'sit' | 'type' | 'eat' | 'work' | 'idle' | 'idle_hold';

export interface Member {
  x: number;
  z: number;
  /** The floor under them, or for a seated pose the top of their seat. */
  y: number;
  /** Which way they face; 0 is +z. */
  yaw: number;
  look: string;
  pose: Pose;
  /** Larger than life: a statue. */
  size?: number;
}

/** Shapes in each loop; the last runs back into the first. */
const FRAMES = 8;
/** Metres within which the full body is drawn. */
const NEAR = 7;
/** Seat height the sitting clips are built for. */
const SEAT = 0.43;
const SEATED: ReadonlySet<Pose> = new Set(['sit', 'type', 'eat']);

interface Loop {
  geometry: THREE.BufferGeometry;
  seconds: number;
}

/** Baked once and kept: coming back to a space costs nothing. */
const baked = new Map<string, Loop>();
let rig: THREE.Object3D | null = null;

function bake(scene: THREE.Object3D, clips: THREE.AnimationClip[], mesh: string, pose: Pose): Loop | null {
  const key = `${mesh}:${pose}`;
  const known = baked.get(key);
  if (known) return known;
  rig ??= clone(scene);
  const body = rig.getObjectByName(mesh) as THREE.SkinnedMesh | undefined;
  const clip = clips.find((c) => c.name === pose);
  if (!body?.isSkinnedMesh || !clip) return null;
  const mixer = new THREE.AnimationMixer(rig);
  mixer.clipAction(clip).play();
  const source = body.geometry;
  const count = source.attributes.position.count;
  const point = new THREE.Vector3();
  const shapes: Array<{ position: Float32Array; normal: Float32Array }> = [];
  for (let frame = 0; frame < FRAMES; frame += 1) {
    mixer.setTime((clip.duration * frame) / FRAMES);
    rig.updateMatrixWorld(true);
    body.skeleton.update();
    const position = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      point.fromBufferAttribute(source.attributes.position, i);
      body.applyBoneTransform(i, point).applyMatrix4(body.matrixWorld);
      point.toArray(position, i * 3);
    }
    const posed = new THREE.BufferGeometry();
    posed.setIndex(source.index);
    posed.setAttribute('position', new THREE.BufferAttribute(position, 3));
    posed.computeVertexNormals();
    shapes.push({ position, normal: posed.attributes.normal.array as Float32Array });
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(rig);
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(source.index);
  geometry.setAttribute('position', new THREE.BufferAttribute(shapes[0].position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(shapes[0].normal, 3));
  geometry.setAttribute('color', source.attributes.color);
  const delta = (name: 'position' | 'normal') => shapes.slice(1).map((s) => new THREE.BufferAttribute(s[name].map((v, i) => v - shapes[0][name][i]), 3));
  geometry.morphAttributes.position = delta('position');
  geometry.morphAttributes.normal = delta('normal');
  geometry.morphTargetsRelative = true;
  geometry.computeBoundingSphere();
  const loop = { geometry, seconds: clip.duration };
  baked.set(key, loop);
  return loop;
}

interface Ready {
  k: string;
  members: Member[];
  light: Loop;
  full: Loop | null;
}

/** One body doing one thing, however many are doing it. */
function Group({ full, light, members, phone, still, material }: { full: Loop | null; light: Loop; members: Member[]; phone: boolean; still: boolean; material: THREE.Material }) {
  const near = useRef<THREE.InstancedMesh>(null);
  const far = useRef<THREE.InstancedMesh>(null);
  const [proxy] = useState(() => ({ morphTargetInfluences: new Array<number>(FRAMES - 1).fill(0) }) as unknown as THREE.Mesh);
  const placed = useMemo(
    () =>
      members.map((m) => {
        const dummy = new THREE.Object3D();
        dummy.position.set(m.x, SEATED.has(m.pose) ? m.y - SEAT : m.y, m.z);
        dummy.rotation.y = m.yaw;
        dummy.scale.setScalar(m.size ?? 1);
        dummy.updateMatrix();
        return dummy.matrix.clone();
      }),
    [members],
  );
  // Both sets need their shape table before the first draw.
  useLayoutEffect(() => {
    for (const mesh of [near.current, far.current]) {
      if (!mesh) continue;
      members.forEach((_, i) => {
        mesh.setMatrixAt(i, placed[i]);
        mesh.setMorphAt(i, proxy);
      });
      mesh.count = 0;
    }
  }, [members, placed, proxy]);

  useFrame(({ clock, camera }) => {
    const influences = proxy.morphTargetInfluences!;
    let close = 0;
    let away = 0;
    members.forEach((m, i) => {
      const full_ = !phone && near.current !== null && Math.hypot(camera.position.x - m.x, camera.position.z - m.z) < NEAR;
      const mesh = full_ ? near.current : far.current;
      if (!mesh) return;
      const slot = full_ ? close++ : away++;
      // Everyone a little out of step with their neighbour.
      const seconds = full?.seconds ?? light.seconds;
      const at = still ? 0 : ((clock.elapsedTime / seconds + i * 0.37) % 1) * FRAMES;
      const from = Math.floor(at);
      const k = at - from;
      influences.fill(0);
      if (from > 0) influences[from - 1] = 1 - k;
      if (from < FRAMES - 1) influences[from] = k;
      mesh.setMatrixAt(slot, placed[i]);
      mesh.setMorphAt(slot, proxy);
    });
    for (const [mesh, n] of [
      [near.current, close],
      [far.current, away],
    ] as const) {
      if (!mesh) continue;
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.morphTexture) mesh.morphTexture.needsUpdate = true;
    }
  });

  const none = () => null;
  return (
    <>
      {full && !phone && <instancedMesh ref={near} args={[full.geometry, material, members.length]} raycast={none} frustumCulled={false} dispose={null} />}
      <instancedMesh ref={far} args={[light.geometry, material, members.length]} raycast={none} frustumCulled={false} dispose={null} />
    </>
  );
}

const onPhone = () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

/** `bronze` casts them all in one colour, for statues. */
export function Crowd({ people, still = false, bronze }: { people: Member[]; still?: boolean; bronze?: string }) {
  const gltf = useGLTF(PEOPLE_URL, DRACO);
  const [phone] = useState(onPhone);
  const material = useMemo(() => (bronze ? rimLit(new THREE.MeshStandardMaterial({ color: bronze, roughness: 0.38, metalness: 0.55 }), 0.22) : clothMaterial()), [bronze]);
  // The list is written out in the space, so go by what is in it.
  const key = people.map((p) => `${p.look}${p.pose}${p.x.toFixed(1)},${p.z.toFixed(1)}`).join();
  // Posing a body takes a moment, so they are done one a tick and each appears
  // as it is ready, and walking into a full room never stalls.
  const [groups, setGroups] = useState<Ready[]>([]);
  useEffect(() => {
    // A phone shows about two in three, but never leaves the first few seats empty.
    const shown = phone && people.length > 3 ? people.filter((_, i) => i < 3 || i % 3 !== 2) : people;
    const by = new Map<string, Member[]>();
    for (const p of shown) {
      const k = `${p.look}:${p.pose}`;
      by.set(k, [...(by.get(k) ?? []), p]);
    }
    const todo = [...by];
    const ready: Ready[] = [];
    let timer = 0;
    const step = () => {
      const next = todo.shift();
      if (!next) return;
      const [k, members] = next;
      const { look, pose } = members[0];
      const light = bake(gltf.scene, gltf.animations, `${look}_lod`, pose);
      if (light) ready.push({ k, members, light, full: phone ? null : bake(gltf.scene, gltf.animations, look, pose) });
      setGroups([...ready]);
      timer = window.setTimeout(step, 24);
    };
    timer = window.setTimeout(step, 24);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for the list
  }, [key, phone, gltf]);
  return (
    <group userData={{ dynamic: true }}>
      {groups.map((g) => (
        <Group key={`${g.k}${g.members.length}`} full={g.full} light={g.light} members={g.members} phone={phone} still={still} material={material} />
      ))}
    </group>
  );
}
