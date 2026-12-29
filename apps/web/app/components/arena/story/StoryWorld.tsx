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
import { ArenaConsole } from '../ArenaConsole';
import { useArenaMe } from '../arenaApi';
import type { RunResult } from '../arenaClient';
import { StoryScene, newActors, type Actors, type Phase } from './StoryScene';
import {
  ARCIE_HOME,
  ARCIE_SECTOR,
  CASE_01,
  DESK_UNIT,
  HOTSPOTS,
  SECTOR_UNIT,
  lineSeconds,
  pathBetween,
  pressLine,
  zoneOf,
  type Clue,
  type Hotspot,
  type Line,
  type Point,
  type Speech,
} from './storyLogic';
import './story.css';

/** How long the case screen shows CASE CLOSED before the win scene takes over. */
const PASS_HOLD_MS = 1800;
const FADE_MS = 200;
/** A breath between the win line and the walk back. */
const WIN_BEAT_MS = 400;
const TYPE_MS = 30;
/** Where the choice to turn story scenes off is kept. */
const SCENES_KEY = 'whiparc-arena-story-scenes';
const DEV = process.env.NODE_ENV !== 'production';

function hasWebGL2(): boolean {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

export function StoryWorld() {
  const token = useAuthStore((s) => s.token);
  const { me, load } = useArenaMe();
  const reducedMotion = !!useReducedMotion();
  const [supported] = useState(hasWebGL2);
  const actorsRef = useRef<Actors>(newActors());

  const [phase, setPhase] = useState<Phase>('hub');
  const [following, setFollowing] = useState(true);
  const [speech, setSpeech] = useState<Speech | null>(null);
  const [found, setFound] = useState<ReadonlySet<Clue['id']>>(new Set());
  const [picked, setPicked] = useState<Hotspot | null>(null);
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

  useEffect(() => {
    if (token) void load(token);
  }, [token, load]);

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);

  const say = useCallback((...lines: Line[]) => setSpeech({ lines, index: 0, chars: 0 }), []);
  const press = useCallback(() => setSpeech((s) => s && pressLine(s)), []);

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

  /** Scenes off: the case screen, with nothing in between. */
  function straightToCase() {
    setSpeech(null);
    setPicked(null);
    setCard(false);
    setOpened(true);
    setPhase('case');
  }

  function startCase() {
    if (!scenes) return straightToCase();
    const a = actorsRef.current;
    a.arciePath = pathBetween(a.arcie, ARCIE_SECTOR);
    a.eyePath = [];
    resetLook();
    setFound(new Set());
    setPicked(null);
    setCard(false);
    setOpened(false);
    setSpeech(null);
    setPhase('walk');
  }

  const arrive = useCallback(() => {
    // Back at the desk after a win: now he goes over what you just did.
    if (phase === 'return') {
      actorsRef.current.offset = { yaw: 0, pitch: 0 };
      say(...CASE_01.learnings);
      setPhase('learnings');
    }
    if (phase !== 'walk') return;
    actorsRef.current.offset = { yaw: 0, pitch: 0 };
    say(...CASE_01.briefing);
    setPhase('briefing');
  }, [phase, say]);

  function skipWalk() {
    const a = actorsRef.current;
    a.arcie = { ...ARCIE_SECTOR };
    a.arciePath = [];
    a.snap = true;
  }

  function openCase() {
    if (!scenes) return straightToCase();
    const a = actorsRef.current;
    // Your own unit from the desk corner, the sector's from anywhere deeper.
    a.unit = phase === 'hub' && zoneOf(a.eye) === 0 ? DESK_UNIT : SECTOR_UNIT;
    const [x, , z] = a.unit;
    if (Math.hypot(a.arcie.x - x, a.arcie.z - z) > 4) a.arcie = { x: x + 1, z: z + 0.8 };
    a.arciePath = [];
    a.eyePath = [];
    setSpeech(null);
    setPicked(null);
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
    a.snap = true;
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
      a.arciePath = pathBetween(a.arcie, ARCIE_HOME);
      a.offset = { yaw: 0, pitch: 0 };
      a.eyePath = [];
      setFollowing(true);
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
    a.snap = true;
    resetLook();
    setFollowing(true);
    setPicked(null);
    setEarned(false);
    setCard(true);
    setPhase('learnings');
    say(...CASE_01.learnings);
  }

  function closeCard() {
    setCard(false);
    if (phase === 'learnings') setPhase('hub');
  }

  /** Skip or Esc: the rest of the scene, straight to whatever comes next. */
  function skip() {
    const a = actorsRef.current;
    if (phase === 'walk') skipWalk();
    if (phase === 'return') {
      a.arcie = { ...ARCIE_HOME };
      a.arciePath = [];
      a.snap = true;
    }
    if (phase === 'dive' || phase === 'win') a.skipShot = true;
    setSpeech(null);
  }

  function toggleScenes() {
    const on = !scenes;
    localStorage.setItem(SCENES_KEY, on ? 'on' : 'off');
    setScenes(on);
    skip();
    if (on || phase === 'hub') return;
    // A card you have earned stays up; a replay's goes with its scene.
    if (!earned) setCard(false);
    goHome();
  }

  function goHome() {
    const a = actorsRef.current;
    a.arcie = { ...ARCIE_HOME };
    a.arciePath = [];
    a.snap = true;
    setPhase('hub');
  }

  const skippable = phase === 'walk' || phase === 'dive' || phase === 'return' || speech !== null;

  // Space finishes a line, Esc skips the scene. Buttons and links keep their keys.
  useEffect(() => {
    if (phase === 'case') return;
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape' && skippable) skip();
      if (e.key !== ' ' || !speech) return;
      if (e.target instanceof Element && e.target.closest('button, a, input, textarea, select')) return;
      e.preventDefault();
      press();
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  /** The player glides there on their own, so Follow Arcie goes off. */
  function glide(to: Point) {
    // While he is talking, a click on the floor is for the words.
    if (speech) return press();
    if (phase === 'dive' || phase === 'case' || phase === 'win' || phase === 'learnings') return;
    actorsRef.current.eyePath = pathBetween(actorsRef.current.eye, to);
    resetLook();
    setFollowing(false);
  }

  function choose(spot: Hotspot) {
    if (spot.id === 'unit') {
      if (phase === 'hub' || phase === 'briefing') openCase();
      return;
    }
    if (phase !== 'hub') return;
    setPicked(spot);
    if (spot.id === 'files') {
      startCase();
      return;
    }
    glide(spot.stand);
    const [x, y, z] = spot.at;
    const dx = x - spot.stand.x;
    const dz = z - spot.stand.z;
    actorsRef.current.yaw = Math.atan2(-dx, -dz);
    actorsRef.current.pitch = Math.atan2(y - 1.65, Math.hypot(dx, dz));
  }

  const findClue = useCallback((id: Clue['id']) => setFound((s) => new Set(s).add(id)), []);

  function toggleFollow() {
    resetLook();
    actorsRef.current.eyePath = [];
    setFollowing((f) => !f);
  }

  const dragFrom = useRef<{ x: number; y: number } | null>(null);
  function drag(e: PointerEvent) {
    if (!dragFrom.current || e.buttons === 0) return;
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
  const clues = CASE_01.clues.filter((c) => found.has(c.id));

  // Held back until he has finished talking; over the case screen with scenes off.
  const learningsCard = card && !speech && (phase === 'hub' || phase === 'learnings' || phase === 'case') && (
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
        className="st-canvas"
        onPointerDown={(e) => (dragFrom.current = { x: e.clientX, y: e.clientY })}
        onPointerMove={drag}
        onPointerUp={() => (dragFrom.current = null)}
      >
        {/* The case screen gets the whole device: the world stops drawing behind it. */}
        <Canvas
          frameloop={inWorld ? 'always' : 'never'}
          dpr={[1, 1.75]}
          camera={{ position: [-3.4, 2.5, 4.4], fov: 48 }}
          onPointerMissed={press}
        >
          <StoryScene
            actorsRef={actorsRef}
            phase={phase}
            following={following}
            face={line?.face ?? (phase === 'win' ? 'happy' : 'smile')}
            talking={line !== null}
            speaking={speaking}
            winning={phase === 'win' && speech !== null}
            celebrating={phase === 'win' && speech !== null}
            restored={restored}
            found={found}
            reducedMotion={reducedMotion}
            onArrive={arrive}
            onDiveDone={intoCase}
            onHotspot={choose}
            onClue={findClue}
            onFloor={glide}
          />
        </Canvas>
      </div>

      {inWorld && (
        <>
          <header className="st-top">
            <h1>Case office</h1>
            <div className="st-row">
              <button type="button" className="st-button" aria-pressed={following} onClick={toggleFollow}>
                Follow Arcie: {following ? 'on' : 'off'}
              </button>
              <button type="button" className="st-button" aria-pressed={scenes} onClick={toggleScenes}>
                Story scenes: {scenes ? 'on' : 'off'}
              </button>
              <Link href="/arena/archive" className="st-button">
                2D Arena
              </Link>
            </div>
          </header>

          {phase === 'hub' && (
            <nav className="st-spots" aria-label="Things in the office">
              {HOTSPOTS.map((h) => (
                <button key={h.id} type="button" className="st-button" onClick={() => choose(h)}>
                  {h.label}
                </button>
              ))}
            </nav>
          )}

          <div className="st-bottom">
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
              <div className="st-panel st-file" aria-live="polite">
                <b>
                  Case file 0{CASE_01.num}: {CASE_01.title}
                </b>
                <p>
                  Clues found: {clues.length} of {CASE_01.clues.length}
                </p>
                <ol>
                  {clues.map((c) => (
                    <li key={c.id}>
                      {c.name}. {c.text}
                    </li>
                  ))}
                </ol>
                <div className="st-row">
                  {CASE_01.clues.map((c) => (
                    <button key={c.id} type="button" className="st-button" disabled={found.has(c.id)} onClick={() => findClue(c.id)}>
                      {c.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {learningsCard}

            {/* The whole line is read out once; the typing is only for the eyes. */}
            <p className="st-sr" aria-live="polite">
              {line?.text}
            </p>
            {line && (
              <div className="st-bubble" aria-hidden="true" onClick={press}>
                <b>{label}</b>
                {typed}
                <small>Click or Space</small>
              </div>
            )}

            <div className="st-row st-actions">
              {phase === 'hub' && (
                <button type="button" className="st-primary" onClick={startCase}>
                  {solved ? 'Replay case 01' : 'Start case 01'}
                </button>
              )}
              {skippable && (
                <button type="button" className="st-button" onClick={skip}>
                  {phase === 'walk' || phase === 'return' ? 'Skip walk' : 'Skip'} (Esc)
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
