'use client';

// The story world around case 01: the walk, Arcie's briefing, the hand-off into
// the case screen and back, and the win scene. It only tells the story; the
// case screen and its grading are the ones the 2D Arena uses.

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import { Canvas } from '@react-three/fiber';
import { useReducedMotion } from 'framer-motion';
import { jetBrainsMonoFont, spaceGroteskFont } from '../../../fonts';
import { useAuthStore } from '../../../store/useAuthStore';
import type { BoardPage } from '../ArenaBoard';
import { ArenaConsole } from '../ArenaConsole';
import { useArenaCases } from '../arenaCases';
import { arena, type RunResult } from '../arenaClient';
import { Marker } from './art/parts';
import { Label, type Pins } from './art/pins';
import type { OfficeRecords } from './art/Rooms';
import { RIDE_Y } from './art/Travel';
import { BOARDS, NOTICES, POKES, SEATS, TOKENS } from './things';
import { ARCIE_WAVE, NPCS, PET_LINE, STAMP_LINE, TUBE_NOTES, WAVE_REPLIES, greetings } from './people';
import { loadArcie } from '../arcieLive';
import { ArcieSound } from '../ArcieSound';
import { StoryScene, newActors, type Actors, type Phase } from './StoryScene';
import {
  ARCIE_CABINET,
  ARCIE_HOME,
  CABINET_SPOT,
  ARCIE_SECTOR,
  BRIEF_SPOT,
  CASE_01,
  DESK_WAY,
  DESK_UNIT,
  HOTSPOTS,
  LIFT_WAIT,
  PLAYER_SPAWN,
  RIDES,
  ROOMS,
  SECTOR_UNIT,
  lineSeconds,
  pathBetween,
  personalise,
  pressLine,
  roomOf,
  zoneOf,
  type Clue,
  type Hotspot,
  type Line,
  type Point,
  type RoomId,
  type Speech,
} from './storyLogic';
import './story.css';

/** How long the case screen shows CASE CLOSED before the win scene takes over. */
const PASS_HOLD_MS = 1800;
/** Board 11: walk, drawer and file, then the lesson page at 2.2 s. */
const FILING_MS = 2200;
const FADE_MS = 200;
/** A breath between the win line and the walk back. */
const WIN_BEAT_MS = 400;
const TYPE_MS = 30;
/** Where the choice to turn story scenes off is kept. */
const SCENES_KEY = 'whiparc-arena-story-scenes';
/** Where the brass tokens you have found are remembered. */
const TOKENS_KEY = 'whiparc-arena-story-tokens';

function storedTokens(): ReadonlySet<string> {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(TOKENS_KEY) ?? '[]');
    return new Set(TOKENS.map((t) => t.id).filter((id) => Array.isArray(list) && list.includes(id)));
  } catch {
    return new Set();
  }
}

const WALK_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
const DEV = process.env.NODE_ENV !== 'production';

function hasWebGL2(): boolean {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

/** What a room's board is called in the panel. */
type View = 'records' | 'streak' | 'scorers' | 'profile' | 'map';
const VIEWS: Record<View, { title: string; href: string; link: string }> = {
  records: { title: 'Old learnings', href: '/arena/archive', link: 'Open the Archive' },
  streak: { title: 'Points streak', href: '/arena/profile', link: 'Open your profile' },
  scorers: { title: 'Top scorers', href: '/arena/leaderboard', link: 'Open the leaderboard' },
  profile: { title: 'Personnel file', href: '/arena/profile', link: 'Open your profile' },
  map: { title: 'Story and case map', href: '/arena/archive', link: 'Open the Archive' },
};
/** How long a greeting stays up. */
const REMARK_MS = 3800;
const NO_WEEK = [false, false, false, false, false, false, false];

export function StoryWorld() {
  const token = useAuthStore((s) => s.token);
  // The account's sound setting, so the button here and everywhere agree.
  useEffect(() => void loadArcie(token), [token]);
  const { me, cases } = useArenaCases();
  const reducedMotion = !!useReducedMotion();
  const [supported] = useState(hasWebGL2);
  const [narrow] = useState(() => window.matchMedia('(max-width: 640px)').matches);
  const [touch] = useState(() => window.matchMedia('(pointer: coarse)').matches);
  const actorsRef = useRef<Actors>(newActors());
  const canvasRef = useRef<HTMLDivElement>(null);
  const pinsRef = useRef<Pins>(new Map());
  // What the player is called in every line; a plain word until they have a handle.
  const handle = me?.handle ?? 'clerk';
  const handleRef = useRef(handle);
  useEffect(() => {
    handleRef.current = handle;
  }, [handle]);

  const [phase, setPhase] = useState<Phase>('hub');
  // Walking to the cabinet: the lesson starts once the file is up.
  const [filing, setFiling] = useState(false);
  const [speech, setSpeech] = useState<Speech | null>(null);
  const [found, setFound] = useState<ReadonlySet<Clue['id']>>(new Set());
  const [picked, setPicked] = useState<Hotspot | null>(null);
  const [aim, setAim] = useState<string | null>(null);
  const [room, setRoom] = useState<RoomId>('office');
  const [riding, setRiding] = useState<{ id: string; from: 0 | 1 } | null>(null);
  const [tokens, setTokens] = useState(storedTokens);
  const visited = useRef(new Set<RoomId>(['office']));
  const phaseRef = useRef<Phase>('hub');
  const [view, setView] = useState<View | null>(null);
  const [remark, setRemark] = useState<{ who: string; text: string } | null>(null);
  const [locked, setLocked] = useState(false);
  const [scorers, setScorers] = useState<OfficeRecords['scorers']>(null);
  const [fading, setFading] = useState(false);
  // The case screen, once opened, stays mounted so going back to it keeps its state.
  const [opened, setOpened] = useState(false);
  const [won, setWon] = useState<{ points?: number; streak?: number } | null>(null);
  const [card, setCard] = useState(false);
  // Off: straight from the office to the case screen, and no scenes after it.
  const [scenes, setScenes] = useState(() => localStorage.getItem(SCENES_KEY) !== 'off');
  // The card follows a pass, not a replay from the cabinet.
  const [earned, setEarned] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const solved = !!me?.progress.solved.includes(CASE_01.slug) || won !== null;
  // A replay shows the sector broken again until it is won again.
  const restored = phase === 'win' || ((phase === 'hub' || phase === 'return' || phase === 'learnings') && solved);

  // The top five, fetched once for the scorers' wall.
  useEffect(() => {
    void arena<BoardPage>('/api/arena/leaderboard?scope=season', { token }).then((res) =>
      setScorers(res.ok ? res.data.rows.slice(0, 5) : []),
    );
  }, [token]);

  useEffect(() => {
    if (!remark) return;
    const id = setTimeout(() => setRemark(null), REMARK_MS);
    return () => clearTimeout(id);
  }, [remark]);

  const speakUp = useCallback((who: string, text: string) => {
    setRemark({ who, text: text.replaceAll('{handle}', handleRef.current) });
  }, []);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);
  // Arcie has a word the first time you walk into a space.
  const enter = useCallback(
    (next: RoomId) => {
      setRoom(next);
      const line = ROOMS[next].arrival;
      if (phaseRef.current !== 'hub' || !line || visited.current.has(next)) return;
      visited.current.add(next);
      speakUp('Arcie', line);
    },
    [speakUp],
  );
  const greet = useCallback(
    (i: number) => {
      const lines = greetings(new Date().getHours());
      speakUp(NPCS[i].name, lines[Math.floor(Math.random() * lines.length)]);
    },
    [speakUp],
  );
  const waveBack = useCallback(
    (i: number) => {
      // When the wave was Arcie's, they get the word.
      const a = actorsRef.current;
      if (a.arcieWaveAt !== a.waveAt) speakUp(NPCS[i].name, WAVE_REPLIES[i % WAVE_REPLIES.length]);
    },
    [speakUp],
  );

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);

  const say = useCallback(
    (...lines: Line[]) => setSpeech({ lines: lines.map((l) => personalise(l, handleRef.current)), index: 0, chars: 0 }),
    [],
  );
  const press = useCallback(() => setSpeech((s) => s && pressLine(s)), []);

  const openPage = useCallback(() => {
    setFiling(false);
    say(...CASE_01.learnings);
  }, [say]);

  useEffect(() => {
    if (phase !== 'learnings' || !filing) return;
    const id = setTimeout(openPage, reducedMotion ? 0 : FILING_MS);
    return () => clearTimeout(id);
  }, [phase, filing, reducedMotion, openPage]);

  // A click or Space during the walk goes straight to the lesson page.
  useEffect(() => {
    if (!filing) return;
    const canvas = canvasRef.current;
    const hurry = (e: Event) => {
      if (e instanceof KeyboardEvent && e.code !== 'Space') return;
      const a = actorsRef.current;
      a.arcie = { ...ARCIE_CABINET };
      a.arciePath = [];
      a.eye = { ...CABINET_SPOT };
      openPage();
    };
    window.addEventListener('keydown', hurry);
    canvas?.addEventListener('pointerdown', hurry);
    return () => {
      window.removeEventListener('keydown', hurry);
      canvas?.removeEventListener('pointerdown', hurry);
    };
  }, [filing, openPage]);

  /** Arcie goes to the drawer while you follow. */
  const fileCase = useCallback(() => {
    const a = actorsRef.current;
    a.offset = { yaw: 0, pitch: 0 };
    a.arciePath = [ARCIE_CABINET];
    a.eyePath = [];
    a.keys.clear();
    setSpeech(null);
    setFiling(true);
    setPhase('learnings');
  }, []);

  // Words appear a couple at a time, stay up for a while, then make way.
  useEffect(() => {
    if (!speech) return;
    const { text } = speech.lines[speech.index];
    const typing = speech.chars < text.length;
    const id = setTimeout(
      () => setSpeech(typing ? { ...speech, chars: reducedMotion ? text.length : speech.chars + 2 } : pressLine(speech)),
      typing ? (reducedMotion ? 0 : TYPE_MS) : lineSeconds(text) * 1000,
    );
    return () => clearTimeout(id);
  }, [speech, reducedMotion]);

  // Walk lines are said as Arcie reaches each part of the building.
  useEffect(() => {
    if (phase !== 'walk') return;
    let said = -1;
    const check = () => {
      // Once Arcie has arrived the briefing has the floor.
      if (actorsRef.current.arciePath.length === 0) return;
      const zone = zoneOf(actorsRef.current.arcie);
      const next = CASE_01.walk.findLast((l) => l.zone <= zone);
      if (next && next.zone > said) {
        said = next.zone;
        say(next);
      }
    };
    check();
    const id = setInterval(check, 200);
    return () => clearInterval(id);
  }, [phase, say]);

  const resetLook = () => {
    actorsRef.current.offset = { yaw: 0, pitch: 0 };
  };

  /** Puts you somewhere at once. */
  function place(at: Point) {
    const a = actorsRef.current;
    a.eye = { ...at };
    a.eyePath = [];
    a.crumbs = [];
    a.keys.clear();
    a.seat = null;
    a.snap = true;
  }

  const freeMouse = () => {
    if (document.pointerLockElement) document.exitPointerLock();
  };

  /** Scenes off: the case screen, with nothing in between. */
  function straightToCase() {
    freeMouse();
    setSpeech(null);
    setPicked(null);
    setView(null);
    setCard(false);
    setOpened(true);
    setPhase('case');
  }

  function startCase() {
    if (!scenes) return straightToCase();
    const a = actorsRef.current;
    // Out in the building, you both start again from your desk.
    if (roomOf(a.eye) !== 'office' || Math.hypot(a.eye.x - PLAYER_SPAWN.x, a.eye.z - PLAYER_SPAWN.z) > 4.5) place(PLAYER_SPAWN);
    a.arcie = { ...ARCIE_HOME };
    a.arciePath = [...DESK_WAY, ...pathBetween(DESK_WAY[1], ARCIE_SECTOR)];
    a.eyePath = [];
    a.seat = null;
    a.keys.clear();
    resetLook();
    setFound(new Set());
    setPicked(null);
    setView(null);
    setRemark(null);
    setCard(false);
    setOpened(false);
    setSpeech(null);
    setPhase('walk');
  }

  const arrive = useCallback(() => {
    // Back at the desk after a win: now he goes over what you just did.
    if (phase === 'return') {
      fileCase();
    }
    if (phase !== 'walk') return;
    actorsRef.current.offset = { yaw: 0, pitch: 0 };
    say(...CASE_01.briefing);
    setPhase('briefing');
  }, [phase, say, fileCase]);

  function skipWalk() {
    const a = actorsRef.current;
    a.arcie = { ...ARCIE_SECTOR };
    a.arciePath = [];
    place(BRIEF_SPOT);
  }

  function openCase() {
    if (!scenes) return straightToCase();
    const a = actorsRef.current;
    // Your own unit from the desk corner, the sector's from anywhere deeper.
    a.unit = phase === 'hub' && roomOf(a.eye) === 'office' ? DESK_UNIT : SECTOR_UNIT;
    const [x, , z] = a.unit;
    if (Math.hypot(a.arcie.x - x, a.arcie.z - z) > 4) a.arcie = { x: x + 1, z: z + 0.8 };
    a.arciePath = [];
    a.eyePath = [];
    freeMouse();
    setSpeech(null);
    setPicked(null);
    setView(null);
    setPhase('dive');
  }

  const intoCase = useCallback(() => {
    setFading(true);
    timers.current.push(
      setTimeout(() => {
        setOpened(true);
        setPhase('case');
        setFading(false);
      }, FADE_MS),
    );
  }, []);

  function backToOffice() {
    const a = actorsRef.current;
    a.arcie = { ...(scenes ? ARCIE_SECTOR : ARCIE_HOME) };
    a.arciePath = [];
    place(scenes ? BRIEF_SPOT : PLAYER_SPAWN);
    resetLook();
    setCard(false);
    setPhase(scenes ? 'briefing' : 'hub');
  }

  const win = useCallback(
    (result: Pick<RunResult, 'points_gained' | 'streak'>) => {
      const a = actorsRef.current;
      a.arcie = { ...ARCIE_SECTOR };
      a.arciePath = [];
      a.unit = SECTOR_UNIT;
      a.offset = { yaw: 0, pitch: 0 };
      setWon({ points: result.points_gained, streak: result.streak });
      setOpened(false);
      setEarned(true);
      setCard(true);
      setPhase('win');
      say(CASE_01.win);
    },
    [say],
  );

  const passed = useCallback(
    (result: Pick<RunResult, 'points_gained' | 'streak'>) => {
      // With scenes off there is only the card, over the case screen.
      const after = scenes
        ? () => win(result)
        : () => {
            setWon({ points: result.points_gained, streak: result.streak });
            setEarned(true);
            setCard(true);
          };
      timers.current.push(setTimeout(after, PASS_HOLD_MS));
    },
    [scenes, win],
  );

  // Once the win line is done, he leads you back to your desk.
  useEffect(() => {
    if (phase !== 'win' || speech) return;
    const id = setTimeout(() => {
      const a = actorsRef.current;
      a.arciePath = [...pathBetween(a.arcie, DESK_WAY[1]), DESK_WAY[0], ARCIE_HOME];
      a.offset = { yaw: 0, pitch: 0 };
      a.eyePath = [];
      setPicked(null);
      setPhase('return');
    }, WIN_BEAT_MS);
    return () => clearTimeout(id);
  }, [phase, speech]);

  /** The cabinet's replay: Arcie goes over the case again at your desk. */
  function replayLearnings() {
    const a = actorsRef.current;
    a.arcie = { ...ARCIE_HOME };
    a.arciePath = [];
    a.eyePath = [];
    resetLook();
    setPicked(null);
    setEarned(false);
    setCard(true);
    fileCase();
  }

  function closeCard() {
    setCard(false);
    if (phase === 'learnings') {
      // Back to their place on your desk.
      actorsRef.current.arciePath = [ARCIE_HOME];
      setPhase('hub');
    }
  }

  /** Skip or Esc: the rest of the scene, straight to whatever comes next. */
  function skip() {
    const a = actorsRef.current;
    if (filing) {
      a.arcie = { ...ARCIE_CABINET };
      a.arciePath = [];
      a.eye = { ...CABINET_SPOT };
      return openPage();
    }
    if (phase === 'walk') skipWalk();
    if (phase === 'return') {
      a.arcie = { ...ARCIE_HOME };
      a.arciePath = [];
      place(PLAYER_SPAWN);
    }
    if (phase === 'dive' || phase === 'win' || phase === 'ride') a.skipShot = true;
    setSpeech(null);
  }

  function toggleScenes() {
    const on = !scenes;
    localStorage.setItem(SCENES_KEY, on ? 'on' : 'off');
    setScenes(on);
    skip();
    if (on || phase === 'hub') return;
    setFiling(false);
    setSpeech(null);
    // A card you have earned stays up; a replay's goes with its scene.
    if (!earned) setCard(false);
    goHome();
  }

  function goHome() {
    const a = actorsRef.current;
    a.arcie = { ...ARCIE_HOME };
    a.arciePath = [];
    place(PLAYER_SPAWN);
    a.yaw = 0;
    a.pitch = -0.14;
    setPhase('hub');
  }

  const skippable = phase === 'walk' || phase === 'dive' || phase === 'return' || phase === 'ride' || filing || speech !== null;

  /** A tap on the floor, for fingers: walk there. */
  function glide(to: Point) {
    // While he is talking, a tap on the floor is for the words.
    if (speech) return press();
    if (phase !== 'hub') return;
    actorsRef.current.eyePath = pathBetween(actorsRef.current.eye, to);
  }

  function choose(spot: Hotspot) {
    if (spot.id === 'unit') {
      if (phase === 'hub' || phase === 'briefing') openCase();
      return;
    }
    if (phase !== 'hub') return;
    setView(null);
    if (spot.id === 'files') {
      startCase();
      return;
    }
    setPicked(spot);
    // With a tap or a label click you are turned towards it.
    const a = actorsRef.current;
    const [x, y, z] = spot.at;
    a.yaw = Math.atan2(a.eye.x - x, a.eye.z - z);
    a.pitch = Math.atan2(y - 1.65, Math.hypot(x - a.eye.x, z - a.eye.z));
  }

  const findClue = useCallback((id: Clue['id']) => setFound((s) => new Set(s).add(id)), []);

  function startRide(id: string, from: 0 | 1) {
    const ride = RIDES.find((r) => r.id === id)!;
    const a = actorsRef.current;
    a.seat = null;
    a.keys.clear();
    a.eyePath = [];
    a.arciePath = [];
    a.ride = { id, from, t: 0 };
    a.lift = RIDE_Y;
    a.eye = { x: 0, z: 0 };
    a.arcie = { x: 0.6, z: -1.1 };
    a.yaw = 0;
    a.pitch = -0.05;
    closePanels();
    setAim(null);
    setSpeech(null);
    setRiding({ id, from });
    setPhase('ride');
    speakUp('Arcie', ride.line);
  }

  const rideDone = useCallback(() => {
    const a = actorsRef.current;
    if (!a.ride) return;
    const ride = RIDES.find((r) => r.id === a.ride!.id)!;
    const end = 1 - a.ride.from;
    const { at, room: to } = ride.ends[end];
    const { x0, x1, z0, z1 } = ROOMS[to].rect;
    const centre = { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
    const far = Math.hypot(centre.x - at.x, centre.z - at.z) || 1;
    a.ride = null;
    a.lift = null;
    a.eye = { ...at };
    a.arcie = { x: at.x + ((centre.x - at.x) / far) * 1.6, z: at.z + ((centre.z - at.z) / far) * 1.6 };
    // Step off facing into the room, with the doors you came through still open.
    a.yaw = Math.atan2(at.x - centre.x, at.z - centre.z);
    a.pitch = -0.08;
    a.snap = true;
    a.called = { [`${ride.id}:${end}`]: performance.now() - 1e4 };
    phaseRef.current = 'hub';
    setRiding(null);
    setPhase('hub');
  }, []);

  /** A lever, a car's door or the turnstile. */
  function travel(id: string) {
    const a = actorsRef.current;
    if (id === 'pass') {
      a.passAt = performance.now();
      return speakUp('Turnstile', 'Ker-chunk. Pass stamped. The capsule train will have you now.');
    }
    const [verb, rideId, end] = id.split(':');
    const ride = RIDES.find((r) => r.id === rideId)!;
    const from = Number(end) as 0 | 1;
    if (ride.kind === 'lift') {
      const key = `${rideId}:${from}`;
      const called = a.called[key];
      if (called === undefined) {
        a.called[key] = performance.now();
        return speakUp('Lift', 'Clunk. The car is on its way.');
      }
      if (verb === 'lever' || performance.now() - called < LIFT_WAIT * 1000) return;
    }
    if (ride.kind === 'train' && a.passAt < 0) return speakUp('Turnstile', 'No stamp, no ride. The turnstile is in the Transit Hall.');
    startRide(rideId, from);
  }

  function pickUp(id: string) {
    const next = new Set(tokens).add(id);
    localStorage.setItem(TOKENS_KEY, JSON.stringify([...next]));
    setTokens(next);
    speakUp('Brass token', next.size === TOKENS.length ? 'All twelve, {handle}. You have walked every corner of this building.' : `${next.size} of ${TOKENS.length} found.`);
  }

  function sit(id: string) {
    const seat = SEATS.find((s) => s.id === id)!;
    const a = actorsRef.current;
    a.seat = seat;
    a.eye = { ...seat.at };
    a.eyePath = [];
    a.yaw = seat.yaw;
    a.pitch = -0.12;
    speakUp('A seat', 'Comfortable. Walk, and you are up again.');
  }

  /** E, a click with the mouse captured, or the button for fingers. */
  function interact(id: string | null) {
    const a = actorsRef.current;
    if (id === null) return press();
    if (id.startsWith('clue:')) return findClue(id.slice(5) as Clue['id']);
    if (id.startsWith('npc:')) return greet(Number(id.slice(4)));
    if (id === 'stamp') {
      a.stampAt = performance.now();
      return speakUp('The stamp', STAMP_LINE);
    }
    if (id === 'cat') {
      a.petAt = performance.now();
      return speakUp('The cat', PET_LINE);
    }
    if (id === 'note') {
      return speakUp('From the tube', TUBE_NOTES[Math.floor(Math.random() * TUBE_NOTES.length)]);
    }
    if (id === 'arcie') return startCase();
    if (id === 'pass' || id.startsWith('ride:') || id.startsWith('lever:')) return travel(id);
    if (id.startsWith('token:')) return pickUp(id);
    if (id.startsWith('sit:')) return sit(id);
    const thing = NOTICES.find((n) => n.id === id) ?? POKES.find((p) => p.id === id);
    if (thing) return speakUp(thing.who, thing.text);
    if (id in VIEWS || id === 'map-wall') {
      const next = (id === 'map-wall' ? 'map' : id) as View;
      setPicked(null);
      return setView((v) => (v === next ? null : next));
    }
    const spot = HOTSPOTS.find((h) => h.id === id);
    if (spot) choose(spot);
  }

  function wave() {
    const a = actorsRef.current;
    a.waveAt = performance.now();
    if (phase === 'hub' && Math.hypot(a.arcie.x - a.eye.x, a.arcie.z - a.eye.z) < 4) {
      a.arcieWaveAt = a.waveAt;
      speakUp('Arcie', ARCIE_WAVE);
    }
  }

  function approach() {
    if (!solved) startCase();
  }

  function closePanels() {
    setView(null);
    setPicked(null);
    setRemark(null);
  }

  // Keys. WASD and arrows walk when you are free to; E uses what the dot is on;
  // G waves; Space finishes a line; Enter opens the case; X or Esc skips.
  useEffect(() => {
    if (phase === 'case') return;
    const a = actorsRef.current;
    function down(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof Element && e.target.closest('input, textarea, select')) return;
      const onControl = e.target instanceof Element && e.target.closest('button, a');
      if (e.code === 'KeyX' || e.key === 'Escape') {
        closePanels();
        if (skippable) skip();
      } else if (e.code === 'KeyE') {
        if (!e.repeat) interact(aim);
      } else if (e.code === 'KeyG') {
        if (!e.repeat) wave();
      } else if (e.key === ' ' && speech && !onControl) {
        e.preventDefault();
        press();
      } else if (e.key === 'Enter' && !onControl && !e.repeat) {
        if (phase === 'hub') startCase();
        else if (phase === 'briefing') openCase();
      } else if (WALK_KEYS.has(e.code) && phase === 'hub') {
        e.preventDefault();
        a.keys.add(e.code);
      }
    }
    const up = (e: KeyboardEvent) => void a.keys.delete(e.code);
    const release = () => a.keys.clear();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', release);
    };
  });
  // A key held when the scene takes over must not stick.
  useEffect(() => {
    actorsRef.current.keys.clear();
  }, [phase]);

  // With the mouse captured, moving it turns your head.
  useEffect(() => {
    const change = () => setLocked(!!document.pointerLockElement);
    function look(e: MouseEvent) {
      if (!document.pointerLockElement) return;
      actorsRef.current.drag.x -= e.movementX;
      actorsRef.current.drag.y -= e.movementY;
    }
    document.addEventListener('pointerlockchange', change);
    document.addEventListener('mousemove', look);
    return () => {
      document.removeEventListener('pointerlockchange', change);
      document.removeEventListener('mousemove', look);
      if (document.pointerLockElement) document.exitPointerLock();
    };
  }, []);

  // The card needs a cursor to be closed with.
  const cardDue = card && !speech;
  useEffect(() => {
    if (cardDue && document.pointerLockElement) document.exitPointerLock();
  }, [cardDue]);

  const dragFrom = useRef<{ x: number; y: number } | null>(null);
  function pointerDown(e: PointerEvent) {
    dragFrom.current = { x: e.clientX, y: e.clientY };
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    // The first click captures the mouse; after that a click uses the dot.
    if (document.pointerLockElement) interact(aim);
    else if (canvasRef.current?.requestPointerLock) {
      // A browser may refuse just after Esc; dragging still looks about.
      void Promise.resolve(canvasRef.current.requestPointerLock()).catch(() => {});
    }
  }
  function drag(e: PointerEvent) {
    if (document.pointerLockElement || !dragFrom.current || e.buttons === 0) return;
    actorsRef.current.drag.x += e.clientX - dragFrom.current.x;
    actorsRef.current.drag.y += e.clientY - dragFrom.current.y;
    dragFrom.current = { x: e.clientX, y: e.clientY };
  }

  if (!supported) {
    return (
      <main className="st-root st-flat">
        <p>This device cannot show the 3D office. Every case is also in the 2D Arena.</p>
        <Link href="/arena/archive" className="st-primary">
          Open the Archive
        </Link>
      </main>
    );
  }

  const line = speech ? speech.lines[speech.index] : null;
  const typed = line ? line.text.slice(0, speech!.chars) : '';
  const speaking = !!line && typed.length < line.text.length;
  const label =
    phase === 'briefing' ? 'Arcie · briefing' : phase === 'learnings' ? 'Arcie · learnings of the case' : 'Arcie';
  const inWorld = phase !== 'case';
  const led = phase === 'walk' || phase === 'return';
  const clues = [...found].map((id) => CASE_01.clues.find((c) => c.id === id)!);

  const records: OfficeRecords = {
    handle,
    points: me?.points.total ?? 0,
    rank: me?.rank ?? null,
    solved: me?.solved ?? 0,
    badges: me?.badges.length ?? 0,
    plan: me?.plan ?? 'free',
    streak: { current: me?.streak.current ?? 0, best: me?.streak.best ?? 0, week: me?.streak.week ?? NO_WEEK },
    activity: me?.activity ?? [],
    cases: cases.map((c) => ({ num: c.num, title: c.title, status: c.status ?? 'locked' })),
    scorers,
  };

  /** What E would do to the thing under the dot. */
  function promptFor(id: string): string | null {
    if (id.startsWith('npc:')) return `Say hello to ${NPCS[Number(id.slice(4))].name}`;
    if (id.startsWith('clue:')) return `Look at ${CASE_01.clues.find((c) => c.id === id.slice(5))!.name}`;
    if (id === 'arcie') return solved ? 'Replay the case with Arcie' : 'Start the case with Arcie';
    if (id === 'stamp') return 'Use the stamp';
    if (id === 'note') return 'Read the note from the tube';
    if (id === 'unit') return 'Open the case on the handler unit';
    const board = BOARDS.find((b) => b.id === id);
    if (board) return board.prompt;
    const thing = NOTICES.find((n) => n.id === id) ?? POKES.find((p) => p.id === id);
    if (thing) return thing.prompt;
    if (id === 'pass') return 'Stamp your pass';
    if (id === 'cat') return 'Pet the cat';
    if (id.startsWith('token:')) return 'Pick up the brass token';
    if (id.startsWith('sit:')) return 'Sit down';
    if (id.startsWith('ride:') || id.startsWith('lever:')) {
      const [verb, rideId, end] = id.split(':');
      const ride = RIDES.find((r) => r.id === rideId)!;
      const to = ROOMS[ride.ends[1 - Number(end)].room].name;
      if (verb === 'lever') return `Pull the lever for the ${ride.name}`;
      return `Take the ${ride.name} to the ${to}`;
    }
    const spot = HOTSPOTS.find((h) => h.id === id);
    return spot ? (spot.id === 'files' ? 'Take the case file' : `Look at ${spot.label}`) : null;
  }
  const prompt = inWorld && aim ? promptFor(aim) : null;

  const hint = phase === 'ride'
    ? 'Drag to look around'
    : led
    ? touch
      ? 'Drag to look around'
      : 'Click to look around with the mouse'
    : phase === 'hub' || phase === 'briefing'
      ? touch
        ? phase === 'hub'
          ? 'Tap the floor to walk, drag to look'
          : 'Drag to look, tap what glows'
        : locked
          ? phase === 'hub'
            ? 'WASD walk · Shift run · E use · G wave · Esc frees the cursor'
            : 'E look · Enter open case · Esc frees the cursor'
          : phase === 'hub'
            ? 'Click to look around · WASD walk · E use · G wave'
            : 'Click to look around · E to inspect'
      : null;

  // Arcie's words ride above their head; along the bottom on a narrow screen.
  const overhead = !narrow && inWorld && (led || phase === 'briefing' || phase === 'learnings' || room === 'office');
  const bubble = line && (
    <div
      className="st-bubble"
      aria-hidden="true"
      onClick={(e) => {
        e.stopPropagation();
        press();
      }}
    >
      <b>{label}</b>
      {typed}
      <small>Click or Space</small>
    </div>
  );

  /** The words on a room's wall, for reading and for screen readers. */
  function viewBody(v: View) {
    if (v === 'records') {
      const done = records.cases.filter((c) => c.status === 'solved');
      if (done.length === 0) return <p>Nothing filed yet. Solve a case and it lands here.</p>;
      return (
        <ul>
          {done.map((c) => (
            <li key={c.num}>
              Case {c.num}: {c.title}
            </li>
          ))}
          {solved && <li>{CASE_01.lesson}</li>}
        </ul>
      );
    }
    if (v === 'streak') {
      const days = records.streak.week.filter(Boolean).length;
      return (
        <p>
          {records.streak.current} day streak. Best {records.streak.best}. {days} of 7 days this week.
        </p>
      );
    }
    if (v === 'scorers') {
      if (!scorers) return <p>Fetching the board.</p>;
      if (scorers.length === 0) return <p>Nobody is on the board yet. It could be you.</p>;
      return (
        <ol>
          {scorers.map((r) => (
            <li key={r.handle}>
              {r.handle}: {r.points} points
            </li>
          ))}
        </ol>
      );
    }
    if (v === 'profile') {
      return (
        <p>
          {records.handle}. {records.points} points, {records.rank ? `rank ${records.rank}` : 'not ranked yet'}, {records.solved}{' '}
          solved, {records.plan} plan.
        </p>
      );
    }
    const open = records.cases.filter((c) => c.status !== 'locked');
    return (
      <>
        <p>
          {records.cases.filter((c) => c.status === 'solved').length} closed, {records.cases.length - open.length} still sealed.
        </p>
        <ul>
          {open.map((c) => (
            <li key={c.num}>
              Case {c.num}: {c.title} ({c.status === 'solved' ? 'closed' : 'open'})
            </li>
          ))}
        </ul>
      </>
    );
  }

  // Held back until he has finished talking; over the case screen with scenes off.
  const learningsCard = card && !speech && !filing && (phase === 'hub' || phase === 'learnings' || phase === 'case') && (
    <div className="st-card" role="dialog" aria-label="Learnings of the case">
      <span>Learnings of the case · 0{CASE_01.num}</span>
      <p>{CASE_01.lesson}</p>
      <ul>
        {CASE_01.concepts.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      {earned && won?.points !== undefined && <span>+{won.points} points</span>}
      {earned && !!won?.streak && <span>{won.streak} day streak</span>}
      <div className="st-row">
        <button type="button" className="st-primary" onClick={closeCard}>
          {earned ? 'Keep card' : 'Close'}
        </button>
      </div>
    </div>
  );

  return (
    <main className={`st-root ${spaceGroteskFont.variable} ${jetBrainsMonoFont.variable}`}>
      <div
        ref={canvasRef}
        className="st-canvas"
        onPointerDown={pointerDown}
        onPointerMove={drag}
        onPointerUp={() => (dragFrom.current = null)}
      >
        {/* The case screen gets the whole device: the world stops drawing behind it. */}
        <Canvas
          frameloop={inWorld ? 'always' : 'never'}
          dpr={[1, 1.75]}
          // No tone mapping, so the colours are the palette sheet's.
          flat
          camera={{ position: [PLAYER_SPAWN.x, 1.65, PLAYER_SPAWN.z], fov: 62, near: 0.08 }}
          onPointerMissed={() => touch && press()}
          shadows="percentage"
        >
          <StoryScene
            actorsRef={actorsRef}
            phase={phase}
            filing={filing}
            face={line?.face ?? (phase === 'win' ? 'happy' : 'smile')}
            talking={line !== null}
            speaking={speaking}
            winning={phase === 'win' && speech !== null}
            celebrating={phase === 'win' && speech !== null}
            restored={restored}
            found={found}
            solved={solved}
            data={records}
            pinsRef={pinsRef}
            handle={handle}
            reducedMotion={reducedMotion}
            touch={touch}
            onArrive={arrive}
            onDiveDone={intoCase}
            onHotspot={choose}
            onClue={findClue}
            onFloor={glide}
            onAim={setAim}
            onApproach={approach}
            onRoom={enter}
            riding={riding}
            onRideDone={rideDone}
            tokens={tokens}
            onGreet={greet}
            onWaveBack={waveBack}
          />
        </Canvas>
        {/* Inside this element, so a drag that starts on a label still looks around. */}
        {inWorld && (
          <div className="st-pins">
            {HOTSPOTS.map((h) => (
              <Label key={h.id} id={h.id} pinsRef={pinsRef}>
                <Marker shown={phase === 'hub' && room === 'office'} num={h.num} label={h.label} text={h.tag} onPick={() => choose(h)} />
              </Label>
            ))}
            {CASE_01.clues.map((c, i) => (
              <Label key={c.id} id={`clue:${c.id}`} pinsRef={pinsRef}>
                <Marker shown={phase === 'briefing'} num={i + 1} label={c.name} text={c.name} done={found.has(c.id)} onPick={() => findClue(c.id)} />
              </Label>
            ))}
            <Label id="bubble" pinsRef={pinsRef}>
              <div className="st-above">{overhead ? bubble : null}</div>
            </Label>
          </div>
        )}
      </div>

      {inWorld && phase !== 'dive' && phase !== 'win' && <i className="st-dot" data-on={!!prompt} aria-hidden="true" />}

      {inWorld && (
        <>
          <header className="st-top">
            <h1>{ROOMS[room].name}</h1>
            <div className="st-row">
              <span className="st-button">
                Tokens {tokens.size}/{TOKENS.length}
              </span>
              <button type="button" className="st-button" aria-pressed={scenes} onClick={toggleScenes}>
                Story scenes: {scenes ? 'on' : 'off'}
              </button>
              <ArcieSound className="st-button st-sound" name="Turn sound on or off" />
              <Link href="/arena/archive" className="st-button">
                2D Arena
              </Link>
            </div>
          </header>

          <div className="st-bottom">
            {prompt && (
              <button type="button" className="st-prompt" onClick={() => interact(aim)}>
                {!touch && <kbd>E</kbd>}
                {prompt}
              </button>
            )}
            {remark && (
              <div className="st-panel st-remark" role="status">
                <b>{remark.who}</b>
                <p>{remark.text}</p>
              </div>
            )}
            {view && phase === 'hub' && (
              <div className="st-panel st-view">
                <b>{VIEWS[view].title}</b>
                {viewBody(view)}
                <div className="st-row">
                  <Link href={VIEWS[view].href} className="st-button">
                    {VIEWS[view].link}
                  </Link>
                  <button type="button" className="st-button" onClick={closePanels}>
                    Close{touch ? '' : ' (X)'}
                  </button>
                </div>
              </div>
            )}
            {phase === 'hub' && picked && picked.id !== 'files' && (
              <div className="st-panel st-note">
                <b>{picked.label}</b>
                {picked.note && <p>{picked.note}</p>}
                {picked.id === 'shelf' && (solved ? <p>{CASE_01.lesson}</p> : <p>Nothing on the shelf yet.</p>)}
                {picked.id === 'learnings' &&
                  (solved ? (
                    <button type="button" className="st-button" onClick={replayLearnings}>
                      Replay case 0{CASE_01.num}: {CASE_01.title}
                    </button>
                  ) : (
                    <p>Solve a case and its learnings are filed here.</p>
                  ))}
                {picked.href && (
                  <Link href={picked.href} className="st-button">
                    Open {picked.label}
                  </Link>
                )}
              </div>
            )}

            {phase === 'briefing' && (
              <div className="st-file" aria-live="polite">
                <div>
                  <b>Case file 0{CASE_01.num}</b>
                  <span>{CASE_01.title}</span>
                  <em>Open</em>
                </div>
                <div>
                  <b>Clues found</b>
                  <ol>
                    {CASE_01.clues.map((c, i) => (
                      <li key={c.id}>{clues[i] ? `${clues[i].name}. ${clues[i].text}` : '...'}</li>
                    ))}
                  </ol>
                </div>
              </div>
            )}

            {learningsCard}

            {/* The whole line is read out once; the typing is only for the eyes. */}
            <p className="st-sr" aria-live="polite">
              {line?.text}
            </p>
            {!overhead && bubble}

            {hint && <p className="st-hint">{hint}</p>}

            <div className="st-row st-actions">
              {phase === 'hub' && (
                <button type="button" className="st-button" onClick={wave}>
                  Wave{touch ? '' : ' (G)'}
                </button>
              )}
              {phase === 'hub' && (
                <button type="button" className="st-primary" onClick={startCase}>
                  {solved ? 'Replay case 01' : 'Start case 01'}
                </button>
              )}
              {skippable && (
                <button type="button" className="st-button" onClick={skip}>
                  {led ? 'Skip walk' : phase === 'ride' ? 'Skip ride' : 'Skip'}{touch ? '' : ' (X)'}
                </button>
              )}
              {phase === 'briefing' && (
                <button type="button" className="st-primary" onClick={openCase}>
                  Open case
                </button>
              )}
            </div>
          </div>
        </>
      )}

      <div className="st-fade" data-on={fading} aria-hidden="true" />

      {opened && (
        <div className="st-case" hidden={phase !== 'case'}>
          <ArenaConsole slug={CASE_01.slug} onPassed={passed} />
          <div className="st-case-bar">
            <button type="button" className="st-button" onClick={backToOffice}>
              Back to the office
            </button>
            {DEV && (
              <button type="button" className="st-button" onClick={() => passed({})}>
                Preview win (dev only)
              </button>
            )}
          </div>
          {learningsCard && <div className="st-over">{learningsCard}</div>}
        </div>
      )}
    </main>
  );
}
