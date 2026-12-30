// Everything painted in the world is drawn here on a 2D canvas, so the art needs
// no image files or downloads.

import * as THREE from 'three';

function canvasTexture(width: number, height: number, draw: (g: CanvasRenderingContext2D) => void) {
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

const boards = new Map<string, THREE.CanvasTexture>();
const spots = new Map<string, THREE.CanvasTexture>();

/** Wooden boards side by side, with a dark groove and a little grain. */
export function planks(base: string, repeat: [number, number]) {
  // One painting per colour, so walls of a colour can be welded together.
  const painted = boards.get(base) ?? canvasTexture(256, 256, (g) => {
    g.fillStyle = base;
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 4; i += 1) {
      const x = i * 64;
      g.fillStyle = `rgba(255, 220, 170, ${i % 2 ? 0.035 : 0})`;
      g.fillRect(x, 0, 64, 256);
      g.fillStyle = 'rgba(0, 0, 0, 0.35)';
      g.fillRect(x, 0, 3, 256);
      g.fillStyle = 'rgba(0, 0, 0, 0.07)';
      for (let k = 0; k < 5; k += 1) g.fillRect(x + 10 + ((i * 17 + k * 23) % 46), 0, 1, 256);
    }
  });
  boards.set(base, painted);
  const texture = painted.clone();
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(...repeat);
  return texture;
}

/** A soft round spot: lamp glow when added to the scene, contact shadow when dark. */
export function softSpot(colour: string) {
  const painted = spots.get(colour) ?? canvasTexture(128, 128, (g) => {
    const fade = g.createRadialGradient(64, 64, 2, 64, 64, 64);
    fade.addColorStop(0, colour);
    fade.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = fade;
    g.fillRect(0, 0, 128, 128);
  });
  spots.set(colour, painted);
  return painted;
}

/** A painted label: one line of mono text on a plate. */
export function plate(text: string, font: string, { ink = '#FFB08A', ground = '#1A120B', edge = '#B8862A', width = 512, height = 96 } = {}) {
  return canvasTexture(width, height, (g) => {
    g.fillStyle = ground;
    g.fillRect(0, 0, width, height);
    g.strokeStyle = edge;
    g.lineWidth = 6;
    g.strokeRect(3, 3, width - 6, height - 6);
    g.fillStyle = ink;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    let size = height * 0.46;
    g.font = `700 ${size}px ${font}`;
    const room = width - 32;
    const wide = g.measureText(text).width;
    if (wide > room) {
      size *= room / wide;
      g.font = `700 ${size}px ${font}`;
    }
    g.fillText(text, width / 2, height / 2 + 2);
  });
}

export type ScreenState = 'steady' | 'alarm' | 'restored' | 'dark';

function paintScreen(g: CanvasRenderingContext2D, name: string, state: ScreenState, font: string, seed: number) {
  const ground = { steady: '#45200F', alarm: '#4A1D16', restored: '#12301E', dark: '#0A0906' }[state];
  const ink = state === 'restored' ? '#6FBF8B' : '#D1896A';
  g.fillStyle = ground;
  g.fillRect(0, 0, 256, 176);
  if (state === 'dark') {
    g.fillStyle = 'rgba(255, 176, 138, 0.2)';
    g.fillRect(8, 90, 240, 3);
  } else {
    g.fillStyle = '#FFD4B0';
    g.font = `700 24px ${font}`;
    g.fillText(name, 14, 32);
    g.fillStyle = ink;
    for (let i = 0; i < 4; i += 1) {
      const h = 34 + ((seed * 37 + i * 53) % 72);
      g.fillRect(24 + i * 56, 156 - h, 40, h);
    }
    g.fillStyle = '#FFFFFF';
    g.font = `700 34px ${font}`;
    if (state === 'alarm') g.fillText('!', 222, 36);
    if (state === 'restored') g.fillText('✓', 214, 36);
  }
  g.fillStyle = 'rgba(0, 0, 0, 0.18)';
  for (let y = 0; y < 176; y += 6) g.fillRect(0, y, 256, 2);
}

/** One CRT: its name, four bars and scanlines. */
export function screen(name: string, state: ScreenState, font: string, seed: number) {
  return canvasTexture(256, 176, (g) => paintScreen(g, name, state, font, seed));
}

/** The office wall's twelve screens on one sheet, four across. */
export function screenWall(first: ScreenState, font: string) {
  return canvasTexture(1024, 528, (g) => {
    for (let i = 0; i < 12; i += 1) {
      g.save();
      g.translate((i % 4) * 256, Math.floor(i / 4) * 176);
      paintScreen(g, `S${String(i + 1).padStart(2, '0')}`, i > 0 ? 'steady' : first, font, i + 1);
      g.restore();
    }
  });
}

/** The link gauge's face. */
export function gaugeFace(font: string) {
  return canvasTexture(256, 256, (g) => {
    g.fillStyle = '#F4E8D0';
    g.beginPath();
    g.arc(128, 128, 128, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = 20;
    g.strokeStyle = '#D9B978';
    g.beginPath();
    g.arc(128, 128, 96, Math.PI * 1.25, Math.PI * 1.75);
    g.stroke();
    g.beginPath();
    g.arc(128, 128, 96, Math.PI * 1.75, Math.PI * 2);
    g.stroke();
    g.strokeStyle = '#EF4444';
    g.beginPath();
    g.arc(128, 128, 96, Math.PI * 0.92, Math.PI * 1.25);
    g.stroke();
    g.fillStyle = '#3A2A1E';
    g.font = `700 30px ${font}`;
    g.textAlign = 'center';
    g.fillText('LINK', 128, 192);
  });
}

/** The wall calendar: a red head and the streak in days. */
export function calendarPage(days: number, font: string) {
  return canvasTexture(256, 320, (g) => {
    g.fillStyle = '#F4E8D0';
    g.fillRect(0, 0, 256, 320);
    g.fillStyle = '#D9531E';
    g.fillRect(0, 0, 256, 76);
    g.textAlign = 'center';
    g.fillStyle = '#FFF4E4';
    g.font = `700 34px ${font}`;
    g.fillText('STREAK', 128, 50);
    g.fillStyle = '#2A1D14';
    g.font = `700 132px ${font}`;
    g.fillText(String(days), 128, 238);
  });
}

/** A board of lettering: a title bar and one line under another. */
export function noticeBoard(title: string, lines: string[], font: string, { width = 640, height = 480 } = {}) {
  return canvasTexture(width, height, (g) => {
    g.fillStyle = '#F4E8D0';
    g.fillRect(0, 0, width, height);
    g.fillStyle = '#5E2A22';
    g.fillRect(0, 0, width, 80);
    g.fillStyle = '#FFF4E4';
    g.textAlign = 'center';
    g.font = `700 36px ${font}`;
    g.fillText(title, width / 2, 52);
    g.fillStyle = '#2A1D14';
    g.textAlign = 'left';
    const step = Math.min(52, (height - 110) / Math.max(1, lines.length));
    g.font = `600 ${Math.round(step * 0.56)}px ${font}`;
    lines.forEach((line, i) => g.fillText(line, 32, 80 + step * (i + 1), width - 64));
  });
}

/** The streak wall: the number, this week, and twelve weeks of days. */
export function streakBoard(current: number, best: number, week: boolean[], activity: number[], font: string) {
  return canvasTexture(768, 512, (g) => {
    g.fillStyle = '#1A120B';
    g.fillRect(0, 0, 768, 512);
    g.strokeStyle = '#B8862A';
    g.lineWidth = 12;
    g.strokeRect(6, 6, 756, 500);
    g.fillStyle = '#FFB08A';
    g.textAlign = 'center';
    g.font = `700 40px ${font}`;
    g.fillText('POINTS STREAK', 384, 62);
    g.fillStyle = '#FFCF4A';
    g.font = `700 130px ${font}`;
    g.fillText(String(current), 190, 200);
    g.font = `600 28px ${font}`;
    g.fillStyle = '#FFD4B0';
    g.fillText('days now', 190, 244);
    g.fillText(`best ${best}`, 190, 284);
    ['M', 'T', 'W', 'T', 'F', 'S', 'S'].forEach((day, i) => {
      const x = 370 + i * 52;
      g.fillStyle = week[i] ? '#FF6A3D' : '#3B2A1E';
      g.fillRect(x, 130, 40, 40);
      g.fillStyle = '#FFD4B0';
      g.fillText(day, x + 20, 205);
    });
    const shades = ['#2A1D14', '#5A2C17', '#8A3C1E', '#FF6A3D'];
    for (let i = 0; i < 84; i += 1) {
      g.fillStyle = shades[Math.min(3, activity[i] ?? 0)];
      g.fillRect(84 + Math.floor(i / 7) * 50, 312 + (i % 7) * 25, 42, 19);
    }
  });
}
