'use client';

// The building's own emblems and displays: branching deployment maps, the
// Review Board's seal and brass balance, and the tree of light under the dome.
// All of it our own: lines that branch the way a rollout does.

import { useMemo } from 'react';
import * as THREE from 'three';
import { Cyl, Ring } from './kit';
import { BRASS, BRASS_LIGHT, MONO } from './parts';
import { Art } from './props';
import type { Vec3 } from '../storyLogic';

const TAU = Math.PI * 2;

function canvas(width: number, height: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const g = c.getContext('2d');
  if (g) draw(g);
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

const DOT: Record<string, string> = { solved: '#8FE0A8', current: '#FF6A3D', locked: '#C9A76A' };

/** A trunk that forks into branches, one end for each case you have. */
function branchMap(title: string, states: string[]): THREE.CanvasTexture {
  return canvas(1024, 576, (g) => {
    g.fillStyle = '#1B130D';
    g.fillRect(0, 0, 1024, 576);
    g.strokeStyle = '#FFCF6A';
    g.fillStyle = '#FFCF6A';
    g.lineWidth = 3;
    g.strokeRect(22, 20, 980, 62);
    g.font = `bold 34px ${MONO}`;
    g.textBaseline = 'middle';
    g.fillText(title, 40, 52, 944);
    const dot = (x: number, y: number, r: number, fill: string) => {
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fillStyle = fill;
      g.fill();
      g.stroke();
    };
    const line = (points: Array<[number, number]>) => {
      g.beginPath();
      points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.stroke();
    };
    g.lineWidth = 6;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.shadowColor = '#FFB347';
    g.shadowBlur = 12;
    line([[70, 320], [400, 320]]);
    const ends = Math.max(4, Math.min(9, states.length));
    for (let i = 0; i < ends; i += 1) {
      const y = 130 + (i * 390) / (ends - 1);
      const fork = 400 + Math.abs(i - (ends - 1) / 2) * 26;
      line([[fork - 90, 320], [fork + 20, y], [940, y]]);
      dot(690 + (i % 3) * 50, y, 11, '#1B130D');
      dot(940, y, 15, DOT[states[i] ?? 'locked'] ?? DOT.locked);
    }
    dot(70, 320, 24, '#FFE9B0');
    dot(230, 320, 17, '#1B130D');
    g.shadowBlur = 0;
    g.fillStyle = '#FFCF6A';
    g.font = `20px ${MONO}`;
    g.fillText('MAIN', 52, 368);
    g.fillText('STAGING', 190, 368);
    g.fillText('EVERY BRANCH IS A ROLLOUT · KNOW YOUR WAY BACK', 40, 552);
  });
}

export function BranchScreen({ at, turn = 0, size, title, states }: { at: Vec3; turn?: number; size: [number, number]; title: string; states: string[] }) {
  const key = states.join();
  const map = useMemo(
    () => branchMap(title, states),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for the list
    [title, key],
  );
  return <Art at={at} turn={turn} size={size} map={map} />;
}

/** Our own seal: a balance weighing a server against a globe of links. */
function sealArt(): THREE.CanvasTexture {
  return canvas(512, 512, (g) => {
    const brass = '#E8BC62';
    g.fillStyle = '#3A2012';
    g.fillRect(0, 0, 512, 512);
    g.strokeStyle = brass;
    g.fillStyle = brass;
    g.lineCap = 'round';
    const circle = (x: number, y: number, r: number, width: number) => {
      g.lineWidth = width;
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.stroke();
    };
    const path = (width: number, points: number[]) => {
      g.lineWidth = width;
      g.beginPath();
      for (let i = 0; i < points.length; i += 2) {
        if (i) g.lineTo(points[i], points[i + 1]);
        else g.moveTo(points[i], points[i + 1]);
      }
      g.stroke();
    };
    circle(256, 256, 244, 12);
    circle(256, 256, 176, 6);
    // Words round the rim.
    g.font = `bold 34px ${MONO}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const around = (text: string, middle: number, flip: boolean) => {
      const step = 0.105;
      [...text].forEach((ch, i) => {
        const a = middle + (i - (text.length - 1) / 2) * step * (flip ? -1 : 1);
        g.save();
        g.translate(256 + Math.cos(a) * 210, 256 + Math.sin(a) * 210);
        g.rotate(a + (flip ? -Math.PI / 2 : Math.PI / 2));
        g.fillText(ch, 0, 0);
        g.restore();
      });
    };
    around('REVIEW BOARD', -Math.PI / 2, false);
    around('WEIGH EVERY CHANGE', Math.PI / 2, true);
    // The post, the beam and its two pans.
    path(12, [256, 148, 256, 372]);
    path(12, [200, 376, 312, 376]);
    path(10, [146, 182, 366, 182]);
    circle(256, 158, 14, 9);
    for (const x of [146, 366]) {
      path(4, [x, 182, x - 46, 278]);
      path(4, [x, 182, x + 46, 278]);
      path(9, [x - 50, 280, x - 24, 300, x + 24, 300, x + 50, 280]);
    }
    // A server in one pan, a globe of links in the other.
    g.lineWidth = 5;
    for (let i = 0; i < 3; i += 1) {
      g.strokeRect(122, 214 + i * 22, 48, 17);
      g.fillRect(128, 220 + i * 22, 8, 5);
    }
    circle(366, 246, 30, 5);
    path(4, [336, 246, 396, 246]);
    path(4, [366, 216, 346, 246, 366, 276, 386, 246, 366, 216]);
    // A sprig of circuit traces either side of the foot.
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i += 1) {
        const x = 256 + side * (70 + i * 22);
        const y = 392 - i * 14;
        path(4, [x - side * 22, y + 14, x, y, x + side * 8, y - 16]);
        circle(x + side * 8, y - 20, 5, 4);
      }
    }
  });
}

export function Seal({ at, r, turn = 0 }: { at: Vec3; r: number; turn?: number }) {
  const map = useMemo(() => sealArt(), []);
  return (
    <group position={at} rotation={[0, turn, 0]}>
      <mesh>
        <circleGeometry args={[r, 40]} />
        <meshBasicMaterial map={map} color="#C9B48C" />
      </mesh>
      <Ring at={[0, 0, 0.02]} r={r} tube={r * 0.07} color={BRASS} />
    </group>
  );
}

/** A brass balance to stand on a bench. */
export function Balance({ at }: { at: Vec3 }) {
  return (
    <group position={at}>
      <Cyl at={[0, 0.03, 0]} r={0.16} h={0.06} color={BRASS} />
      <Cyl at={[0, 0.4, 0]} r={0.025} h={0.74} color={BRASS_LIGHT} />
      <Cyl at={[0, 0.74, 0]} r={0.018} h={0.66} color={BRASS_LIGHT} turn={[0, 0, Math.PI / 2]} sides={8} />
      {[-0.31, 0.31].map((x) => (
        <group key={x} position={[x, 0, 0]}>
          <Cyl at={[0, 0.6, 0]} r={0.006} h={0.28} color={BRASS} sides={6} />
          <Cyl at={[0, 0.45, 0]} r={0.05} top={0.13} h={0.05} color={BRASS} />
        </group>
      ))}
    </group>
  );
}

/** Threads of light rising from one root and fanning into branches. */
export function LightTree({ at, height, spread }: { at: Vec3; height: number; spread: number }) {
  const { lines, tips } = useMemo(() => {
    const segments: number[] = [];
    const ends: number[] = [];
    const count = 56;
    for (let i = 0; i < count; i += 1) {
      const a = i * 2.39996;
      const far = 0.25 + 0.75 * Math.sqrt((i + 0.5) / count);
      const top = height * (0.72 + 0.28 * (((i * 13) % 17) / 17));
      // Tight at the trunk, opening out higher up.
      const point = (t: number): [number, number, number] => {
        const out = spread * far * t ** 3 + 0.04 + 0.12 * (1 - t) ** 6;
        return [Math.cos(a) * out, top * t, Math.sin(a) * out];
      };
      for (let k = 0; k < 16; k += 1) segments.push(...point(k / 16), ...point((k + 1) / 16));
      ends.push(...point(1));
    }
    return { lines: new Float32Array(segments), tips: new Float32Array(ends) };
  }, [height, spread]);
  return (
    <group position={at} userData={{ dynamic: true }}>
      <lineSegments raycast={() => null}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[lines, 3]} />
        </bufferGeometry>
        <lineBasicMaterial color="#FFDC8A" transparent opacity={0.6} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
      </lineSegments>
      <points raycast={() => null}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[tips, 3]} />
        </bufferGeometry>
        <pointsMaterial color="#FFF0C4" size={0.11} sizeAttenuation toneMapped={false} />
      </points>
    </group>
  );
}

/** Jagged branching lines of light across a dial. */
export function DialBranches({ at, r }: { at: Vec3; r: number }) {
  const lines = useMemo(() => {
    const segments: number[] = [];
    for (let arm = 0; arm < 5; arm += 1) {
      const a = arm * 1.31 + 0.4;
      let last: [number, number, number] = [0, 0, 0];
      for (let k = 1; k <= 8; k += 1) {
        const kink = Math.sin(arm * 7 + k * 5) * 0.13;
        const d = (k / 8) * r * 0.92;
        const next: [number, number, number] = [Math.cos(a + kink) * d, Math.sin(a + kink) * d, 0];
        segments.push(...last, ...next);
        // A side branch half way along.
        if (k === 4) segments.push(...next, Math.cos(a + 0.55) * d * 1.6, Math.sin(a + 0.55) * d * 1.6, 0);
        last = next;
      }
    }
    return new Float32Array(segments);
  }, [r]);
  return (
    <lineSegments position={at} raycast={() => null} userData={{ dynamic: true }}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[lines, 3]} />
      </bufferGeometry>
      <lineBasicMaterial color="#FFE9A8" toneMapped={false} />
    </lineSegments>
  );
}
