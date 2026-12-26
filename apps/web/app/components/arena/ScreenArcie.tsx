'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { animate, motion, useMotionValue, useSpring } from 'framer-motion';
import { Arcie } from './Arcie';
import { ArcieSound } from './ArcieSound';
import { useArcieStore } from './arcieStore';
import { arcieKind, loadArcie, tellArcie, useArcieLive, type ArcieScreen } from './arcieLive';
import { useAuthStore } from '../../store/useAuthStore';
import { NUDGE_SHOWN_MS, SCREEN_IDLE_STEP_MS, WALK_FRAME_MS, WALK_MS, gazeToward, idleTurn, nudgeAt } from './arcieLogic';
import { WALK_REST, composePose } from './arciePoses';
import type { Script } from './screenScripts';
import './screenArcie.css';

// Arcie on every Arena screen past the landing page. Where he stands on each
// is set in screenArcie.css; what he says is in screenScripts.ts.

export type Spot =
  | 'challenges'
  | 'archive'
  | 'case'
  | 'console'
  | 'profile'
  | 'account'
  | 'account-delete'
  | 'hold';

/** The screens AI Arcie has lines for. */
const AI_SCREENS: Partial<Record<Spot, ArcieScreen>> = {
  challenges: 'challenges',
  archive: 'archive',
  case: 'case',
  console: 'console',
  profile: 'profile',
};

/** Which way each spot's drawing faces: toward the content beside it. */
const MIRRORED: Record<Spot, boolean> = {
  challenges: false,
  archive: true,
  case: true,
  console: true,
  profile: true,
  account: false,
  'account-delete': false,
  hold: false,
};

/** Where he shrinks into the corner, matching the media queries in screenArcie.css. */
const DOCKED_AT: Record<Spot, string> = {
  challenges: '(max-width: 699px)',
  archive: '(max-width: 699px)',
  case: '(max-width: 1159px)',
  console: '(max-width: 699px)',
  profile: '(max-width: 699px)',
  account: '(max-width: 1069px)',
  'account-delete': '(max-width: 1329px)',
  hold: 'not all',
};

function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    useCallback(
      (onChange) => {
        const list = window.matchMedia(query);
        list.addEventListener('change', onChange);
        return () => list.removeEventListener('change', onChange);
      },
      [query],
    ),
    () => window.matchMedia(query).matches,
    () => false,
  );
}

const noSubscription = () => () => {};

/** A `once` idle line that was already said is silent: his pose stays, the bubble goes. */
function heardOnce<T extends { once?: boolean; line: string }>(m: T, heard: boolean): T {
  return m.once && heard ? { ...m, line: '' } : m;
}

export function ScreenArcie(props: Props) {
  // He depends on the window and the pointer, so there is nothing to render on
  // the server.
  const mounted = useSyncExternalStore(noSubscription, () => true, () => false);
  const menuOpen = useArcieStore((s) => s.menuOpen);
  const inMenu = props.spot === 'account' || props.spot === 'account-delete';
  if (!mounted || (menuOpen && !inMenu && props.spot !== 'hold')) return null;
  return <Guide {...props} />;
}

interface Props {
  spot: Spot;
  script: Script;
  /** The moment the screen's state calls for. A change shows it. */
  moment: string;
  /** The case this screen is about, for AI Arcie. */
  caseSlug?: string;
  /** Walk in from this side on arrival. */
  walkFrom?: 'left' | 'right';
}

/**
 * Elements the visitor points at or focuses can name a moment with
 * `data-arcie-say`. The last thing to happen wins: a change of `moment`, such
 * a hover, or a click on him.
 */
function Guide({ spot, script, moment, caseSlug, walkFrom }: Props) {
  const still = useMediaQuery('(prefers-reduced-motion: reduce)');
  const docked = useMediaQuery(DOCKED_AT[spot]);
  const holding = spot === 'hold';

  const [shown, setShown] = useState({ from: moment, key: moment, turn: 0 });
  // Idle lines marked `once` that this card has already said.
  const [heard, setHeard] = useState<number[]>([]);
  if (shown.from !== moment) {
    setShown({ from: moment, key: moment, turn: shown.turn + 1 });
    setHeard([]);
  }
  const say = useCallback((key: string) => {
    setShown((s) => (s.key === key ? s : { ...s, key, turn: s.turn + 1 }));
  }, []);

  const [idle, setIdle] = useState<number | null>(null);
  // A nudge is said once per quiet spell, and a new input starts the count again.
  const [nudge, setNudge] = useState<number | null>(null);
  const lastIdle = useRef<number | null>(null);
  const nudged = useRef<{ index: number | null; hide?: ReturnType<typeof setTimeout> }>({ index: null });
  // Set once, so a later change of screen size does not replay the walk.
  const [walkSide] = useState(() =>
    walkFrom && !window.matchMedia(`${DOCKED_AT[spot]}, (prefers-reduced-motion: reduce)`).matches ? walkFrom : null,
  );
  const [walking, setWalking] = useState(!!walkSide);
  const [walkStep, setWalkStep] = useState(0);
  const walkX = useMotionValue(walkSide === 'left' ? -200 : walkSide === 'right' ? 200 : 0);

  useEffect(() => {
    if (!walkSide) return;
    const walk = animate(walkX, 0, {
      duration: WALK_MS / 1000,
      ease: 'easeInOut',
      onComplete: () => setWalking(false),
    });
    const steps = setInterval(() => setWalkStep((s) => s + 1), WALK_FRAME_MS);
    return () => {
      walk.stop();
      clearInterval(steps);
    };
  }, [walkSide, walkX]);

  // AI Arcie hears about arrivals, results and long quiet spells. His written
  // line stays up until, and unless, one comes back for this moment.
  const aiScreen = AI_SCREENS[spot];
  const token = useAuthStore((s) => s.token);
  const aiReady = useArcieLive((s) => !!s.settings?.ai_on && s.settings.ai_available);
  const live = useArcieLive((s) => s.line);
  useEffect(() => {
    if (aiScreen) void loadArcie(token);
  }, [aiScreen, token]);
  useEffect(() => {
    const kind = arcieKind(shown.from, shown.turn === 0);
    if (aiScreen && aiReady && kind) tellArcie(aiScreen, kind, shown.turn, caseSlug);
  }, [aiScreen, aiReady, shown.from, shown.turn, caseSlug]);
  const quiet = idle !== null;
  useEffect(() => {
    if (aiScreen && aiReady && quiet) tellArcie(aiScreen, 'idle', shown.turn, caseSlug);
  }, [aiScreen, aiReady, quiet, shown.turn, caseSlug]);

  const written =
    nudge !== null && script.nudges
      ? script.nudges[nudge].moment
      : idle !== null
        ? heardOnce(script.idle[idle], heard.includes(idle))
        : (script.moments[shown.key] ?? script.moments[script.tour[0]]);
  const answered =
    live && live.screen === aiScreen && live.turn === shown.turn && nudge === null &&
    // An idle line ends with the quiet. Any other stays through it, unless a click
    // or a hover has moved him on from what the line was about.
    (live.kind === 'idle' ? quiet : shown.key === shown.from);
  const active = answered ? { ...written, label: 'LIVE', line: live.line, arms: live.arms, face: live.face } : written;
  const mirrored = docked || MIRRORED[spot];
  const pose = composePose(active.arms, active.face, mirrored);

  // Pointer, keys and scrolling all count as input, and end an idle action.
  const bodyRef = useRef<HTMLDivElement>(null);
  const lookX = useMotionValue(0);
  const lookY = useMotionValue(0);
  const gazeX = useSpring(lookX, { stiffness: 220, damping: 26 });
  const gazeY = useSpring(lookY, { stiffness: 220, damping: 26 });
  const cursor = useRef<{ x: number; y: number } | null>(null);
  const inputAt = useRef(0);
  const faceRef = useRef({ mirrored, walking });

  /** Point his eyes at the cursor, or the last tap. */
  const look = useCallback(() => {
    const body = bodyRef.current;
    const at = cursor.current;
    const { mirrored: turned, walking: busy } = faceRef.current;
    if (busy) {
      lookX.set(WALK_REST.x);
      lookY.set(WALK_REST.y);
    } else if (body && at) {
      const box = body.getBoundingClientRect();
      const faceX = box.left + box.width * (turned ? 0.56 : 0.44);
      const faceY = box.top + box.height * (holding ? 0.62 : 0.46);
      const next = gazeToward(at.x - faceX, at.y - faceY, window.innerWidth, window.innerHeight);
      lookX.set(next.x);
      lookY.set(next.y);
    } else {
      lookX.set(0);
      lookY.set(0);
    }
  }, [holding, lookX, lookY]);

  useEffect(() => {
    faceRef.current = { mirrored, walking };
    look();
  }, [mirrored, walking, look]);

  useEffect(() => {
    inputAt.current = Date.now();
    const onInput = () => {
      inputAt.current = Date.now();
      const before = lastIdle.current;
      if (before !== null && script.idle[before]?.once) setHeard((h) => (h.includes(before) ? h : [...h, before]));
      lastIdle.current = null;
      setIdle(null);
      setNudge(null);
      clearTimeout(nudged.current.hide);
      nudged.current.index = null;
    };
    const onPointer = (e: PointerEvent) => {
      // A finger dragging is a scroll, not somewhere to look.
      if (e.type === 'pointermove' && e.pointerType === 'touch') return onInput();
      cursor.current = { x: e.clientX, y: e.clientY };
      look();
      onInput();
    };
    const onLeave = (e: PointerEvent) => {
      // Lifting a finger "leaves" too, and he should keep looking at the tap.
      if (e.pointerType === 'touch') return;
      cursor.current = null;
      look();
    };
    const onPoint = (e: Event) => {
      const key = (e.target as Element).closest?.<HTMLElement>('[data-arcie-say]')?.dataset.arcieSay;
      if (key && key in script.moments) say(key);
    };
    const passive = { passive: true, capture: true } as const;
    window.addEventListener('pointermove', onPointer, passive);
    window.addEventListener('pointerdown', onPointer, passive);
    window.addEventListener('keydown', onInput, passive);
    window.addEventListener('scroll', onInput, passive);
    document.addEventListener('pointerover', onPoint, passive);
    document.addEventListener('focusin', onPoint, passive);
    document.documentElement.addEventListener('pointerleave', onLeave);
    return () => {
      window.removeEventListener('pointermove', onPointer, passive);
      window.removeEventListener('pointerdown', onPointer, passive);
      window.removeEventListener('keydown', onInput, passive);
      window.removeEventListener('scroll', onInput, passive);
      document.removeEventListener('pointerover', onPoint, passive);
      document.removeEventListener('focusin', onPoint, passive);
      document.documentElement.removeEventListener('pointerleave', onLeave);
    };
  }, [script, say, look]);

  const idleCount = script.idle.length;
  const nudges = script.nudges;
  useEffect(() => {
    if (still) return;
    const timer = setInterval(() => {
      if (document.hidden) return;
      const rested = Date.now() - inputAt.current;
      const turn = idleTurn(rested, idleCount);
      // A line he has moved on from is not said again on the next round.
      const before = lastIdle.current;
      if (before !== null && before !== turn && script.idle[before]?.once) {
        setHeard((h) => (h.includes(before) ? h : [...h, before]));
      }
      lastIdle.current = turn;
      setIdle(turn);
      const due = nudgeAt(rested, nudges);
      if (due !== null && due !== nudged.current.index) {
        nudged.current.index = due;
        clearTimeout(nudged.current.hide);
        setNudge(due);
        nudged.current.hide = setTimeout(() => setNudge(null), NUDGE_SHOWN_MS);
      }
    }, SCREEN_IDLE_STEP_MS / 9);
    return () => clearInterval(timer);
  }, [still, idleCount, nudges, script.idle]);
  useEffect(() => {
    const state = nudged.current;
    return () => clearTimeout(state.hide);
  }, []);

  const next = () => {
    const at = script.tour.indexOf(shown.key);
    say(script.tour[(at + 1) % script.tour.length]);
  };

  const act = still || walking || idle !== null || nudge !== null ? undefined : active.act;
  const speaking = !walking && !!active.line;

  return (
    <div
      className={`sa-layer ${holding ? 'sa-holding' : ''}`}
      data-spot={spot}
      // Pressing him must not close the account menu he stands beside.
      data-am-keep
    >
      <motion.div
        className="sa-bubble"
        role="status"
        initial={false}
        animate={speaking ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.9 }}
        transition={still ? { duration: 0 } : { type: 'spring', stiffness: 380, damping: 26 }}
        style={{ visibility: speaking ? 'visible' : 'hidden' }}
      >
        <b>ARCIE · {active.label}</b>
        {active.line}
        {holding && <ArcieSound className="sa-sound sa-sound-ico sa-sound-inside" />}
        <span className="sa-tail" />
      </motion.div>
      <motion.div ref={bodyRef} className="sa-body" style={{ x: walkX }}>
        <button type="button" className="sa-btn" onClick={next} aria-label="Arcie. Click for his next line">
          {/* Remounted on each new moment, so a jump plays again. */}
          <div key={shown.turn} className={act ? `sa-${act}` : undefined}>
            <Arcie
              pose={pose}
              gaze={{ x: gazeX, y: gazeY }}
              label={walking ? 'Arcie walking' : 'Arcie'}
              walkFrame={walking ? walkStep : null}
              walkingLeft={walkSide === 'right'}
              still={still}
              holding={holding}
            />
          </div>
        </button>
      </motion.div>
      <ArcieSound className="sa-sound" />
    </div>
  );
}
