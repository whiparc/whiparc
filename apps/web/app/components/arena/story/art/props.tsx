'use client';

// The set pieces the spaces share: balconies, screen walls, televisions,
// posters, seated staff, desk clutter. Pictures are painted on canvas, so none
// of it needs an image file.

import { useMemo } from 'react';
import * as THREE from 'three';
import type { Vec3 } from '../storyLogic';
import { BRASS, Block, ContactShadow, Glow, LIGHT_OAK, MANILA, MONO, OXBLOOD, PAPER, WALNUT } from './parts';
import { Ball, COCOA, CREAM, Cyl, IRON, Many, Rail, Ring, type Bit } from './kit';

const PI = Math.PI;

/* ------------------------------------------------------------ painted art */

function paint(width: number, height: number, draw: (g: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d');
  if (g) draw(g);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

const kept = new Map<string, THREE.CanvasTexture>();
/** Paintings that never change are made once and reused. */
function once(key: string, make: () => THREE.CanvasTexture) {
  const found = kept.get(key) ?? make();
  kept.set(key, found);
  return found;
}

/** A bank of small screens showing traces, bars and dials. */
function screenBank(cols: number, rows: number, seed: number) {
  return once(`bank:${cols}x${rows}:${seed}`, () =>
    paint(cols * 128, rows * 100, (g) => {
      g.fillStyle = '#2A1D14';
      g.fillRect(0, 0, cols * 128, rows * 100);
      for (let i = 0; i < cols * rows; i += 1) {
        const x = (i % cols) * 128;
        const y = Math.floor(i / cols) * 100;
        const k = (i * 7 + seed * 5) % 6;
        g.fillStyle = '#8C7560';
        g.fillRect(x + 6, y + 6, 116, 88);
        g.fillStyle = k === 0 ? '#E8D5AE' : '#150E08';
        g.fillRect(x + 14, y + 14, 100, 72);
        g.strokeStyle = k === 0 ? '#8A6A44' : k === 3 ? '#6FBF8B' : '#FFB35C';
        g.fillStyle = g.strokeStyle;
        g.lineWidth = 3;
        if (k === 1 || k === 3) {
          for (let b = 0; b < 6; b += 1) {
            const h = 12 + ((b * 23 + i * 11) % 48);
            g.fillRect(x + 22 + b * 15, y + 80 - h, 9, h);
          }
        } else if (k === 4) {
          g.beginPath();
          g.arc(x + 64, y + 50, 28, 0, PI * 2);
          g.moveTo(x + 64, y + 50);
          g.lineTo(x + 64 + Math.cos(i) * 24, y + 50 + Math.sin(i) * 24);
          g.stroke();
        } else {
          g.beginPath();
          for (let s = 0; s <= 10; s += 1) g.lineTo(x + 18 + s * 9.2, y + 50 + Math.sin(s * (1.1 + (i % 3) * 0.4) + i) * 20);
          g.stroke();
        }
      }
    }),
  );
}

/** A status board: a title and a row of small charts. */
function statusBoard(title: string) {
  return once(`status:${title}`, () =>
    paint(768, 384, (g) => {
      g.fillStyle = '#1A120B';
      g.fillRect(0, 0, 768, 384);
      g.fillStyle = '#FFB08A';
      g.font = `700 34px ${MONO}`;
      g.fillText(title, 24, 46, 720);
      g.strokeStyle = 'rgba(184, 134, 42, 0.35)';
      g.lineWidth = 1;
      for (let x = 24; x < 768; x += 40) g.strokeRect(x, 64, 40, 160);
      for (const [dy, colour] of [[0, '#FFB35C'], [34, '#E9D3A3']] as const) {
        g.strokeStyle = colour;
        g.lineWidth = 3;
        g.beginPath();
        for (let x = 24; x <= 744; x += 12) g.lineTo(x, 124 + dy + Math.sin(x / 47 + dy) * 26 + Math.sin(x / 13) * 6);
        g.stroke();
      }
      for (let i = 0; i < 12; i += 1) {
        const x = 24 + (i % 6) * 122;
        const y = 236 + Math.floor(i / 6) * 72;
        g.fillStyle = '#4E2A1C';
        g.fillRect(x, y, 112, 62);
        g.fillStyle = '#E8865A';
        for (let b = 0; b < 5; b += 1) g.fillRect(x + 10 + b * 20, y + 52 - ((i * 13 + b * 17) % 34) - 6, 12, ((i * 13 + b * 17) % 34) + 6);
      }
    }),
  );
}

/** A printed poster with a little television on it. */
function posterArt(head: string, foot: string, ground: string) {
  return once(`poster:${head}:${foot}`, () =>
    paint(256, 360, (g) => {
      g.fillStyle = '#E9D3A3';
      g.fillRect(0, 0, 256, 360);
      g.fillStyle = ground;
      g.fillRect(14, 14, 228, 332);
      g.fillStyle = '#F4E8D0';
      g.textAlign = 'center';
      g.font = `700 28px ${MONO}`;
      g.fillText(head, 128, 56, 210);
      // The television: ears, case, screen, eyes, legs.
      g.strokeStyle = '#2A1D14';
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(96, 92);
      g.lineTo(128, 130);
      g.lineTo(164, 88);
      g.moveTo(104, 250);
      g.lineTo(100, 280);
      g.moveTo(152, 250);
      g.lineTo(156, 280);
      g.stroke();
      g.fillStyle = '#FFCF4A';
      g.fillRect(58, 126, 140, 124);
      g.fillStyle = '#140D08';
      g.fillRect(70, 138, 92, 100);
      g.fillStyle = '#FFE3B0';
      for (const x of [98, 134]) {
        g.beginPath();
        g.ellipse(x, 176, 11, 16, 0, 0, PI * 2);
        g.fill();
      }
      g.strokeStyle = '#FF8A5C';
      g.beginPath();
      g.arc(116, 196, 22, 0.25 * PI, 0.75 * PI);
      g.stroke();
      g.fillStyle = '#F4E8D0';
      g.font = `700 24px ${MONO}`;
      g.fillText(foot, 128, 324, 210);
    }),
  );
}

/** A round dial with ticks and two hands. */
function dialArt(seed: number) {
  return once(`dial:${seed}`, () =>
    paint(128, 128, (g) => {
      g.fillStyle = '#F4E8D0';
      g.beginPath();
      g.arc(64, 64, 62, 0, PI * 2);
      g.fill();
      g.strokeStyle = '#2A1D14';
      for (let i = 0; i < 12; i += 1) {
        const a = (i * PI) / 6;
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(64 + Math.cos(a) * 50, 64 + Math.sin(a) * 50);
        g.lineTo(64 + Math.cos(a) * 58, 64 + Math.sin(a) * 58);
        g.stroke();
      }
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(64 + Math.cos(seed) * 34, 64 + Math.sin(seed) * 34);
      g.lineTo(64, 64);
      g.lineTo(64 + Math.cos(seed * 3) * 46, 64 + Math.sin(seed * 3) * 46);
      g.stroke();
    }),
  );
}

/** The swirl inside a lit gate. */
function swirlArt() {
  return once('swirl', () =>
    paint(256, 384, (g) => {
      const fade = g.createRadialGradient(128, 200, 6, 128, 200, 220);
      fade.addColorStop(0, '#FFF2C8');
      fade.addColorStop(0.45, '#FFB347');
      fade.addColorStop(1, '#8A4A16');
      g.fillStyle = fade;
      g.fillRect(0, 0, 256, 384);
      g.strokeStyle = 'rgba(255, 244, 210, 0.65)';
      g.lineWidth = 3;
      for (let i = 0; i < 14; i += 1) {
        g.beginPath();
        g.ellipse(128, 200, 14 + i * 9, 22 + i * 13, i * 0.25, 0, PI * 1.4);
        g.stroke();
      }
    }),
  );
}

/** A flat painted panel, facing +z before it is turned. */
export function Art({ at, size, map, turn = 0, tilt = 0 }: { at: Vec3; size: [number, number]; map: THREE.Texture; turn?: number; tilt?: number }) {
  return (
    <mesh position={at} rotation={[tilt, turn, 0, 'YXZ']}>
      <planeGeometry args={size} />
      <meshBasicMaterial map={map} toneMapped={false} />
    </mesh>
  );
}

/* ------------------------------------------------------------- set pieces */

export function ScreenBank({ at, turn = 0, size, cols, rows, seed = 1 }: { at: Vec3; turn?: number; size: [number, number]; cols: number; rows: number; seed?: number }) {
  const map = useMemo(() => screenBank(cols, rows, seed), [cols, rows, seed]);
  return (
    <group position={at} rotation={[0, turn, 0]}>
      <Block at={[0, 0, -0.06]} size={[size[0] + 0.12, size[1] + 0.12, 0.1]} color={WALNUT} />
      <Art at={[0, 0, 0]} size={size} map={map} />
    </group>
  );
}

export function StatusBoard({ at, turn = 0, size, title }: { at: Vec3; turn?: number; size: [number, number]; title: string }) {
  const map = useMemo(() => statusBoard(title), [title]);
  return (
    <group position={at} rotation={[0, turn, 0]}>
      <Block at={[0, 0, -0.05]} size={[size[0] + 0.12, size[1] + 0.12, 0.08]} color={BRASS} />
      <Art at={[0, 0, 0]} size={size} map={map} />
    </group>
  );
}

export function Poster({ at, turn = 0, head, foot, ground = '#8A3B22', h = 1.2 }: { at: Vec3; turn?: number; head: string; foot: string; ground?: string; h?: number }) {
  const map = useMemo(() => posterArt(head, foot, ground), [head, foot, ground]);
  return (
    <group position={at} rotation={[0, turn, 0]}>
      <Block at={[0, 0, -0.03]} size={[h * 0.711 + 0.08, h + 0.08, 0.04]} color={BRASS} />
      <Art at={[0, 0, 0]} size={[h * 0.711, h]} map={map} />
    </group>
  );
}

export function Dial({ at, r, turn = 0, seed = 1 }: { at: Vec3; r: number; turn?: number; seed?: number }) {
  const map = useMemo(() => dialArt(seed), [seed]);
  return (
    <group position={at} rotation={[0, turn, 0]}>
      <Ring at={[0, 0, 0]} r={r} tube={r * 0.12} color={BRASS} />
      <mesh position={[0, 0, 0.01]}>
        <circleGeometry args={[r, 24]} />
        <meshBasicMaterial map={map} toneMapped={false} />
      </mesh>
    </group>
  );
}

export function Swirl({ at, turn = 0, w, h }: { at: Vec3; turn?: number; w: number; h: number }) {
  const map = useMemo(() => swirlArt(), []);
  return (
    <group position={at} rotation={[0, turn, 0]}>
      <Art at={[0, 0, 0]} size={[w, h]} map={map} />
      <mesh position={[0, h / 2, 0]}>
        <circleGeometry args={[w / 2, 24, 0, PI]} />
        <meshBasicMaterial color="#C77B2C" toneMapped={false} />
      </mesh>
    </group>
  );
}

/** A boxy 1960s television: case, dark or lit glass, two knobs. */
export function Crt({ at, w, turn = 0, color = '#C9962F', lit = false, ears = false }: { at: Vec3; w: number; turn?: number; color?: string; lit?: boolean; ears?: boolean }) {
  const h = w * 0.78;
  const d = w * 0.62;
  return (
    <group position={at} rotation={[0, turn, 0]}>
      <Block at={[0, 0, 0]} size={[w, h, d]} color={color} radius={w * 0.09} />
      <Block at={[-w * 0.11, 0, d / 2]} size={[w * 0.68, h * 0.76, 0.04]} color={IRON} radius={w * 0.06} />
      <Block at={[-w * 0.11, 0, d / 2 + 0.025]} size={[w * 0.56, h * 0.62, 0.01]} color={lit ? '#7A5A22' : '#3A362E'} glow={lit ? 0.6 : 0.08} radius={w * 0.05} />
      {[0.16, -0.08].map((y) => (
        <Cyl key={y} at={[w * 0.37, h * y, d / 2]} r={w * 0.05} h={0.05} color={WALNUT} turn={[PI / 2, 0, 0]} />
      ))}
      {ears &&
        [-1, 1].map((s) => (
          <group key={s} position={[s * w * 0.1, h / 2 + w * 0.2, 0]} rotation={[0, 0, -s * 0.55]}>
            <Cyl at={[0, 0, 0]} r={w * 0.012} h={w * 0.46} color={IRON} sides={6} />
            <Ball at={[0, w * 0.24, 0]} r={w * 0.03} color="#E8734A" />
          </group>
        ))}
    </group>
  );
}

/** A balcony along a straight edge: slab, trim, railing and lamps underneath. */
export function Balcony({ from, to, y, depth = 1.2, side }: { from: [number, number]; to: [number, number]; y: number; depth?: number; side: 1 | -1 }) {
  const [x0, z0] = from;
  const [x1, z1] = to;
  const dx = x1 - x0;
  const dz = z1 - z0;
  const long = Math.hypot(dx, dz);
  const turn = -Math.atan2(dz, dx);
  // The open edge sits to one side of the wall line.
  const nx = (-dz / long) * side;
  const nz = (dx / long) * side;
  const mx = x0 + dx / 2 + (nx * depth) / 2;
  const mz = z0 + dz / 2 + (nz * depth) / 2;
  const edge = (p: number, q: number): Vec3 => [p + nx * depth, y + 0.12, q + nz * depth];
  const lamps = Math.max(1, Math.floor(long / 3.2));
  return (
    <group>
      <Block at={[mx, y, mz]} size={[long, 0.24, depth]} color={COCOA} turn={turn} radius={0.06} />
      <Block at={[x0 + dx / 2 + nx * depth, y - 0.02, z0 + dz / 2 + nz * depth]} size={[long, 0.16, 0.08]} color={BRASS} turn={turn} />
      <Rail from={edge(x0, z0)} to={edge(x1, z1)} />
      {Array.from({ length: lamps }, (_, i) => {
        const k = (i + 0.5) / lamps;
        return <Cyl key={i} at={[x0 + dx * k + nx * depth * 0.55, y - 0.14, z0 + dz * k + nz * depth * 0.55]} r={0.24} h={0.04} color="#FFD591" glow={0.9} />;
      })}
    </group>
  );
}

/** A heap of loose sheets. */
export function PaperStack({ at, n = 8 }: { at: Vec3; n?: number }) {
  const bits = useMemo(
    () => Array.from({ length: n }, (_, i): Bit => ({ at: [at[0] + Math.sin(i * 2.3) * 0.012, at[1] + 0.012 + i * 0.022, at[2] + Math.cos(i * 1.7) * 0.012], size: [0.34, 0.018, 0.26], color: i % 3 ? PAPER : MANILA, turn: Math.sin(i * 3.1) * 0.08 })),
    [at, n],
  );
  return <Many bits={bits} />;
}

/** A banker's lamp on a bent arm. */
export function DeskLamp({ at, turn = 0 }: { at: Vec3; turn?: number }) {
  return (
    <group position={at} rotation={[0, turn, 0]}>
      <Cyl at={[0, 0.02, 0]} r={0.1} h={0.04} color={IRON} />
      <Cyl at={[0, 0.2, 0]} r={0.018} h={0.38} color={BRASS} sides={8} />
      <Cyl at={[0.11, 0.42, 0]} r={0.14} top={0.06} h={0.15} color="#D9A32E" />
      <Cyl at={[0.11, 0.345, 0]} r={0.11} h={0.012} color="#FFF0C4" glow={1} />
      <Glow at={[0.11, 0.3, 0]} size={[0.8, 0.6]} strength={0.3} />
    </group>
  );
}

/** An old typewriter with a sheet in it. */
export function Typewriter({ at, turn = 0 }: { at: Vec3; turn?: number }) {
  return (
    <group position={at} rotation={[0, turn, 0]}>
      <Block at={[0, 0.07, 0]} size={[0.5, 0.14, 0.34]} color="#4A5044" radius={0.05} />
      <Block at={[0, 0.17, -0.09]} size={[0.56, 0.07, 0.1]} color={IRON} radius={0.03} />
      <Block at={[0, 0.3, -0.11]} size={[0.3, 0.24, 0.012]} color={PAPER} />
      {[0, 1, 2].flatMap((row) => Array.from({ length: 8 }, (_, i) => <Cyl key={`${row}-${i}`} at={[-0.17 + i * 0.048, 0.145 - row * 0.012, 0.02 + row * 0.05]} r={0.018} h={0.03} color={CREAM} sides={8} />))}
    </group>
  );
}

/** A panelled desk with drawers, filling a footprint. */
export function Desk({ x, z, w, d, h = 0.82 }: { x: number; z: number; w: number; d: number; h?: number }) {
  return (
    <group position={[x, 0, z]}>
      <ContactShadow at={[0, 0.012, 0]} size={[w * 1.4, d * 1.5]} />
      <Block at={[0, h - 0.04, 0]} size={[w, 0.08, d]} color={LIGHT_OAK} radius={0.03} />
      {[-1, 1].map((s) => (
        <group key={s} position={[s * (w / 2 - w * 0.17), 0, 0]}>
          <Block at={[0, (h - 0.08) / 2, 0]} size={[w * 0.28, h - 0.08, d - 0.12]} color={WALNUT} radius={0.04} />
          {[0.18, 0.42, 0.66].map((k) => (
            <group key={k}>
              <Block at={[0, k * h, d / 2 - 0.05]} size={[w * 0.23, h * 0.17, 0.02]} color={COCOA} />
              <Block at={[0, k * h, d / 2 - 0.03]} size={[w * 0.08, 0.03, 0.03]} color={BRASS} />
            </group>
          ))}
        </group>
      ))}
      <Block at={[0, h * 0.55, -d / 2 + 0.1]} size={[w * 0.45, h * 0.6, 0.05]} color={COCOA} />
    </group>
  );
}

/** A conveyor bed on legs with rollers and brass edges, running along z or x. */
export function Conveyor({ x, z, long, wide = 1, along = 'z', y = 0.72 }: { x: number; z: number; long: number; wide?: number; along?: 'x' | 'z'; y?: number }) {
  const rollers = useMemo(
    () => Array.from({ length: Math.floor(long / 0.28) }, (_, i): Bit => ({ at: [0, y + 0.02, -long / 2 + 0.14 + i * 0.28], size: [wide - 0.16, 0.05, 0.2], color: '#4A4640' })),
    [long, wide, y],
  );
  return (
    <group position={[x, 0, z]} rotation={[0, along === 'x' ? PI / 2 : 0, 0]}>
      <Block at={[0, y - 0.08, 0]} size={[wide, 0.14, long]} color={IRON} />
      <Many bits={rollers} />
      {[-wide / 2, wide / 2].map((px) => (
        <Block key={px} at={[px, y + 0.04, 0]} size={[0.07, 0.12, long]} color={BRASS} />
      ))}
      {Array.from({ length: Math.floor(long / 2.4) + 1 }, (_, i) => -long / 2 + 0.3 + i * 2.4).flatMap((pz) =>
        [-wide / 2 + 0.08, wide / 2 - 0.08].map((px) => <Block key={`${px}${pz}`} at={[px, (y - 0.1) / 2, pz]} size={[0.09, y - 0.1, 0.09]} color={LIGHT_OAK} />),
      )}
    </group>
  );
}

export function Suitcase({ at, turn = 0, color = '#8A4A2C' }: { at: Vec3; turn?: number; color?: string }) {
  return (
    <group position={at} rotation={[0, turn, 0]}>
      <Block at={[0, 0, 0]} size={[0.62, 0.3, 0.42]} color={color} radius={0.08} />
      <Ring at={[0, 0.17, 0]} r={0.09} tube={0.022} color={IRON} arc={PI} />
      {[-0.2, 0.2].map((x) => (
        <Block key={x} at={[x, 0, 0]} size={[0.05, 0.315, 0.435]} color={BRASS} />
      ))}
    </group>
  );
}

/** A chair with a padded seat, facing +z before it is turned. */
export function Chair({ at, turn = 0, color = OXBLOOD }: { at: Vec3; turn?: number; color?: string }) {
  return (
    <group position={at} rotation={[0, turn, 0]}>
      <Block at={[0, 0.46, 0]} size={[0.46, 0.1, 0.44]} color={color} radius={0.045} />
      <Block at={[0, 0.82, -0.2]} size={[0.44, 0.4, 0.08]} color={color} radius={0.04} />
      {[-0.19, 0.19].flatMap((x) => [-0.18, 0.18].map((z) => <Cyl key={`${x}${z}`} at={[x, 0.21, z]} r={0.022} h={0.42} color={BRASS} sides={8} />))}
      {[-0.19, 0.19].map((x) => (
        <Cyl key={x} at={[x, 0.64, -0.2]} r={0.022} h={0.34} color={BRASS} sides={8} />
      ))}
    </group>
  );
}

