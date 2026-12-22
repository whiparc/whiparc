import { useId, type ReactNode } from 'react';
import type { ErrorStateKey } from './errorStates';

// The drawing of the Arena's timeline that shows what went wrong. The paths are
// the ones on the design board; each state only changes which of them are lit
// and what marks the break.

const MAIN_IN = 'M20 160 C80 150 120 168 170 158';
const MAIN_TO_FORK = `${MAIN_IN} S250 140 300 152`;
const MAIN_MID = 'M170 158 S250 140 300 152';
const MAIN_OUT = 'M300 152 C350 162 400 140 450 150 S520 158 545 152';

const STUB = 'M60 158 C72 148 84 142 98 140';
/** Branches that leave the main line before the fork, and after it. */
const EARLY = ['M118 163 C138 150 152 141 176 137', 'M150 146 C158 138 166 131 180 127', 'M205 150 C222 166 240 174 262 177'];
const LATE = [
  'M398 147 C418 132 440 125 470 125',
  'M440 150 C456 163 480 170 508 170',
  'M455 128 C466 120 476 114 492 112',
  'M352 158 C364 172 378 180 396 184',
];

const lit = (paths: string[]) => paths.map((d) => <path key={d} d={d} className="tl-lit" />);
const dim = (paths: string[], dash = '4 7') =>
  paths.map((d) => <path key={d} d={d} className="tl-dim" strokeDasharray={dash} />);

const origin = <circle cx="20" cy="160" r="5" className="tl-node" />;

function marker(x: number, y: number, r: number, children: ReactNode) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle r={r} className="tl-ring" />
      {children}
    </g>
  );
}

/** Lit up to the fork, dark after it, with `mark` sitting on the fork. */
function stoppedAtFork(r: number, mark: ReactNode) {
  return (
    <>
      {lit([MAIN_TO_FORK, ...EARLY, STUB])}
      {origin}
      {dim([MAIN_OUT], '5 7')}
      {dim(LATE)}
      {marker(300, 152, r, mark)}
    </>
  );
}

/** Lit only at the start: the player was stopped before the branches. */
function stoppedAtDoor(mark: ReactNode) {
  return (
    <>
      {lit([MAIN_IN, STUB])}
      {origin}
      {dim([MAIN_MID, MAIN_OUT], '5 7')}
      {dim([...EARLY, ...LATE])}
      {marker(170, 158, 14, mark)}
    </>
  );
}

const DRAWINGS: Record<ErrorStateKey, ReactNode> = {
  server: (
    <>
      {lit([MAIN_TO_FORK, ...EARLY, STUB])}
      {origin}
      <path d="M300 152 L309 139 L317 163 L326 143 L333 156" className="tl-break" />
      <g className="tl-flick">
        {[
          'M346 156 C380 158 400 140 450 150 S520 158 545 152',
          ...LATE.slice(0, 3),
          'M352 158 C364 172 378 180 396 184',
        ].map((d) => (
          <path key={d} d={d} className="tl-dim" />
        ))}
      </g>
      <circle cx="322" cy="130" r="2.2" className="tl-spark" />
      <circle cx="338" cy="170" r="1.8" className="tl-spark" />
      <circle cx="312" cy="176" r="1.5" className="tl-spark" />
    </>
  ),
  signin: stoppedAtDoor(
    <>
      <circle cy="-3" r="3.6" className="tl-key" />
      <path d="M0 0v8" className="tl-locks" />
    </>,
  ),
  expired: stoppedAtDoor(
    <>
      <circle r="7" className="tl-locks" />
      <path d="M0 -4v4l3 2" className="tl-locks" />
    </>,
  ),
  forbidden: stoppedAtFork(
    15,
    <>
      <circle r="7.5" className="tl-stop" />
      <path d="M-5 5L5 -5" className="tl-stop" />
    </>,
  ),
  sealed: stoppedAtFork(
    15,
    <>
      <rect x="-6.5" y="-2" width="13" height="10" rx="1.5" className="tl-lockb" />
      <path d="M-4 -2v-3.5a4 4 0 0 1 8 0V-2" className="tl-locks" />
    </>,
  ),
  notfound: (
    <>
      {lit([MAIN_TO_FORK, MAIN_OUT, ...EARLY, STUB, ...LATE])}
      {origin}
      <path d="M250 146 C268 122 296 100 336 88" className="tl-lit" />
      <path d="M336 88 C366 80 392 76 420 72" className="tl-fade" strokeDasharray="3 8" />
      <text x="430" y="80" className="tl-q">
        ?
      </text>
    </>
  ),
  // The provider's page waited, then closed: stopped at the door, on an hourglass.
  timeout: stoppedAtDoor(<path d="M-5 -7h10M-5 7h10M-4 -7c0 4 8 4 8 7s-8 3-8 7M4 -7c0 4-8 4-8 7s8 3 8 7" className="tl-locks" />),
  rate: (
    <>
      {[
        [-14, 0.35],
        [-7, 0.6],
        [7, 0.6],
        [14, 0.35],
      ].map(([y, opacity]) => (
        <path key={y} d={MAIN_TO_FORK} className="tl-lit" transform={`translate(0 ${y})`} opacity={opacity} />
      ))}
      {lit([MAIN_TO_FORK])}
      {origin}
      {dim([MAIN_OUT], '5 7')}
      {dim(LATE)}
      {marker(
        300,
        152,
        16,
        <text y="4.5" textAnchor="middle" className="tl-n">
          x5
        </text>,
      )}
    </>
  ),
  offline: (
    <>
      {dim([MAIN_TO_FORK, MAIN_OUT], '5 7')}
      {dim([...EARLY, STUB, ...LATE])}
      {marker(20, 160, 12, <path d="M-4.5 -4.5L4.5 4.5M4.5 -4.5L-4.5 4.5" className="tl-break" />)}
    </>
  ),
};

export function BranchMonitor({ state, tag }: { state: ErrorStateKey; tag: string }) {
  // The monitor is drawn twice (wide and phone), so the glow needs its own id.
  const glow = `tl-glow-${useId().replace(/:/g, '')}`;
  return (
    <div className="tl" data-state={state}>
      <div className="tl-head">
        <span>BRANCH MONITOR</span>
        <span className="tl-tag">{tag}</span>
      </div>
      <svg viewBox="0 0 560 300" className="tl-svg" aria-hidden="true">
        <defs>
          <filter id={glow} x="-20%" y="-50%" width="140%" height="200%">
            <feGaussianBlur stdDeviation="2.4" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <g filter={`url(#${glow})`}>{DRAWINGS[state]}</g>
      </svg>
      <div className="tl-foot" aria-hidden="true">
        <span>T-00:00</span>
        <span>PLANNED PATH</span>
        <span>T+∞</span>
      </div>
    </div>
  );
}
