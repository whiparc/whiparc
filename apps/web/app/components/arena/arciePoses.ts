// Arcie's drawings, as data. Every number here is taken from the "Landing v2"
// and "Arcie, motion and look spec" boards of the Whiparc Arena design canvas,
// in the character's own 240 x 260 SVG coordinates.

export type BrowShape = 'soft' | 'raised' | 'flat' | 'cocked';
export type EyeShape = 'open' | 'wide' | 'half' | 'closed' | 'wink';
export type MouthShape = 'smile' | 'grin' | 'smirk' | 'yawn' | 'gasp' | 'talk' | 'hum';

export interface Arm {
  path: string;
  hand: 'fist' | 'open';
  /** Centre of the hand. */
  x: number;
  y: number;
}

export interface Pose {
  left: Arm;
  right: Arm;
  brows?: BrowShape;
  eyes?: EyeShape;
  mouth: MouthShape;
  blush: boolean;
  /** Where the pupils rest when they are not following the cursor. */
  rest: { x: number; y: number };
  /** Drawn facing the other way, to turn toward content on his left. */
  mirrored?: boolean;
  /** Leans to look around. */
  lean?: boolean;
  /** Shows channel test bars in place of a face. */
  bars?: boolean;
  /** The right arm waves. */
  waving?: boolean;
}

const fist = (path: string, x: number, y: number): Arm => ({ path, hand: 'fist', x, y });
const open = (path: string, x: number, y: number): Arm => ({ path, hand: 'open', x, y });

const LEFT_DOWN = fist('M34 128 C18 134 14 152 20 165', 21, 170);
const RIGHT_DOWN = fist('M158 128 C174 134 178 152 172 165', 171, 170);
const LEFT_RAISED = open('M34 128 C14 132 10 120 18 106', 19, 101);
const RIGHT_POINTING = open('M158 126 C176 126 188 120 198 110', 200, 106);

const IDLE_FACE = { brows: 'soft', eyes: 'open', mouth: 'smile', blush: true, rest: { x: 0, y: 0 } } as const;

export const POSES = {
  watch: { ...IDLE_FACE, left: LEFT_DOWN, right: RIGHT_DOWN },
  wave: {
    ...IDLE_FACE,
    mouth: 'grin',
    left: LEFT_DOWN,
    right: { ...open('M158 124 C178 116 186 98 182 74', 182, 66) },
    waving: true,
  },
  tune: {
    brows: 'flat',
    eyes: 'open',
    mouth: 'smirk',
    blush: false,
    rest: { x: 2, y: -3 },
    left: LEFT_DOWN,
    right: fist('M158 124 C182 104 168 52 146 30', 142, 26),
  },
  stretch: {
    brows: 'raised',
    eyes: 'closed',
    mouth: 'yawn',
    blush: false,
    rest: { x: 0, y: 0 },
    left: open('M34 124 C20 100 28 70 42 50', 44, 44),
    right: open('M158 124 C172 100 164 70 150 50', 148, 44),
  },
  peek: {
    brows: 'cocked',
    eyes: 'open',
    mouth: 'gasp',
    blush: false,
    rest: { x: 4, y: 1 },
    lean: true,
    left: LEFT_DOWN,
    right: RIGHT_DOWN,
  },
  // Turning his own knob: test bars first, then his face comes back.
  channelBars: {
    mouth: 'hum',
    blush: false,
    rest: { x: 0, y: 0 },
    bars: true,
    left: LEFT_DOWN,
    right: fist('M158 128 C176 132 176 112 156 108', 152, 106),
  },
  channel: { ...IDLE_FACE, left: LEFT_DOWN, right: fist('M158 128 C176 132 176 112 156 108', 152, 106) },
  // Beside the case: stands on its right and points back at it.
  point: {
    brows: 'raised',
    eyes: 'open',
    mouth: 'talk',
    blush: true,
    rest: { x: -3, y: 1 },
    mirrored: true,
    left: LEFT_DOWN,
    right: RIGHT_POINTING,
  },
  present: { ...IDLE_FACE, rest: { x: 3, y: 0 }, left: LEFT_DOWN, right: RIGHT_POINTING },
  // Beside the Top 15: mirrored, winking.
  wink: {
    brows: 'cocked',
    eyes: 'wink',
    mouth: 'smirk',
    blush: true,
    rest: { x: 1, y: 0 },
    mirrored: true,
    left: LEFT_RAISED,
    right: RIGHT_DOWN,
  },
  // Signal lost: shown once after an account is deleted.
  lost: { left: LEFT_DOWN, right: RIGHT_DOWN, mouth: 'hum', blush: false, rest: { x: 0, y: 0 }, bars: true },
  // Small in the corner of a phone screen.
  docked: { ...IDLE_FACE, rest: { x: -3, y: 0 }, mirrored: true, left: LEFT_RAISED, right: RIGHT_DOWN },
} satisfies Record<string, Pose>;

export type PoseName = keyof typeof POSES;

// The Arena screens past the landing page ("Arcie - every screen" on the design
// canvas) name a pose and a face separately, so those are kept apart here.

export const ARMS = {
  rest: { left: LEFT_DOWN, right: RIGHT_DOWN },
  point: { left: LEFT_DOWN, right: RIGHT_POINTING },
  peek: { left: LEFT_DOWN, right: RIGHT_DOWN, lean: true },
  talk: { left: LEFT_RAISED, right: RIGHT_DOWN },
  stretch: { left: POSES.stretch.left, right: POSES.stretch.right },
  tune: { left: LEFT_DOWN, right: POSES.tune.right },
  knob: { left: LEFT_DOWN, right: POSES.channel.right },
  wave: { left: LEFT_DOWN, right: POSES.wave.right, waving: true },
} satisfies Record<string, Pick<Pose, 'left' | 'right' | 'lean' | 'waving'>>;

export const FACES = {
  smile: { brows: 'soft', eyes: 'open', mouth: 'smile', blush: true },
  happy: { brows: 'soft', eyes: 'open', mouth: 'grin', blush: true },
  talk: { brows: 'raised', eyes: 'open', mouth: 'talk', blush: true },
  wide: { brows: 'raised', eyes: 'wide', mouth: 'gasp', blush: false },
  curious: { brows: 'cocked', eyes: 'open', mouth: 'gasp', blush: false },
  focused: { brows: 'flat', eyes: 'open', mouth: 'smirk', blush: false },
  yawn: { brows: 'raised', eyes: 'closed', mouth: 'yawn', blush: false },
  half: { brows: 'flat', eyes: 'half', mouth: 'smile', blush: false },
  closed: { brows: 'soft', eyes: 'closed', mouth: 'smile', blush: true },
  wink: { brows: 'cocked', eyes: 'wink', mouth: 'smirk', blush: true },
  // Test bars over the screen instead of a face.
  static: { mouth: 'hum', blush: false, bars: true },
} satisfies Record<string, Pick<Pose, 'brows' | 'eyes' | 'mouth' | 'blush' | 'bars'>>;

export type ArmsName = keyof typeof ARMS;
export type FaceName = keyof typeof FACES;

export function composePose(arms: ArmsName, face: FaceName, mirrored: boolean): Pose {
  return { ...ARMS[arms], ...FACES[face], rest: { x: 0, y: 0 }, mirrored };
}

export interface Boot {
  x: number;
  y: number;
  tilt: number;
}

export interface Legs {
  left: string;
  right: string;
  leftBoot: Boot;
  rightBoot: Boot;
}

export const STANDING_LEGS: Legs = {
  left: 'M82 176 C81 196 78 214 80 232',
  right: 'M116 176 C117 196 120 214 118 232',
  leftBoot: { x: 80, y: 236, tilt: 0 },
  rightBoot: { x: 119, y: 236, tilt: 0 },
};

/** The four-step walk cycle. `lift` is the bounce, in SVG units. */
export const WALK_FRAMES: Array<{ legs: Legs; left: Arm; right: Arm; lift: number }> = [
  {
    legs: {
      left: 'M82 176 C78 196 68 212 62 229',
      right: 'M116 176 C122 194 130 208 138 222',
      leftBoot: { x: 60, y: 233, tilt: -8 },
      rightBoot: { x: 140, y: 226, tilt: 18 },
    },
    left: fist('M34 128 C22 140 26 156 38 166', 40, 170),
    right: fist('M158 128 C174 134 184 146 188 158', 189, 163),
    lift: 0,
  },
  {
    legs: {
      left: 'M82 176 C82 196 84 214 86 232',
      right: 'M116 176 C124 190 118 204 108 214',
      leftBoot: { x: 86, y: 236, tilt: 0 },
      rightBoot: { x: 106, y: 218, tilt: 10 },
    },
    left: fist('M34 128 C20 136 18 152 24 164', 25, 169),
    right: fist('M158 128 C172 136 174 152 168 164', 167, 169),
    lift: 3,
  },
  {
    legs: {
      left: 'M82 176 C76 192 66 206 58 220',
      right: 'M116 176 C120 196 126 214 132 231',
      leftBoot: { x: 58, y: 224, tilt: 18 },
      rightBoot: { x: 134, y: 235, tilt: -8 },
    },
    left: fist('M34 128 C20 134 12 146 10 158', 9, 163),
    right: fist('M158 128 C170 140 168 156 156 166', 154, 170),
    lift: 0,
  },
  {
    legs: {
      left: 'M82 176 C90 190 84 204 76 214',
      right: 'M116 176 C116 196 114 214 112 232',
      leftBoot: { x: 74, y: 218, tilt: 10 },
      rightBoot: { x: 112, y: 236, tilt: 0 },
    },
    left: fist('M34 128 C20 136 18 152 24 164', 25, 169),
    right: fist('M158 128 C172 136 174 152 168 164', 167, 169),
    lift: 3,
  },
];

/** While walking the pupils look ahead. */
export const WALK_REST = { x: 3, y: 0 };
