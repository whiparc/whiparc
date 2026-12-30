// The face on the placeholder Arcie's screen. It draws the existing SVG face,
// in the same coordinates as Arcie.tsx, onto a canvas used as a texture.

import { BROWS } from '../Arcie';
import { FACES, type FaceName, type EyeShape, type MouthShape } from '../arciePoses';

/** The screen's rectangle inside Arcie's SVG drawing. */
const SCREEN = { x: 45, y: 91, width: 82, height: 74 };
export const FACE_CANVAS = { width: 256, height: 232 };

const EYE = '#FFD4B0';
const PUPIL = '#1A0F08';
const MOUTH = '#FF6A3D';

function ellipse(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, fill: string) {
  g.fillStyle = fill;
  g.beginPath();
  g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  g.fill();
}

function line(g: CanvasRenderingContext2D, d: string, color: string, width: number) {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.lineCap = 'round';
  g.stroke(new Path2D(d));
}

function eyes(g: CanvasRenderingContext2D, shape: EyeShape, blinking: boolean) {
  if (shape === 'closed' || (blinking && (shape === 'open' || shape === 'wide'))) {
    line(g, 'M63 121 Q72 127 81 121', EYE, 2.8);
    line(g, 'M91 121 Q100 127 109 121', EYE, 2.8);
    return;
  }
  const open = shape === 'half' ? [6, 4] : shape === 'wide' ? [13, 3.6] : [11.5, 4.8];
  for (const x of [72, 100]) {
    if (shape === 'wink' && x === 100) {
      line(g, 'M91 122 Q100 127 109 122', EYE, 2.8);
      continue;
    }
    ellipse(g, x, shape === 'half' ? 123 : 120, 9.5, open[0], EYE);
    ellipse(g, x, shape === 'half' ? 124.5 : 121, open[1], open[1], PUPIL);
  }
}

function mouth(g: CanvasRenderingContext2D, shape: MouthShape) {
  if (shape === 'smile') line(g, 'M75 141 Q86 151 97 141', MOUTH, 3);
  else if (shape === 'smirk') line(g, 'M76 143 Q88 149 98 139', MOUTH, 3);
  else if (shape === 'hum') line(g, 'M75 148 Q86 156 97 148', EYE, 3);
  else if (shape === 'gasp') ellipse(g, 86, 145, 4, 4.6, MOUTH);
  else if (shape === 'talk') ellipse(g, 86, 145, 7.5, 6.5, MOUTH);
  else if (shape === 'yawn') ellipse(g, 86, 146, 8, 10.5, MOUTH);
  else {
    g.fillStyle = MOUTH;
    g.fill(new Path2D('M73 139 Q86 158 99 139 Z'));
  }
}

/** Speech steps the mouth through shut, open and the face's own shape. */
export function drawFace(g: CanvasRenderingContext2D, name: FaceName, blinking: boolean, lips: 'own' | 'shut' | 'open') {
  const face = FACES[name];
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#140D08';
  g.fillRect(0, 0, FACE_CANVAS.width, FACE_CANVAS.height);
  g.setTransform(FACE_CANVAS.width / SCREEN.width, 0, 0, FACE_CANVAS.height / SCREEN.height, 0, 0);
  g.translate(-SCREEN.x, -SCREEN.y);
  if ('brows' in face && face.brows) line(g, BROWS[face.brows], '#FFB08A', 2.6);
  if ('eyes' in face && face.eyes) eyes(g, face.eyes, blinking);
  mouth(g, lips === 'shut' ? 'smile' : lips === 'open' ? 'talk' : face.mouth);
}
