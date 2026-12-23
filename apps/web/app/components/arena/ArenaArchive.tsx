'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ArenaFrame } from './ArenaFrame';
import { ArenaNav } from './ArenaNav';
import { GuideTransmission } from './GuideTransmission';
import { ProgressRing } from './ProgressRing';
import { ArchiveArcie } from './screenGuides';
import { ARCHIVE_TRANSMISSION, caseNumber, caseStatus, type ArenaCase, type CaseStatus } from './arenaData';
import { CheckIcon, LockIcon } from './icons';
import { useArenaCases } from './arenaCases';
import { AccessStatusScreen } from './ArenaAccess';
import { CliSolvedMark } from './CliMark';
import {
  UNLOCK_TIMING,
  findUnlock,
  readStatuses,
  writeStatuses,
  type StatusMap,
  type Unlock,
  type UnlockPhase,
} from './unlockLogic';
import './arenaScreens.css';

const STATUS_STYLE: Record<
  CaseStatus,
  { rowBg: string; rowBorder: string; nodeBg: string; nodeBorder: string; label: string; title: string }
> = {
  solved: {
    rowBg: 'rgba(255,106,61,.05)',
    rowBorder: 'rgba(255,106,61,.25)',
    nodeBg: '#FF6A3D',
    nodeBorder: '#FF6A3D',
    label: '#FF6A3D',
    title: '#FFD4B0',
  },
  current: {
    rowBg: 'rgba(245,158,11,0.1)',
    rowBorder: 'rgba(245,158,11,0.45)',
    nodeBg: '#F59E0B',
    nodeBorder: '#F59E0B',
    label: '#F59E0B',
    title: '#FFD4B0',
  },
  locked: {
    rowBg: 'rgba(255,106,61,.03)',
    rowBorder: 'rgba(255,106,61,.12)',
    nodeBg: '#17100A',
    nodeBorder: 'rgba(255,106,61,.15)',
    label: '#6B4A38',
    title: '#6B4A38',
  },
};

const LAST_UNLOCK_KEY = 'whiparc-arena-last-unlock';

/** What the Archive last showed against what it shows now, read once on arrival. */
function readArrival(cases: ArenaCase[], order: string[]): { found: Unlock | null; last: Unlock | null } {
  if (typeof window === 'undefined') return { found: null, last: null };
  const now: StatusMap = Object.fromEntries(cases.map((c) => [c.slug, caseStatus(c, cases)]));
  const found = findUnlock(readStatuses(window.localStorage), now, order) ?? null;
  if (found) return { found, last: found };
  try {
    const last = JSON.parse(window.localStorage.getItem(LAST_UNLOCK_KEY) ?? 'null') as Unlock | null;
    if (last && now[last.opened] === 'current' && now[last.closed] === 'solved') return { found: null, last };
  } catch {
    // No remembered unlock.
  }
  return { found: null, last: null };
}

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function unlockLine(phase: UnlockPhase, closed: ArenaCase, opened: ArenaCase): string {
  if (phase === 'closing') {
    return `Case ${caseNumber(closed.num)} closed. The pipeline is merely smouldering now. Stand by, something is coming loose in the Archive.`;
  }
  if (phase === 'unsealing') {
    return `Hear that? That's a seal breaking. Case File ${caseNumber(opened.num)} has been waiting for someone with your particular lack of fear.`;
  }
  return ARCHIVE_TRANSMISSION;
}

export function ArenaArchive() {
  const { cases, loaded, me } = useArenaCases();
  // The unlock moment compares what was shown last time, so the list waits for
  // the server before it is drawn.
  if (!loaded) return <AccessStatusScreen state="loading" />;
  return <Archive cases={cases} onCli={me?.progress.cli ?? []} />;
}

function Archive({ cases, onCli }: { cases: ArenaCase[]; onCli: string[] }) {
  const order = cases.map((c) => c.slug);
  const statusOf = (c: ArenaCase) => caseStatus(c, cases);
  const solved = cases.filter((c) => c.solved).length;
  const percent = Math.round((solved / cases.length) * 100);

  // The moment a closed case opens the next one. It plays when the statuses
  // last shown differ from today's, and again on Replay. Reading the storage
  // here changes nothing, so a double render finds the same unlock.
  const [arrival] = useState(() => readArrival(cases, order));
  const [unlock, setUnlock] = useState<Unlock | null>(arrival.found ?? arrival.last);
  const [phase, setPhase] = useState<UnlockPhase>(arrival.found && !reducedMotion() ? 'closing' : 'ready');
  const [replay, setReplay] = useState(0);
  const [toast, setToast] = useState(!!arrival.found && reducedMotion());
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  function schedule() {
    timers.current.forEach(clearTimeout);
    timers.current = [
      setTimeout(() => setPhase('unsealing'), UNLOCK_TIMING.unsealing),
      setTimeout(() => {
        setPhase('ready');
        setToast(true);
      }, UNLOCK_TIMING.ready),
    ];
  }

  function play(u: Unlock) {
    setUnlock(u);
    setReplay((n) => n + 1);
    if (reducedMotion()) {
      timers.current.forEach(clearTimeout);
      setPhase('ready');
      setToast(true);
      return;
    }
    setToast(false);
    setPhase('closing');
    schedule();
  }

  // Remember what was shown, so the moment plays once per unlock.
  useEffect(() => {
    const now: StatusMap = Object.fromEntries(cases.map((c) => [c.slug, statusOf(c)]));
    writeStatuses(window.localStorage, now);
    if (!arrival.found) return;
    try {
      window.localStorage.setItem(LAST_UNLOCK_KEY, JSON.stringify(arrival.found));
    } catch {
      // Replay is then only offered on the visit it played in.
    }
    if (!reducedMotion()) schedule();
    // Runs once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(false), 9000);
    return () => clearTimeout(t);
  }, [toast]);

  const closedCase = unlock ? cases.find((c) => c.slug === unlock.closed) : undefined;
  const openedCase = unlock ? cases.find((c) => c.slug === unlock.opened) : undefined;
  const playing = !!(unlock && closedCase && openedCase && (phase !== 'ready' || toast));
  const animating = playing && phase !== 'ready';

  return (
    <ArenaFrame
      unit="DISPLAY UNIT · WD-02"
      guide={<ArchiveArcie cases={cases} unlock={playing && openedCase ? { phase, opened: openedCase } : undefined} settled={!playing ? openedCase : undefined} />}
    >
      <ArenaNav active="archive" variant="compact" />

      <section className="ar-pad" style={{ paddingTop: 'clamp(28px,3.5vw,44px)', maxWidth: 680 }}>
        <div className="ar-row" style={{ gap: 8, fontSize: 10.5, fontWeight: 700, color: '#F59E0B', marginBottom: 10 }}>
          <span style={{ width: 7, height: 7, background: '#F59E0B', display: 'inline-block' }} />
          <span className="ar-mono" style={{ letterSpacing: '0.1em' }}>
            * CASE ARCHIVE · RESTRICTED ACCESS *
          </span>
        </div>
        <h1 style={{ fontSize: 'clamp(24px,3vw,30px)', color: '#FFD4B0', textShadow: '0 0 10px rgba(255,106,61,.3)' }}>
          The Archive
        </h1>
        <p style={{ fontSize: 13.5, lineHeight: 1.65, color: '#A3826E', margin: '12px 0 0' }}>
          Somewhere outside ordinary time, a branch of the system has drifted from how it was meant to run. Every drifted
          branch becomes a case file. Every case file needs a handler. You&apos;re the handler. Close fifteen cases, hold
          the timeline together.
        </p>
      </section>

      <div style={{ margin: '24px clamp(20px,3vw,40px) 0' }}>
        <GuideTransmission
          message={animating && closedCase && openedCase ? unlockLine(phase, closedCase, openedCase) : ARCHIVE_TRANSMISSION}
          withSlot
        />
      </div>

      <div
        className="ar-row ar-pad"
        data-arcie-say="progress"
        style={{ justifyContent: 'space-between', paddingTop: 28, paddingBottom: 4 }}
      >
        <span style={{ fontSize: 13, fontWeight: 700, color: '#FFD4B0' }}>
          {solved} of {cases.length} cases closed
        </span>
        <div className="ar-row" style={{ gap: 14 }}>
          {unlock && (
            <button
              type="button"
              className="ar-bs"
              style={{ minHeight: 30, fontSize: 11 }}
              onClick={() => {
                if (unlock) play(unlock);
              }}
            >
              Replay the moment
            </button>
          )}
          <ProgressRing done={solved} total={cases.length} size={46} label={`${percent}%`} />
        </div>
      </div>

      <ol
        key={replay}
        className="ar-pad"
        data-unlock-phase={animating ? phase : undefined}
        style={{
          listStyle: 'none',
          margin: 0,
          paddingTop: 20,
          paddingBottom: 'clamp(32px,4vw,48px)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
        }}
      >
        {cases.map((c, i) => {
          const isOpened = animating && c.slug === unlock?.opened;
          const isClosed = animating && c.slug === unlock?.closed;
          // While the moment plays, the case about to open still looks sealed.
          const status: CaseStatus = isOpened ? 'locked' : statusOf(c);
          const s = STATUS_STYLE[status];
          const unsealing = isOpened && phase === 'unsealing';
          const justOpened = playing && !animating && c.slug === unlock?.opened;
          return (
            <li key={c.slug} style={{ width: '100%', maxWidth: 680, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              {i > 0 &&
                (isOpened || justOpened ? (
                  <div
                    aria-hidden="true"
                    className="ar-line-fill"
                    data-fill={justOpened ? 'done' : phase === 'unsealing' ? 'on' : 'off'}
                  />
                ) : (
                  <div aria-hidden="true" style={{ width: 2, height: 24, background: 'rgba(255,106,61,.2)' }} />
                ))}
              <div
                className={`ar-row ar-case-row ${unsealing || justOpened ? 'ar-glow-once' : ''}`}
                data-arcie-say={status === 'current' ? 'next' : 'hover'}
                data-status={status}
                data-case={caseNumber(c.num)}
                style={{
                  width: '100%',
                  maxWidth: 680,
                  background: s.rowBg,
                  border: `1px solid ${s.rowBorder}`,
                  borderRadius: 10,
                  padding: '14px 20px',
                }}
              >
                <div
                  style={{
                    width: 46,
                    height: 46,
                    borderRadius: 9,
                    background: s.nodeBg,
                    border: `2px solid ${s.nodeBorder}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                    marginRight: 16,
                  }}
                >
                  {status === 'solved' && <CheckIcon size={19} color="#0A0906" width={3} />}
                  {status === 'locked' && (
                    <span className={unsealing ? 'ar-shake' : undefined} style={{ display: 'flex' }}>
                      <LockIcon color={unsealing ? '#F59E0B' : undefined} />
                    </span>
                  )}
                  {status === 'current' && (
                    <span className="ar-mono" style={{ fontSize: 16, fontWeight: 700, color: '#0A0906' }}>
                      {c.num}
                    </span>
                  )}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <span className="ar-mono" style={{ fontSize: 10, fontWeight: 700, color: s.label, letterSpacing: '0.08em' }}>
                    CASE FILE NO. {caseNumber(c.num)}
                  </span>
                  <div style={{ fontSize: 13.5, fontWeight: 600, color: s.title, marginTop: 2 }}>{c.title}</div>
                </div>
                {isClosed && !onCli.includes(c.slug) && (
                  <span
                    className="ar-stamp ar-mono"
                    style={{
                      border: '2px solid #22C55E',
                      color: '#22C55E',
                      fontSize: 11,
                      fontWeight: 700,
                      letterSpacing: '0.14em',
                      padding: '4px 8px',
                      borderRadius: 5,
                      flexShrink: 0,
                    }}
                  >
                    CLOSED · +{c.points}
                  </span>
                )}
                {(isClosed || status === 'solved') && onCli.includes(c.slug) && (
                  <span className="ar-row" style={{ marginLeft: 'auto', gap: 8, flexShrink: 0 }}>
                    {!isClosed && <span className="ar-tag ar-t-pass">CLOSED · +{c.points}</span>}
                    <CliSolvedMark option="a" />
                  </span>
                )}
                {unsealing && <span className="ar-tag ar-t-wait">UNSEALING</span>}
                {status === 'current' && (
                  <Link
                    href={`/arena/archive/${c.slug}`}
                    className="ar-btn ar-btn-amber"
                    style={{ fontSize: 12, padding: '9px 16px', borderRadius: 7, flexShrink: 0 }}
                  >
                    OPEN CASE →
                  </Link>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {toast && openedCase && (
        <div className="ar-toast-layer" role="status">
          <div className="ar-toast ar-rise">
            <CheckIcon size={18} color="#F59E0B" width={3} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="ar-kick" style={{ marginBottom: 3 }}>
                CASE FILE NO. {caseNumber(openedCase.num)} UNSEALED
              </div>
              <div style={{ fontSize: 12, lineHeight: 1.5, color: '#C98A64' }}>
                {openedCase.title} · {openedCase.category} · {openedCase.difficulty} · {openedCase.points} points
              </div>
            </div>
            <button type="button" onClick={() => setToast(false)} aria-label="Dismiss" style={{ background: 'none', border: 0, cursor: 'pointer', padding: 4, color: '#A3826E' }}>
              ×
            </button>
          </div>
        </div>
      )}
    </ArenaFrame>
  );
}
