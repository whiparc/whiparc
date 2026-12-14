'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from 'react';
import { animate, motion, useMotionValue, useSpring, type MotionValue } from 'framer-motion';
import { Arcie } from './Arcie';
import {
  CHANNEL_BARS_MS,
  DOCKED_LINE,
  HERO_LINES,
  IDLE_ACTION_MS,
  IDLE_AFTER_MS,
  INTRO_MS,
  SECTION_LINES,
  SECTION_ORDER,
  WALK_FRAME_MS,
  WALK_MS,
  gazeToward,
  nextIdleAction,
  placeFor,
  type IdleAction,
  type Place,
  type SectionId,
} from './arcieLogic';
import { POSES, WALK_REST, type PoseName } from './arciePoses';

// Arcie is one character. He lives in the hero's spot, and walks from there to
// the empty side of each section as it scrolls into view. On phones he stays in
// the hero and a small copy takes over in the corner.

// Matches the phone breakpoint in landing.css.
const PHONE_MAX_WIDTH = 699;
// A tap holds his eyes this long before they drift back.
const TAP_MS = 1500;

/** Poses whose pupils track the cursor; the rest look somewhere of their own. */
const TRACKING: ReadonlySet<PoseName> = new Set(['watch', 'wave', 'channel', 'point', 'present', 'wink', 'docked']);

const LABELS: Record<PoseName, string> = {
  watch: 'Arcie watching your cursor',
  wave: 'Arcie waving hello',
  tune: 'Arcie adjusting an antenna',
  stretch: 'Arcie stretching and yawning',
  peek: 'Arcie leaning to look around',
  channelBars: 'Arcie turning his own channel knob',
  channel: 'Arcie turning his own channel knob',
  point: 'Arcie pointing at the case',
  present: 'Arcie presenting how Whiparc works',
  wink: 'Arcie talking about the Top 15',
  docked: 'Arcie docked in the corner',
};

const SECTION_POSE: Record<SectionId, PoseName> = { case: 'point', how: 'present', top: 'wink' };

type Gaze = { x: MotionValue<number>; y: MotionValue<number> };

interface Stage {
  heroRef: RefObject<HTMLDivElement | null>;
  walkerRef: RefObject<HTMLDivElement | null>;
  dockRef: RefObject<HTMLDivElement | null>;
  setSpot: (id: SectionId, el: HTMLElement | null) => void;
  walker: { x: MotionValue<number>; y: MotionValue<number>; width: MotionValue<number | string> };
  gaze: Gaze;
  pose: PoseName;
  walkFrame: number | null;
  walkingLeft: boolean;
  surprised: boolean;
  still: boolean;
  /** The place he is standing in, or null while walking. */
  arrived: Place | null;
  /** Where he is, or is walking to. */
  heading: Place;
  phone: boolean;
  heroLine: string;
  dockPlace: Place;
  dockShown: boolean;
  soundOn: boolean;
  toggleSound: () => void;
}

const StageContext = createContext<Stage | null>(null);

function useStage(): Stage {
  const stage = useContext(StageContext);
  if (!stage) throw new Error('Arcie parts must be rendered inside <ArcieStage>.');
  return stage;
}

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

function useStillness(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia(REDUCED_MOTION);
      query.addEventListener('change', onChange);
      return () => query.removeEventListener('change', onChange);
    },
    () => window.matchMedia(REDUCED_MOTION).matches,
    () => false,
  );
}

export function ArcieStage({ children }: { children: ReactNode }) {
  const still = useStillness();

  const rootRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLDivElement>(null);
  const walkerRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const spots = useRef<Partial<Record<SectionId, HTMLElement>>>({});

  const [heading, setHeading] = useState<Place>('hero');
  const [arrived, setArrived] = useState<Place | null>('hero');
  const [walkStep, setWalkStep] = useState(0);
  const [walkingLeft, setWalkingLeft] = useState(false);
  const [phone, setPhone] = useState(false);
  const [dockPlace, setDockPlace] = useState<Place>('hero');
  const [heroGone, setHeroGone] = useState(false);
  const [intro, setIntro] = useState(true);
  const [idle, setIdle] = useState<{ action: IdleAction; bars: boolean } | null>(null);
  const [hovered, setHovered] = useState(false);
  const [soundOn, setSoundOn] = useState(false);

  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const width = useMotionValue<number | string>('100%');
  const lookX = useMotionValue(0);
  const lookY = useMotionValue(0);
  const gazeX = useSpring(lookX, { stiffness: 220, damping: 26 });
  const gazeY = useSpring(lookY, { stiffness: 220, damping: 26 });

  const walking = arrived === null;
  const dockShown = phone && heroGone;

  let pose: PoseName;
  if (dockShown) pose = 'docked';
  else if (phone) pose = 'wave';
  else if (arrived && arrived !== 'hero') pose = SECTION_POSE[arrived];
  else if (walking) pose = 'watch';
  else if (intro && !still) pose = 'wave';
  else if (idle) pose = idle.action === 'channel' && idle.bars ? 'channelBars' : idle.action;
  else pose = 'watch';

  // Refs for the event handlers and timers, which outlive any one render.
  const headingRef = useRef<Place>('hero');
  const walkRef = useRef(0);
  const poseRef = useRef(pose);
  const walkingRef = useRef(walking);
  const arrivedAt = useRef(0);
  const movedAt = useRef(0);
  const cursor = useRef<{ x: number; y: number; until: number } | null>(null);

  const setSpot = useCallback((id: SectionId, el: HTMLElement | null) => {
    if (el) spots.current[id] = el;
    else delete spots.current[id];
  }, []);

  /** Point his eyes at the cursor, or back to where the pose rests them. */
  const look = useCallback(() => {
    const name = poseRef.current;
    const target = dockRef.current?.dataset.shown === 'true' ? dockRef.current : walkerRef.current;
    const at = cursor.current;
    const tracking = !walkingRef.current && TRACKING.has(name) && at && at.until > Date.now();

    if (tracking && target && at) {
      const box = target.getBoundingClientRect();
      const mirrored = !!(POSES[name] as { mirrored?: boolean }).mirrored;
      const faceX = box.left + box.width * (mirrored ? 0.56 : 0.44);
      const faceY = box.top + box.height * 0.46;
      const next = gazeToward(at.x - faceX, at.y - faceY, window.innerWidth, window.innerHeight);
      lookX.set(next.x);
      lookY.set(next.y);
      return;
    }

    const pose = POSES[name] as { rest: { x: number; y: number }; mirrored?: boolean };
    // Rest positions are drawn on the body, so a mirrored body flips them.
    const rest = walkingRef.current ? WALK_REST : { x: pose.mirrored ? -pose.rest.x : pose.rest.x, y: pose.rest.y };
    lookX.set(rest.x);
    lookY.set(rest.y);
  }, [lookX, lookY]);

  useEffect(() => {
    poseRef.current = pose;
    walkingRef.current = walking;
    look();
  }, [pose, walking, look]);

  /** Move to a place, walking there unless `jump` says to appear in it. */
  const goTo = useCallback(
    (place: Place, jump: boolean) => {
      const hero = heroRef.current;
      const spot = place === 'hero' ? hero : spots.current[place];
      if (!hero || !spot) return;

      const home = hero.getBoundingClientRect();
      const to = spot.getBoundingClientRect();
      const next = { x: to.left - home.left, y: to.top - home.top, width: to.width };
      const id = ++walkRef.current;

      const settle = () => {
        if (walkRef.current !== id) return;
        // At home the width follows the layout again.
        if (place === 'hero') width.jump('100%');
        arrivedAt.current = Date.now();
        setArrived(place);
      };

      headingRef.current = place;
      setHeading(place);

      const currentWidth = width.get();
      const from = typeof currentWidth === 'number' ? currentWidth : home.width;
      const distance = Math.hypot(next.x - x.get(), next.y - y.get());

      if (jump || distance < 4) {
        x.jump(next.x);
        y.jump(next.y);
        width.jump(next.width);
        settle();
        return;
      }

      setArrived(null);
      setIdle(null);
      setHovered(false);
      setWalkingLeft(next.x < x.get());
      width.jump(from);
      const options = { duration: WALK_MS / 1000, ease: 'easeInOut' as const };
      animate(y, next.y, options);
      animate(width as MotionValue<number>, next.width, options);
      animate(x, next.x, { ...options, onComplete: settle });
    },
    [width, x, y],
  );

  // Work out where he belongs as the screen scrolls or changes size.
  useEffect(() => {
    const root = rootRef.current;
    const screen = root?.closest<HTMLElement>('.ar-content');
    if (!root || !screen) return;

    let frame = 0;
    const measure = (resized: boolean) => {
      const view = screen.getBoundingClientRect();
      const narrow = root.clientWidth <= PHONE_MAX_WIDTH;
      setPhone(narrow);

      const boxes = (find: (id: SectionId) => Element | null | undefined) =>
        SECTION_ORDER.flatMap((id) => {
          const box = find(id)?.getBoundingClientRect();
          return box ? [{ id, top: box.top - view.top, height: box.height }] : [];
        });

      if (narrow) {
        const hero = heroRef.current?.getBoundingClientRect();
        setHeroGone(!!hero && hero.bottom - view.top < hero.height * 0.25);
        // The corner copy talks about whichever section has reached the middle of
        // the screen. The lanes are hidden here, so the sections are measured.
        const sections = boxes((id) => root.querySelector(`[data-arcie="${id}"]`));
        setDockPlace(placeFor(screen.scrollTop, view.height * 0.6, sections.map((s) => ({ ...s, height: 0 }))));
        if (headingRef.current !== 'hero' || resized) goTo('hero', true);
        return;
      }

      const place = placeFor(screen.scrollTop, view.height, boxes((id) => spots.current[id]));
      if (resized) goTo(place, true);
      else if (place !== headingRef.current) goTo(place, window.matchMedia(REDUCED_MOTION).matches);
    };

    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => measure(false));
    };

    screen.addEventListener('scroll', onScroll, { passive: true });
    const observer = new ResizeObserver(() => measure(true));
    observer.observe(root);
    observer.observe(screen);

    return () => {
      screen.removeEventListener('scroll', onScroll);
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [goTo]);

  // Switching layouts moves the section spots, so sit him down again.
  useEffect(() => {
    if (phone) goTo('hero', true);
  }, [phone, goTo]);

  // Follow the mouse, or the last tap on a touch screen.
  useEffect(() => {
    if (still) return;

    const overBody = (px: number, py: number) => {
      const box = walkerRef.current?.getBoundingClientRect();
      if (!box || walkingRef.current) return false;
      const u = (px - box.left) / box.width;
      const v = (py - box.top) / box.height;
      return u > 0.22 && u < 0.79 && v > 0.26 && v < 0.69;
    };

    const onMove = (e: PointerEvent) => {
      // A finger dragging is a scroll, not somewhere to look.
      if (e.pointerType === 'touch') return;
      cursor.current = { x: e.clientX, y: e.clientY, until: Date.now() + IDLE_AFTER_MS };
      movedAt.current = Date.now();
      setIdle(null);
      setHovered(overBody(e.clientX, e.clientY));
      look();
    };
    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      cursor.current = { x: e.clientX, y: e.clientY, until: Date.now() + TAP_MS };
      movedAt.current = Date.now();
      look();
    };
    const onLeave = () => {
      cursor.current = null;
      setHovered(false);
      look();
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      document.documentElement.removeEventListener('pointerleave', onLeave);
    };
  }, [still, look]);

  // The opening wave.
  useEffect(() => {
    const timer = setTimeout(() => {
      arrivedAt.current = Date.now();
      setIntro(false);
    }, INTRO_MS);
    return () => clearTimeout(timer);
  }, []);

  // Idle actions, once the cursor has rested while he is in the hero. The same
  // tick lets his eyes drift back after a tap or a long pause.
  const idleTurn = useRef<{ turn: number; action: IdleAction | null }>({ turn: -1, action: null });
  useEffect(() => {
    if (still) return;
    const timer = setInterval(() => {
      look();
      const restedFor = Date.now() - Math.max(movedAt.current, arrivedAt.current);
      const atHome = headingRef.current === 'hero' && !walkingRef.current;

      if (!atHome || intro || phone || document.hidden || restedFor < IDLE_AFTER_MS) {
        idleTurn.current.turn = -1;
        setIdle(null);
        return;
      }

      const elapsed = restedFor - IDLE_AFTER_MS;
      const turn = Math.floor(elapsed / IDLE_ACTION_MS);
      if (turn !== idleTurn.current.turn) {
        idleTurn.current = { turn, action: nextIdleAction(idleTurn.current.action) };
      }
      const action = idleTurn.current.action;
      if (!action) return;
      const bars = action === 'channel' && elapsed % IDLE_ACTION_MS < CHANNEL_BARS_MS;
      setIdle((prev) => (prev?.action === action && prev.bars === bars ? prev : { action, bars }));
    }, 200);
    return () => clearInterval(timer);
  }, [still, intro, phone, look]);

  useEffect(() => {
    if (!walking) return;
    const timer = setInterval(() => setWalkStep((s) => s + 1), WALK_FRAME_MS);
    return () => clearInterval(timer);
  }, [walking]);

  const toggleSound = useCallback(() => setSoundOn((on) => !on), []);

  const heroLine = HERO_LINES[!still && !phone && idle ? idle.action : 'watch'];

  const stage = useMemo<Stage>(
    () => ({
      heroRef,
      walkerRef,
      dockRef,
      setSpot,
      walker: { x, y, width },
      gaze: { x: gazeX, y: gazeY },
      pose,
      walkFrame: walking ? walkStep : null,
      walkingLeft,
      surprised: hovered && !walking && !phone && pose !== 'channelBars',
      still,
      arrived,
      heading,
      phone,
      heroLine,
      dockPlace,
      dockShown,
      soundOn,
      toggleSound,
    }),
    [
      setSpot,
      x,
      y,
      width,
      gazeX,
      gazeY,
      pose,
      walking,
      walkStep,
      walkingLeft,
      hovered,
      still,
      arrived,
      heading,
      phone,
      heroLine,
      dockPlace,
      dockShown,
      soundOn,
      toggleSound,
    ],
  );

  return (
    <StageContext.Provider value={stage}>
      <div ref={rootRef} className="al">
        {children}
      </div>
    </StageContext.Provider>
  );
}

/** His home in the hero. The walking body is anchored here. */
export function ArcieHero() {
  // Refs are taken out by name, so reading the rest is not a ref read in render.
  const { heroRef, walkerRef, ...s } = useStage();
  const atSection = s.heading !== 'hero';
  // While the corner copy is out, the hero one keeps waving off screen.
  const pose = s.dockShown ? 'wave' : s.pose;

  return (
    <div ref={heroRef} className="al-hero-spot">
      <motion.div
        ref={walkerRef}
        className={`al-walker ${atSection ? 'al-walker-small' : ''}`}
        style={{ x: s.walker.x, y: s.walker.y, width: s.walker.width }}
      >
        <Arcie
          pose={POSES[pose]}
          gaze={s.gaze}
          label={s.walkFrame === null ? LABELS[pose] : 'Arcie walking'}
          walkFrame={s.walkFrame}
          walkingLeft={s.walkingLeft}
          surprised={s.surprised}
          still={s.still}
        />
      </motion.div>
    </div>
  );
}

/** The empty spot beside a section, where he walks to. */
export function ArcieSpot({ id }: { id: SectionId }) {
  const { setSpot } = useStage();
  const ref = useCallback((el: HTMLDivElement | null) => setSpot(id, el), [id, setSpot]);
  return <div ref={ref} className="al-spot" />;
}

function Bubble({ shown, className, children }: { shown: boolean; className: string; children: ReactNode }) {
  const { still } = useStage();
  return (
    <motion.div
      className={`al-bubble ${className}`}
      initial={false}
      animate={shown ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.9 }}
      transition={still ? { duration: 0 } : { type: 'spring', stiffness: 380, damping: 26 }}
    >
      {children}
    </motion.div>
  );
}

export function HeroBubble() {
  const { arrived, phone, heroLine } = useStage();
  return (
    <Bubble shown={phone || arrived === 'hero'} className="al-hero-bubble">
      <b>ARCIE</b>
      <span key={heroLine}>{heroLine}</span>
      <span className="al-tail al-tail-down" />
    </Bubble>
  );
}

export function SectionBubble({ id }: { id: SectionId }) {
  const { arrived } = useStage();
  return (
    <Bubble shown={arrived === id} className="al-section-bubble">
      <b>{SECTION_LINES[id].label}</b>
      {SECTION_LINES[id].text}
      <span className="al-tail al-tail-down" />
    </Bubble>
  );
}

/** Bubbles always show. The voice itself does not exist yet. */
export function SoundToggle() {
  const { soundOn, toggleSound } = useStage();
  return (
    <button
      type="button"
      className="al-sound ar-mono"
      onClick={toggleSound}
      aria-pressed={soundOn}
      aria-label="Turn Arcie's voice on or off"
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke={soundOn ? '#FF6A3D' : '#FFD4B0'}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M11 5L6 9H3v6h3l5 4z" />
        <path d={soundOn ? 'M15.5 8.5a5 5 0 010 7M19 5a10 10 0 010 14' : 'M22 9l-6 6M16 9l6 6'} />
      </svg>
      <span>{soundOn ? 'SOUND ON' : 'SOUND OFF'}</span>
    </button>
  );
}

/** Phones only: Arcie small in the bottom right corner, once the hero is gone. */
export function ArcieDock() {
  const { dockRef, ...s } = useStage();
  const line = s.dockPlace === 'hero' ? DOCKED_LINE : SECTION_LINES[s.dockPlace].text;

  return (
    <div className="al-dock">
      <motion.div
        className="al-dock-inner"
        initial={false}
        animate={s.dockShown ? { opacity: 1, y: 0 } : { opacity: 0, y: 24 }}
        transition={s.still ? { duration: 0 } : { duration: 0.3 }}
        style={{ visibility: s.dockShown ? 'visible' : 'hidden' }}
      >
        <div className="al-bubble al-dock-bubble">
          <b>ARCIE</b>
          {line}
          <span className="al-tail al-tail-right" />
        </div>
        <div ref={dockRef} className="al-dock-arcie" data-shown={s.dockShown}>
          <Arcie pose={POSES.docked} gaze={s.gaze} label={LABELS.docked} still={s.still || !s.dockShown} />
        </div>
      </motion.div>
    </div>
  );
}
