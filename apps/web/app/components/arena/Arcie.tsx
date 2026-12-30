'use client';

import { useEffect, useId, useState } from 'react';
import { motion, useTransform, type MotionValue } from 'framer-motion';
import { blinkGap } from './arcieLogic';
import { STANDING_LEGS, WALK_FRAMES, type Arm, type Boot, type Pose } from './arciePoses';

/**
 * Arcie, the Arena's guide: a flat SVG retro TV lit from the top left, with an
 * extruded body, a glass screen and a contact shadow. One drawing covers every
 * pose in the design canvas; `pose` picks the arms, face and stance.
 */
export function Arcie({
  pose,
  gaze,
  label,
  walkFrame = null,
  walkingLeft = false,
  surprised = false,
  still = false,
  holding = false,
}: {
  pose: Pose;
  /** Pupil offset as seen on screen, whichever way the body faces. */
  gaze: { x: MotionValue<number>; y: MotionValue<number> };
  label: string;
  /** Index into the walk cycle, or null when standing. */
  walkFrame?: number | null;
  walkingLeft?: boolean;
  /** The cursor is over him: round eyes, raised brows, small "o". */
  surprised?: boolean;
  /** Reduced motion: no bob or wave. He still blinks. */
  still?: boolean;
  /** Peeking over an edge and holding it with both hands, as on sign-in. */
  holding?: boolean;
}) {
  const id = `arcie${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const url = (name: string) => `url(#${id}-${name})`;

  const step = walkFrame === null ? null : WALK_FRAMES[walkFrame % WALK_FRAMES.length];
  const walking = step !== null;
  const legs = step?.legs ?? STANDING_LEGS;
  const left = step?.left ?? pose.left;
  const right = step?.right ?? pose.right;
  const mirrored = walking ? walkingLeft : !!pose.mirrored;
  const bobbing = !walking && !still;

  const face: Pick<Pose, 'brows' | 'eyes' | 'mouth' | 'blush' | 'bars'> = walking
    ? { brows: 'soft', eyes: 'open', mouth: 'smile', blush: true }
    : surprised
      ? { brows: 'raised', eyes: 'open', mouth: 'gasp', blush: false }
      : pose;

  const blink = useBlink(face.eyes === 'open' || face.eyes === 'wide');
  const pupilX = useTransform(gaze.x, (v) => (mirrored ? -v : v));

  const loop = { duration: 2.6, ease: 'easeInOut' as const, repeat: Infinity };

  const screenFace = (
    <>
      {face.bars && <TestBars />}
      {face.blush && (
        <g filter={url('soft')} opacity=".55">
          <ellipse cx="62" cy="138" rx="6" ry="3.5" fill="#FF6A3D" />
          <ellipse cx="110" cy="138" rx="6" ry="3.5" fill="#FF6A3D" />
        </g>
      )}
      {face.brows && (
        <path d={BROWS[face.brows]} fill="none" stroke="#FFB08A" strokeWidth="2.6" strokeLinecap="round" opacity=".9" />
      )}
      <Eyes shape={face.eyes} blink={blink} surprised={surprised} glow={url('glow')} x={pupilX} y={gaze.y} />
      <Mouth shape={face.mouth} glow={url('glow')} />

      {/* Glass glare and inner edge of the screen. */}
      <path d="M51 104 Q52 96 62 96 H86 Q64 100 56 126 Z" fill="#FFFFFF" opacity=".09" />
      <rect x="45" y="91" width="82" height="74" rx="13" fill="none" stroke="#000000" strokeWidth="3" opacity=".35" />
      <Controls knob={url('knob')} />
    </>
  );

  if (holding) {
    return (
      <svg
        viewBox="0 26 240 156"
        width="100%"
        role="img"
        aria-label={label}
        style={{ display: 'block', overflow: 'visible', height: 'auto' }}
      >
        <Defs id={id} />
        <clipPath id={`${id}-edge`}>
          <rect x="-40" y="0" width="300" height="169" />
        </clipPath>
        <g transform="translate(20 0)">
          <g clipPath={url('edge')}>
            <Body url={url} low />
            {screenFace}
            {/* The shade the edge he holds casts on him. */}
            <rect x="34" y="158" width="130" height="12" fill="#000000" opacity=".22" />
          </g>
          <Limb d="M36 136 C22 140 12 152 10 163" />
          <Limb d="M156 136 C170 140 180 152 182 163" />
          <Grip x={10} fill={url('glove')} />
          <Grip x={182} fill={url('glove')} />
        </g>
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 240 260"
      width="100%"
      role="img"
      aria-label={label}
      style={{ display: 'block', overflow: 'visible', height: 'auto' }}
    >
      <Defs id={id} />
      <g transform={mirrored ? 'translate(240 0) scale(-1 1)' : undefined}>
        <g transform="translate(20 0)">
          <motion.ellipse
            cx="100"
            cy="246"
            rx={walking ? 50 : 58}
            ry="7"
            fill="#000000"
            opacity={0.55}
            filter={url('soft')}
            style={{ transformBox: 'fill-box', originX: 0.5, originY: 0.5 }}
            animate={bobbing ? { scaleX: [1, 0.9, 1], opacity: [0.55, 0.4, 0.55] } : { scaleX: 1, opacity: 0.55 }}
            transition={bobbing ? loop : { duration: 0 }}
          />
          <motion.g
            animate={bobbing ? { y: [0, -4, 0] } : { y: step ? -step.lift : 0 }}
            transition={bobbing ? loop : { duration: 0 }}
          >
            <g transform={pose.lean && !walking && !surprised ? 'rotate(-11 100 236)' : undefined}>
              <Limb d={legs.left} />
              <Limb d={legs.right} />
              <Foot boot={legs.leftBoot} fill={url('boot')} />
              <Foot boot={legs.rightBoot} fill={url('boot')} />
              <Body url={url} />

              {screenFace}

              <Hand arm={left} fill={url('glove')} />
              {pose.waving && !walking ? (
                <motion.g
                  style={{ transformBox: 'fill-box', originX: 0, originY: 1 }}
                  animate={still ? { rotate: 0 } : { rotate: [-12, 14, -12] }}
                  transition={still ? { duration: 0 } : { duration: 1.3, ease: 'easeInOut', repeat: Infinity }}
                >
                  <Hand arm={right} fill={url('glove')} />
                </motion.g>
              ) : (
                <Hand arm={right} fill={url('glove')} />
              )}
            </g>
          </motion.g>
        </g>
      </g>
    </svg>
  );
}

/** Open, half shut, closed, half shut, open: 60 ms, 80 ms, 60 ms. */
function useBlink(enabled: boolean): 'open' | 'half' | 'closed' {
  const [phase, setPhase] = useState<'open' | 'half' | 'closed'>('open');

  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout>;
    const run = (frames: Array<['open' | 'half' | 'closed', number]>) => {
      const [[next, hold], ...rest] = frames;
      setPhase(next);
      timer = setTimeout(() => (rest.length ? run(rest) : wait()), hold);
    };
    const once: Array<['open' | 'half' | 'closed', number]> = [
      ['half', 60],
      ['closed', 80],
      ['half', 60],
    ];
    const wait = () => {
      timer = setTimeout(() => {
        // Now and then he blinks twice.
        const double = Math.random() < 0.2;
        run(double ? [...once, ['open', 120], ...once, ['open', 0]] : [...once, ['open', 0]]);
      }, blinkGap());
    };
    wait();
    return () => clearTimeout(timer);
  }, [enabled]);

  return enabled ? phase : 'open';
}

export const BROWS = {
  soft: 'M62 104 Q72 99 82 104 M90 104 Q100 99 110 104',
  raised: 'M62 102 Q72 95 82 101 M90 101 Q100 95 110 102',
  flat: 'M63 105 H81 M91 105 H109',
  cocked: 'M62 104 Q72 100 82 104 M90 100 Q100 93 110 99',
};

function Eyes({
  shape,
  blink,
  surprised,
  glow,
  x,
  y,
}: {
  shape: Pose['eyes'];
  blink: 'open' | 'half' | 'closed';
  surprised: boolean;
  glow: string;
  x: MotionValue<number>;
  y: MotionValue<number>;
}) {
  if (!shape) return null;

  const lid = (d: string) => <path d={d} fill="none" stroke="#FFD4B0" strokeWidth="2.8" strokeLinecap="round" />;

  if (shape === 'closed' || (blink === 'closed' && (shape === 'open' || shape === 'wide'))) {
    return (
      <g filter={glow}>
        {lid('M63 121 Q72 127 81 121')}
        {lid('M91 121 Q100 127 109 121')}
      </g>
    );
  }

  if (shape === 'wink') {
    return (
      <>
        <g filter={glow}>
          <ellipse cx="72" cy="120" rx="9.5" ry="11.5" fill="#FFD4B0" />
        </g>
        <motion.g style={{ x, y }}>
          <circle cx="72" cy="121" r="4.8" fill="#1A0F08" />
          <circle cx="70.4" cy="118.6" r="1.6" fill="#FFFFFF" />
        </motion.g>
        {lid('M91 122 Q100 127 109 122')}
      </>
    );
  }

  if (shape === 'half' || blink === 'half') {
    return (
      <>
        <g filter={glow}>
          <ellipse cx="72" cy="123" rx="9.5" ry="6" fill="#FFD4B0" />
          <ellipse cx="100" cy="123" rx="9.5" ry="6" fill="#FFD4B0" />
        </g>
        <circle cx="72" cy="124.5" r="4" fill="#1A0F08" />
        <circle cx="100" cy="124.5" r="4" fill="#1A0F08" />
        <path d="M62 121 H82 M90 121 H110" stroke="#120D08" strokeWidth="2.4" />
      </>
    );
  }

  const wide = surprised || shape === 'wide';
  const ry = wide ? 13 : 11.5;
  const pupil = wide ? 3.6 : 4.8;
  return (
    <>
      <g filter={glow}>
        <ellipse cx="72" cy="120" rx="9.5" ry={ry} fill="#FFD4B0" />
        <ellipse cx="100" cy="120" rx="9.5" ry={ry} fill="#FFD4B0" />
      </g>
      <motion.g style={{ x, y }}>
        <circle cx="72" cy="121" r={pupil} fill="#1A0F08" />
        <circle cx="100" cy="121" r={pupil} fill="#1A0F08" />
        <circle cx="70.4" cy="118.6" r="1.6" fill="#FFFFFF" />
        <circle cx="98.4" cy="118.6" r="1.6" fill="#FFFFFF" />
      </motion.g>
    </>
  );
}

function Mouth({ shape, glow }: { shape: Pose['mouth']; glow: string }) {
  const line = (d: string, color = '#FF6A3D') => (
    <path d={d} fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" />
  );

  switch (shape) {
    case 'smile':
      return <g filter={glow}>{line('M75 141 Q86 151 97 141')}</g>;
    case 'smirk':
      return <g filter={glow}>{line('M76 143 Q88 149 98 139')}</g>;
    case 'hum':
      return line('M75 148 Q86 156 97 148', '#FFD4B0');
    case 'gasp':
      return (
        <g filter={glow}>
          <ellipse cx="86" cy="145" rx="4" ry="4.6" fill="#FF6A3D" />
        </g>
      );
    case 'grin':
      return (
        <>
          <g filter={glow}>
            <path d="M73 139 Q86 158 99 139 Z" fill="#FF6A3D" />
          </g>
          <path d="M80 147 Q86 152 92 147" fill="none" stroke="#FFD4B0" strokeWidth="1.8" strokeLinecap="round" />
        </>
      );
    case 'talk':
      return (
        <>
          <g filter={glow}>
            <ellipse cx="86" cy="145" rx="7.5" ry="6.5" fill="#FF6A3D" />
          </g>
          <ellipse cx="86" cy="148" rx="4" ry="2" fill="#FFD4B0" opacity=".7" />
        </>
      );
    case 'yawn':
      return (
        <>
          <g filter={glow}>
            <ellipse cx="86" cy="146" rx="8" ry="10.5" fill="#FF6A3D" />
          </g>
          <ellipse cx="86" cy="151" rx="4.5" ry="3" fill="#FFD4B0" opacity=".6" />
        </>
      );
  }
}

/** A glove curled over the edge: the palm, then three fingers below it. */
function Grip({ x, fill }: { x: number; fill: string }) {
  const glove = { fill, stroke: '#3A2A1E' };
  return (
    <>
      <ellipse cx={x} cy="166" rx="11" ry="7.5" strokeWidth="1.5" {...glove} />
      <ellipse cx={x - 3} cy="163.5" rx="3.5" ry="2" fill="#FFFFFF" opacity=".7" />
      {[-6.5, 0, 6.5].map((dx) => (
        <ellipse key={dx} cx={x + dx} cy="175" rx="3.3" ry="5" strokeWidth="1.3" {...glove} />
      ))}
    </>
  );
}

/** An arm or leg: a dark outline stroke with the yellow tube on top. */
function Limb({ d }: { d: string }) {
  return (
    <>
      <path d={d} fill="none" stroke="#9C6E1C" strokeWidth="7.5" strokeLinecap="round" />
      <path d={d} fill="none" stroke="#F4C04A" strokeWidth="4.2" strokeLinecap="round" />
    </>
  );
}

function Hand({ arm, fill }: { arm: Arm; fill: string }) {
  const { x, y } = arm;
  const open = arm.hand === 'open';
  const glove = { fill, stroke: '#3A2A1E' };
  // The waving hand is drawn a touch larger than the rest.
  const radius = x === 182 && y === 66 ? 8 : 7.5;

  return (
    <>
      <Limb d={arm.path} />
      {open && (
        <>
          <ellipse cx={x - 5} cy={y - 7} rx="2.6" ry="4" strokeWidth="1.3" {...glove} />
          <ellipse cx={x} cy={y - 8.5} rx="2.6" ry="4.4" strokeWidth="1.3" {...glove} />
          <ellipse cx={x + 5} cy={y - 7} rx="2.6" ry="4" strokeWidth="1.3" {...glove} />
          <ellipse
            cx={x + 8}
            cy={y + 1}
            rx="2.4"
            ry="3.6"
            strokeWidth="1.3"
            transform={`rotate(40 ${x + 8} ${y + 1})`}
            {...glove}
          />
        </>
      )}
      <circle cx={x} cy={y} r={radius} strokeWidth="1.5" {...glove} />
      <circle cx={x - 2.2} cy={y - 2.4} r={radius === 8 ? 2.56 : 2.4} fill="#FFFFFF" opacity=".7" />
    </>
  );
}

function Foot({ boot, fill }: { boot: Boot; fill: string }) {
  return (
    <g transform={`translate(${boot.x} ${boot.y}) rotate(${boot.tilt})`}>
      <path d="M-11 4 Q-11 -7 -1 -7 Q13 -6 14 4 Z" fill={fill} stroke="#3A2A1E" strokeWidth="1.4" />
      <rect x="-12" y="2.5" width="27" height="4" rx="2" fill="#2E1E15" />
      <ellipse cx="-3" cy="-3.5" rx="4" ry="1.6" fill="#FFFFFF" opacity=".25" />
    </g>
  );
}

/** Antennae, the three stacked layers that make the box, and the screen. */
function Body({ url, low = false }: { url: (name: string) => string; low?: boolean }) {
  // Shorter antennae when he holds a card, to fit under the top bar.
  const [left, right] = low ? [{ x: 72, y: 40 }, { x: 132, y: 36 }] : [{ x: 64, y: 24 }, { x: 138, y: 18 }];
  return (
    <>
      <path d={`M92 ${low ? 74 : 72} L${left.x} ${left.y}`} stroke="#3A2A1E" strokeWidth="2.6" strokeLinecap="round" />
      <path d={`M112 ${low ? 72 : 70} L${right.x} ${right.y}`} stroke="#3A2A1E" strokeWidth="2.6" strokeLinecap="round" />
      {[left, right].map((tip) => (
        <g key={tip.x}>
          <circle cx={tip.x} cy={tip.y} r="5" fill={url('ball')} stroke="#3A2A1E" strokeWidth="1.2" />
          <circle cx={tip.x - 1.4} cy={tip.y - 1.6} r="1.5" fill="#FFFFFF" opacity=".9" />
        </g>
      ))}
      <rect x="46" y="68" width="124" height="100" rx="18" fill="#9A6A18" stroke="#3A2A1E" strokeWidth="2" />
      <rect x="40" y="73" width="124" height="100" rx="18" fill={url('side')} />
      <ellipse cx="104" cy="71" rx="15" ry="5" fill="#6B4A38" stroke="#3A2A1E" strokeWidth="1.5" />
      <ellipse cx="101" cy="69.5" rx="6" ry="1.4" fill="#FFFFFF" opacity=".25" />
      <rect x="34" y="78" width="124" height="100" rx="18" fill={url('front')} stroke="#3A2A1E" strokeWidth="2.2" />
      <path d="M38 128 V98 Q38 82 54 82 H128" fill="none" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" opacity=".55" />
      <path d="M44 174 H140 Q154 174 154 160" fill="none" stroke="#7A5212" strokeWidth="2.4" strokeLinecap="round" opacity=".45" />
      <rect x="42" y="88" width="88" height="80" rx="15" fill="#5A3E2E" stroke="#3A2A1E" strokeWidth="1.6" />
      <rect x="45" y="91" width="82" height="74" rx="13" fill={url('scr')} />
      <rect x="45" y="91" width="82" height="74" rx="13" fill={url('sglow')} />
    </>
  );
}

/** The two knobs and speaker slots on his right side. */
function Controls({ knob }: { knob: string }) {
  return (
    <>
      {[106, 128].map((cy) => (
        <g key={cy}>
          <circle cx="145" cy={cy} r="7.2" fill={knob} stroke="#3A2A1E" strokeWidth="1.3" />
          <path d={`M145 ${cy - 5} V${cy - 1}`} stroke="#FFC59E" strokeWidth="1.4" strokeLinecap="round" />
        </g>
      ))}
      {[146, 151, 156, 161].map((y) => (
        <path key={y} d={`M138 ${y} H152`} stroke="#9C6E1C" strokeWidth="1.6" strokeLinecap="round" />
      ))}
    </>
  );
}

const BAR_COLORS = ['#FFF1D6', '#FFD45C', '#FFB08A', '#FF6A3D', '#D9531F', '#8E3A18', '#3A2A1E'];
// y, height, opacity
const SCAN_LINES = [
  [96, 2, 0.35],
  [103, 1, 0.2],
  [110, 3, 0.4],
  [121, 1, 0.25],
  [128, 2, 0.45],
  [137, 1, 0.2],
  [144, 3, 0.35],
  [153, 1, 0.3],
  [159, 2, 0.2],
];

function TestBars() {
  return (
    <>
      {BAR_COLORS.map((color, i) => (
        <rect key={color} x={50 + i * 11} y="96" width="10" height="40" fill={color} opacity=".55" />
      ))}
      {SCAN_LINES.map(([y, height, opacity]) => (
        <rect key={y} x="46" y={y} width="80" height={height} fill="#FFD4B0" opacity={opacity} />
      ))}
    </>
  );
}

function Defs({ id }: { id: string }) {
  return (
    <defs>
      <linearGradient id={`${id}-front`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#FFE68F" />
        <stop offset=".42" stopColor="#FFCF4A" />
        <stop offset="1" stopColor="#E39E26" />
      </linearGradient>
      <linearGradient id={`${id}-side`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#D99A2A" />
        <stop offset="1" stopColor="#8E6216" />
      </linearGradient>
      <radialGradient id={`${id}-scr`} cx=".42" cy=".38" r=".75">
        <stop offset="0" stopColor="#2E1D12" />
        <stop offset=".7" stopColor="#140D08" />
        <stop offset="1" stopColor="#080504" />
      </radialGradient>
      <radialGradient id={`${id}-sglow`} cx=".5" cy=".55" r=".6">
        <stop offset="0" stopColor="#FF6A3D" stopOpacity=".26" />
        <stop offset="1" stopColor="#FF6A3D" stopOpacity="0" />
      </radialGradient>
      <radialGradient id={`${id}-knob`} cx=".35" cy=".3" r=".8">
        <stop offset="0" stopColor="#9A7058" />
        <stop offset=".55" stopColor="#5A3E2E" />
        <stop offset="1" stopColor="#2E2018" />
      </radialGradient>
      <radialGradient id={`${id}-ball`} cx=".35" cy=".3" r=".8">
        <stop offset="0" stopColor="#FFF3E2" />
        <stop offset=".5" stopColor="#FFB27A" />
        <stop offset="1" stopColor="#D9662F" />
      </radialGradient>
      <radialGradient id={`${id}-glove`} cx=".35" cy=".3" r=".85">
        <stop offset="0" stopColor="#FFFBF2" />
        <stop offset=".65" stopColor="#F6E3C4" />
        <stop offset="1" stopColor="#D9BE92" />
      </radialGradient>
      <linearGradient id={`${id}-boot`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#8E624A" />
        <stop offset="1" stopColor="#4A3022" />
      </linearGradient>
      <filter id={`${id}-glow`} x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="1.8" result="b" />
        <feMerge>
          <feMergeNode in="b" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
      <filter id={`${id}-soft`} x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="4" />
      </filter>
    </defs>
  );
}
