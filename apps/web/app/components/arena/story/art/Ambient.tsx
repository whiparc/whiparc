'use client';

// The small things that move by themselves, as boards 10 and 11 draw and time
// them, and the office's two surprises.

import { useMemo, useRef, useState, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Actors } from '../StoryScene';
import { DESK_TOP, type Vec3 } from '../storyLogic';
import { ball, box, rod, weldPieces, type Piece } from './figure';
import { BRASS, BRASS_LIGHT, Block, Glow, PAPER, Sign, WALNUT } from './parts';
import { play } from '../sfx';
import { softSpot } from './textures';
import { animate, rest } from './motion';

const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);

/** Light falling on the floor past a fan, with the four blades cut out of it. */
function bladeLight() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  if (g) {
    const spot = g.createRadialGradient(128, 128, 10, 128, 128, 126);
    spot.addColorStop(0, 'rgba(255, 200, 130, 0.9)');
    spot.addColorStop(1, 'rgba(255, 170, 90, 0)');
    g.fillStyle = spot;
    g.fillRect(0, 0, 256, 256);
    g.globalCompositeOperation = 'destination-out';
    g.filter = 'blur(5px)';
    for (let i = 0; i < 4; i += 1) {
      g.setTransform(1, 0, 0, 1, 128, 128);
      g.rotate((i * Math.PI) / 2);
      g.beginPath();
      g.ellipse(0, -62, 26, 62, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

function petal() {
  const s = new THREE.Shape();
  s.moveTo(0, 0.03);
  s.bezierCurveTo(0.13, 0.1, 0.13, 0.3, 0.02, 0.32);
  s.bezierCurveTo(-0.08, 0.32, -0.07, 0.14, 0, 0.03);
  return new THREE.ShapeGeometry(s, 10);
}

/** A slow exhaust fan, lit from behind: one turn every 3.3 s. Faces +z before it is turned. */
export function Fan({ at, turn = 0, still }: { at: Vec3; turn?: number; still: boolean }) {
  const blades = useRef<THREE.Group>(null);
  const shaft = useRef<THREE.Mesh>(null);
  const dust = useRef<THREE.Points>(null);
  const light = useMemo(() => bladeLight(), []);
  const blade = useMemo(() => petal(), []);
  const motes = useMemo(() => {
    const p = new Float32Array(40 * 3);
    for (let i = 0; i < 40; i += 1) p.set([rand(-0.6, 0.6), rand(-1.1, 0.2), rand(0.2, 1.3)], i * 3);
    return new THREE.BufferAttribute(p, 3);
  }, []);
  useFrame(({ clock }) => {
    if (still) return;
    const angle = -(clock.elapsedTime / 3.3) * Math.PI * 2;
    rest(blades.current, 'z', angle);
    rest(shaft.current, 'z', -angle);
    rest(dust.current, 'y', Math.sin(clock.elapsedTime * 0.3) * 0.06);
  });
  return (
    <group position={at} rotation={[0, turn, 0]}>
      <mesh position={[0, 0, 0.012]} userData={{ dynamic: true }}>
        <circleGeometry args={[0.37, 32]} />
        <meshBasicMaterial color="#FFD9A0" toneMapped={false} />
      </mesh>
      <Block at={[0, 0.4, 0.03]} size={[0.86, 0.07, 0.06]} color={WALNUT} />
      <Block at={[0, -0.4, 0.03]} size={[0.86, 0.07, 0.06]} color={WALNUT} />
      <Block at={[-0.4, 0, 0.03]} size={[0.07, 0.8, 0.06]} color={WALNUT} />
      <Block at={[0.4, 0, 0.03]} size={[0.07, 0.8, 0.06]} color={WALNUT} />
      {[-0.24, -0.16, -0.08, 0, 0.08, 0.16, 0.24].map((y) => (
        <mesh key={y} position={[0, y, 0.022]}>
          <planeGeometry args={[Math.sqrt(0.1369 - y * y) * 2, 0.008]} />
          <meshBasicMaterial color="#B8862A" />
        </mesh>
      ))}
      <group ref={blades} position={[0, 0, 0.05]} userData={{ dynamic: true }}>
        {[0, 1, 2, 3].map((i) => (
          <mesh key={i} geometry={blade} rotation={[0, 0, (i * Math.PI) / 2]}>
            <meshBasicMaterial color="#140D08" side={THREE.DoubleSide} />
          </mesh>
        ))}
        <mesh position={[0, 0, 0.01]}>
          <circleGeometry args={[0.045, 16]} />
          <meshStandardMaterial color={BRASS_LIGHT} emissive={BRASS} emissiveIntensity={0.3} />
        </mesh>
      </group>
      <mesh position={[0, 0, 0.06]}>
        <torusGeometry args={[0.38, 0.032, 8, 36]} />
        <meshStandardMaterial color={BRASS_LIGHT} emissive={BRASS} emissiveIntensity={0.3} metalness={0.5} roughness={0.3} />
      </mesh>
      <Glow at={[0, 0, 0.14]} size={[1.3, 1.3]} strength={0.25} />
      {/* The blade shadows sweeping the floor. */}
      <group userData={{ dynamic: true }} position={[0, 0.015 - at[1], 1.15]} rotation={[-Math.PI / 2, 0, 0]} scale={[1, 0.72, 1]}>
        <mesh ref={shaft} raycast={() => null}>
          <planeGeometry args={[2.2, 2.2]} />
          <meshBasicMaterial map={light} transparent opacity={0.5} depthWrite={false} blending={THREE.AdditiveBlending} />
        </mesh>
      </group>
      <points ref={dust} raycast={() => null} userData={{ dynamic: true }}>
        <bufferGeometry>
          <primitive attach="attributes-position" object={motes} />
        </bufferGeometry>
        <pointsMaterial color="#FFE2B0" size={0.014} transparent opacity={0.6} depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>
    </group>
  );
}

/**
 * A tube light that needs replacing: steady for 5 to 10 s, then two or three
 * drops, now and then fully off. Its brightness also drives the room's lamp.
 */
export function TubeLight({ at, still, actorsRef }: { at: Vec3; still: boolean; actorsRef: RefObject<Actors> }) {
  const tube = useRef<THREE.MeshBasicMaterial>(null);
  const glow = useRef<THREE.Group>(null);
  const plan = useRef({ next: 3, drops: [] as [number, number][] });
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const p = plan.current;
    if (t > p.next) {
      let from = t;
      p.drops = Array.from({ length: Math.random() < 0.5 ? 2 : 3 }, () => {
        const drop: [number, number] = [from, from + rand(0.04, 0.09)];
        from = drop[1] + rand(0.06, 0.16);
        return drop;
      });
      if (Math.random() < 0.3) p.drops.push([from, from + 0.4]);
      p.next = from + rand(5, 10);
    }
    const off = !still && p.drops.some(([a, b]) => t >= a && t < b);
    // One zap as it drops out.
    if (off && actorsRef.current.tube === 1) play('zap', { at: [at[0], at[2]], reach: 6 });
    actorsRef.current.tube = off ? 0.25 : 1;
    tube.current?.color.set(off ? '#4A4334' : '#FFF3D0');
    if (glow.current) glow.current.visible = !off;
  });
  return (
    <group position={at}>
      <Block at={[0, 0.08, 0]} size={[1.56, 0.07, 0.18]} color={WALNUT} />
      {[-0.7, 0.7].map((x) => (
        <Block key={x} at={[x, 0, 0]} size={[0.05, 0.11, 0.09]} color={BRASS} />
      ))}
      <mesh userData={{ dynamic: true }} position={[0.11, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.037, 0.037, 1.14, 12]} />
        <meshBasicMaterial ref={tube} color="#FFF3D0" toneMapped={false} />
      </mesh>
      {/* The dark end. */}
      <mesh position={[-0.57, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.037, 0.037, 0.22, 12]} />
        <meshBasicMaterial color="#6B5F48" />
      </mesh>
      <group ref={glow} userData={{ dynamic: true }}>
        <Glow at={[0.15, -0.05, 0]} size={[2.1, 0.6]} strength={0.4} />
      </group>
    </group>
  );
}

/** A sheet with its far end free: the corner curls up by `lift`, up to 18 degrees. */
function sheetShape() {
  return new THREE.PlaneGeometry(0.26, 0.19, 10, 4).rotateX(-Math.PI / 2).translate(0.13, 0, 0);
}

function curl(geometry: THREE.BufferGeometry, lift: number) {
  const p = geometry.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i += 1) {
    const x = p.getX(i);
    const free = Math.max(0, x - 0.11) / 0.15;
    const corner = 0.45 + 0.55 * Math.max(0, p.getZ(i) / 0.095);
    p.setY(i, free * free * lift * corner * 0.1);
  }
  p.needsUpdate = true;
  geometry.computeVertexNormals();
}

/** Loose sheets under a glass paperweight. A draught every 4 to 9 s, two small bounces. */
export function Papers({ at, turn = 0, still }: { at: Vec3; turn?: number; still: boolean }) {
  const sheets = useMemo(() => [sheetShape(), sheetShape(), sheetShape()], []);
  const gust = useRef({ at: 2 + ((at[0] * 7 + at[2] * 3) % 3 + 3) % 3, done: true });
  useFrame(({ clock }) => {
    if (still) return;
    const g = gust.current;
    let t = clock.elapsedTime - g.at;
    if (t > 1) {
      g.at = clock.elapsedTime + rand(4, 9);
      t = -1;
    }
    if (g.done && t >= 0) play('rustle', { at: [at[0], at[2]], reach: 3 });
    if (t < 0 && g.done) return;
    g.done = t < 0;
    // Up in 0.3 s, then two smaller bounces as it settles.
    const lift = t < 0 ? 0 : t < 0.3 ? Math.sin((t / 0.3) * Math.PI * 0.5) : Math.max(0, 1 - (t - 0.3) / 0.6) * Math.abs(Math.cos(((t - 0.3) / 0.6) * Math.PI * 2));
    sheets.forEach((sheet, i) => curl(sheet, lift * (0.45 + i * 0.28)));
  });
  return (
    <group position={at} rotation={[0, turn, 0]}>
      <group userData={{ dynamic: true }}>
        {sheets.map((shape, i) => (
          <mesh key={i} geometry={shape} position={[-0.12, 0.004 + i * 0.004, (i - 1) * 0.015]} rotation={[0, (i - 1) * 0.09, 0]}>
            <meshStandardMaterial color={i === 1 ? '#E9D3A3' : PAPER} emissive={PAPER} emissiveIntensity={0.08} side={THREE.DoubleSide} />
          </mesh>
        ))}
      </group>
      <group userData={{ dynamic: true }} position={[-0.07, 0.014, 0]}>
        <mesh>
          <cylinderGeometry args={[0.052, 0.056, 0.016, 18]} />
          <meshStandardMaterial color={BRASS_LIGHT} emissive={BRASS} emissiveIntensity={0.25} metalness={0.5} roughness={0.3} />
        </mesh>
        <mesh position={[0, 0.008, 0]}>
          <sphereGeometry args={[0.047, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2]} />
          <meshStandardMaterial color="#FFF3D0" transparent opacity={0.45} roughness={0.05} metalness={0.2} depthWrite={false} />
        </mesh>
      </group>
    </group>
  );
}

const TRAY: Vec3 = [-2.94, 0.93, -0.05];

/**
 * The pneumatic tube: a capsule falls in 0.35 s, bounces twice, rests, its cap
 * flips and the note rises out. The amber lamp glows while it is in.
 */
export function TubeNote({ still }: { still: boolean }) {
  const capsule = useRef<THREE.Group>(null);
  const cap = useRef<THREE.Group>(null);
  const note = useRef<THREE.Group>(null);
  const lamp = useRef<THREE.Group>(null);
  const clock = useRef(20);
  const sent = useRef(false);
  useFrame((_, delta) => {
    clock.current = (clock.current + Math.min(delta, 0.05)) % 28;
    // Before the first five seconds are up, the last note still waits in the basket.
    const t = still || clock.current < 5 ? 10 : clock.current - 5;
    const heard = { at: [TRAY[0], TRAY[2]] as [number, number], reach: 8 };
    if (t < 0.35 && !sent.current) {
      play('whoosh', heard);
      play('thunk', heard, 0.35);
    }
    sent.current = t < 0.35;
    const fall = Math.min(1, t / 0.35);
    const bounce = t > 0.35 && t < 0.85 ? Math.abs(Math.sin(((t - 0.35) / 0.5) * Math.PI * 2)) * 0.07 * (1 - (t - 0.35) / 0.5) : 0;
    const open = Math.min(1, Math.max(0, (t - 1.25) / 0.2));
    const rise = Math.min(1, Math.max(0, (t - 1.45) / 0.35));
    capsule.current?.position.set(TRAY[0], TRAY[1] + 0.07 + (1 - fall * fall) * 0.65 + bounce, TRAY[2]);
    rest(capsule.current, 'z', (1 - fall) * 1.4 + 0.25);
    rest(cap.current, 'z', open * 2.2);
    if (note.current) {
      note.current.visible = rise > 0;
      note.current.position.y = TRAY[1] + 0.07 + rise * 0.14;
    }
    if (lamp.current) lamp.current.visible = t < 6;
  });
  return (
    <group>
      {/* A brass wire basket. */}
      <Block at={[TRAY[0], TRAY[1] - 0.012, TRAY[2]]} size={[0.3, 0.02, 0.4]} color={BRASS} />
      {[0.005, 0.11].map((y) => (
        <group key={y} position={[TRAY[0], TRAY[1] + y, TRAY[2]]}>
          {[-1, 1].map((s) => (
            <group key={s}>
              <Block at={[s * (0.14 + y * 0.2), 0, 0]} size={[0.012, 0.012, 0.4]} color={BRASS_LIGHT} />
              <Block at={[0, 0, s * 0.2]} size={[0.28 + y * 0.4, 0.012, 0.012]} color={BRASS_LIGHT} />
            </group>
          ))}
        </group>
      ))}
      <group ref={capsule} userData={{ dynamic: true }}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.045, 0.045, 0.2, 14]} />
          <meshStandardMaterial color={BRASS_LIGHT} emissive={BRASS} emissiveIntensity={0.3} metalness={0.6} roughness={0.25} />
        </mesh>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.047, 0.047, 0.035, 14]} />
          <meshStandardMaterial color="#5E2A22" />
        </mesh>
        <group ref={cap} position={[0, 0.045, 0.11]}>
          <mesh position={[0, -0.045, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.048, 0.048, 0.02, 14]} />
            <meshStandardMaterial color={BRASS} metalness={0.6} roughness={0.3} />
          </mesh>
        </group>
      </group>
      <group ref={note} userData={{ dynamic: true }} position={[TRAY[0], TRAY[1], TRAY[2] + 0.12]} rotation={[0, 1.2, 0]}>
        <mesh>
          <planeGeometry args={[0.13, 0.1]} />
          <meshStandardMaterial color={PAPER} emissive={PAPER} emissiveIntensity={0.3} side={THREE.DoubleSide} />
        </mesh>
      </group>
      <group ref={lamp} userData={{ dynamic: true }} position={[-3.0, 1.5, 0.22]}>
        <mesh>
          <sphereGeometry args={[0.045, 14, 10]} />
          <meshBasicMaterial color="#FF6A3D" toneMapped={false} />
        </mesh>
        <Glow at={[0, 0, 0]} size={[0.6, 0.6]} strength={0.6} />
      </group>
    </group>
  );
}

/** Surprise: a cat asleep on the records cabinets. Pet her and she lifts her head. */
export function Cat({ at, actorsRef }: { at: Vec3; actorsRef: RefObject<Actors> }) {
  const body = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);
  const ear = useRef<THREE.Group>(null);
  const tip = useRef<THREE.Group>(null);
  const zs = useRef<THREE.Group>(null);
  const twitch = useRef(6);
  const parts = useMemo(() => {
    const coat = '#C9712F';
    const stripe = '#8A4A1E';
    const cone = (x: number, y: number, z: number): THREE.BufferGeometry => new THREE.ConeGeometry(0.038, 0.075, 8).translate(x, y, z);
    const body: Piece[] = [
      [ball(0.17, 0, 0.11, 0, 1.3, 0.72, 1), coat],
      [ball(0.1, -0.12, 0.09, 0.03, 1.1, 0.8, 1.15), coat],
      [ball(0.04, 0.17, 0.03, 0.11, 1.5, 0.7, 1), '#E9B98E'],
      ...[-0.09, -0.02, 0.05].map((x): Piece => [new THREE.TorusGeometry(0.118, 0.011, 6, 18, Math.PI).rotateY(Math.PI / 2).translate(x, 0.11, 0), stripe]),
      [rod(0.026, 0.034, 0.24, 0, 0, 0).rotateZ(Math.PI / 2).translate(-0.19, 0.04, 0.12), coat],
    ];
    const headParts: Piece[] = [
      [ball(0.095, 0, 0, 0), '#D08038'],
      [ball(0.04, 0.02, -0.03, 0.075, 1.3, 0.8, 0.8), '#E9B98E'],
      [ball(0.012, 0.02, -0.012, 0.108), '#B35A4A'],
      [box(0.035, 0.007, 0.007, -0.028, 0.012, 0.09), '#2A1D14'],
      [box(0.035, 0.007, 0.007, 0.055, 0.012, 0.083), '#2A1D14'],
      [cone(-0.052, 0.09, 0), stripe],
    ];
    return {
      body: weldPieces(body),
      head: weldPieces(headParts),
      ear: weldPieces([[cone(0, 0.035, 0), stripe]]),
      tip: weldPieces([[rod(0.02, 0.027, 0.15, 0, 0.07, 0).rotateZ(-0.4), stripe]]),
      z: softSpot('rgba(255, 226, 176, 1)'),
    };
  }, []);
  useFrame(({ clock }) => {
    const awake = (performance.now() - actorsRef.current.petAt) / 1000 < 4;
    const t = clock.elapsedTime;
    // A breath every 3.2 s.
    body.current?.scale.set(1, 1 + Math.sin((t * Math.PI * 2) / (awake ? 1.2 : 3.2)) * (awake ? 0.05 : 0.035), 1);
    if (head.current) {
      head.current.position.y += ((awake ? 0.19 : 0.095) - head.current.position.y) * 0.1;
      rest(head.current, 'x', awake ? -0.25 : 0.2);
    }
    if (t > twitch.current + 0.25) twitch.current = t + rand(8, 15);
    rest(ear.current, 'z', t > twitch.current ? Math.sin((t - twitch.current) * 40) * 0.35 : 0);
    rest(tip.current, 'z', awake ? Math.sin(t * 6) * 0.5 : Math.max(0, Math.sin(t * 1.55)) ** 8 * 0.5);
    zs.current?.children.forEach((z, i) => {
      const k = (t * 0.35 + i / 3) % 1;
      z.position.set(0.24 + k * 0.1, 0.24 + k * 0.3, 0.05);
      z.scale.setScalar(awake ? 0 : 0.02 + k * 0.04 * (1 - k));
    });
  });
  const fur = <meshStandardMaterial vertexColors roughness={0.9} emissive="#1E0E04" />;
  return (
    <group position={at} rotation={[0, Math.PI / 2, 0]} userData={{ dynamic: true }}>
      <group ref={body}>
        <mesh geometry={parts.body}>{fur}</mesh>
      </group>
      <group ref={head} position={[0.2, 0.095, 0.075]}>
        <mesh geometry={parts.head}>{fur}</mesh>
        <group ref={ear} position={[0.048, 0.055, 0]}>
          <mesh geometry={parts.ear}>{fur}</mesh>
        </group>
      </group>
      <group ref={tip} position={[-0.29, 0.045, 0.12]}>
        <mesh geometry={parts.tip}>{fur}</mesh>
      </group>
      <group ref={zs}>
        {[0, 1, 2].map((i) => (
          <sprite key={i} raycast={() => null}>
            <spriteMaterial map={parts.z} transparent opacity={0.8} depthWrite={false} />
          </sprite>
        ))}
      </group>
    </group>
  );
}

const STAMP_AT: [number, number] = [1.0, 2.36];

/** Surprise: a rubber stamp nobody can explain. Rises 0.2 s, slams 0.08 s, holds, lifts. */
export function Stamp({ actorsRef }: { actorsRef: RefObject<Actors> }) {
  const handle = useRef<THREE.Group>(null);
  const shine = useRef<THREE.MeshBasicMaterial>(null);
  const [stamped, setStamped] = useState(false);
  const slammed = useRef(0);
  useFrame(() => {
    const a = actorsRef.current;
    const t = (performance.now() - a.stampAt) / 1000;
    const height = t < 0 || t > 0.8 ? 0.1 : t < 0.2 ? 0.1 + (t / 0.2) * 0.08 : t < 0.28 ? 0.18 - ((t - 0.2) / 0.08) * 0.165 : t < 0.48 ? 0.015 : 0.015 + ((t - 0.48) / 0.32) * 0.085;
    if (handle.current) handle.current.position.y = DESK_TOP + height;
    if (t >= 0.28 && t < 1.5 && slammed.current !== a.stampAt) {
      slammed.current = a.stampAt;
      a.shakeAt = performance.now();
      if (!stamped) setStamped(true);
    }
    // Wet ink shines for a second, then dries matte.
    animate(shine.current, 'opacity', t > 0.28 && t < 1.5 ? 0.45 * (1 - (t - 0.28) / 1.22) : 0);
  });
  const [x, z] = STAMP_AT;
  return (
    <group>
      <mesh position={[x, DESK_TOP + 0.014, z]} rotation={[-Math.PI / 2, 0, 0.1]}>
        <planeGeometry args={[0.26, 0.19]} />
        <meshStandardMaterial color={PAPER} />
      </mesh>
      <group userData={{ dynamic: true }} visible={stamped} position={[x, DESK_TOP + 0.018, z]} rotation={[-Math.PI / 2, 0, 0.25]}>
        <Sign text="APPROVED" at={[0, 0, 0]} size={[0.2, 0.06]} ink="#B3261E" ground={PAPER} edge="#B3261E" />
        <mesh position={[0, 0, 0.001]}>
          <planeGeometry args={[0.2, 0.06]} />
          <meshBasicMaterial ref={shine} color="#FFFFFF" transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} />
        </mesh>
      </group>
      <group ref={handle} userData={{ dynamic: true }} position={[x, DESK_TOP + 0.1, z]}>
        <Block at={[0, 0, 0]} size={[0.14, 0.03, 0.1]} color="#3A2418" />
        <Block at={[0, -0.018, 0]} size={[0.13, 0.012, 0.09]} color="#5E2A22" />
        <Block at={[0, 0.055, 0]} size={[0.035, 0.08, 0.035]} color={BRASS_LIGHT} />
        <mesh position={[0, 0.115, 0]}>
          <sphereGeometry args={[0.042, 16, 12]} />
          <meshStandardMaterial color="#5E2A22" emissive="#2A0F0B" roughness={0.35} />
        </mesh>
      </group>
      {/* The ink pad beside it. */}
      <Block at={[x + 0.22, DESK_TOP + 0.02, z + 0.02]} size={[0.13, 0.025, 0.09]} color={BRASS} />
      <Block at={[x + 0.22, DESK_TOP + 0.034, z + 0.02]} size={[0.11, 0.008, 0.07]} color="#5E2A22" />
    </group>
  );
}
