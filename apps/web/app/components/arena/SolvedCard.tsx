'use client';

import Link from 'next/link';
import { useEffect, useRef } from 'react';
import type { ArenaCase } from './arenaData';
import { caseNumber } from './arenaData';
import { SOLVE_SAMPLE } from './arenaSample';
import { mmss } from './consoleLogic';
import { paidLabel, paidNote } from './hintLogic';
import './arenaScreens.css';

const fmt = (n: number) => n.toLocaleString('en-US');

/** The card over the console when a passing Run closes the case. */
export function SolvedCard({
  arenaCase,
  runs,
  validates,
  activeSeconds,
  next,
  hintsUsed = 0,
  onStay,
}: {
  arenaCase: ArenaCase;
  runs: number;
  validates: number;
  activeSeconds: number;
  next?: ArenaCase;
  /** Hints taken on this run; their cost comes off what the case pays. */
  hintsUsed?: number;
  onStay: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onStay();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onStay]);

  const stats = [
    { label: 'RUNS', value: String(runs) },
    { label: 'VALIDATES', value: String(validates) },
    { label: 'ACTIVE TIME', value: mmss(activeSeconds) },
    { label: 'RANK', value: `#${SOLVE_SAMPLE.rankBefore} → #${SOLVE_SAMPLE.rankAfter}` },
  ];

  return (
    <div className="ar-ov">
      <div
        ref={ref}
        className="ar-modal ar-rise"
        role="dialog"
        aria-modal="true"
        aria-labelledby="solved-title"
        style={{ maxWidth: 560, padding: 'clamp(20px,3vw,32px)', textAlign: 'center' }}
      >
        <span className="ar-kick" style={{ display: 'block', marginBottom: 10 }}>
          * CASE FILE NO. {caseNumber(arenaCase.num)} *
        </span>
        <h2 id="solved-title" style={{ fontSize: 22, color: '#FFD4B0' }}>
          {arenaCase.title}
        </h2>
        <div style={{ margin: '16px 0 4px' }}>
          <span
            className="ar-stamp ar-mono"
            style={{
              display: 'inline-block',
              border: '2px solid #22C55E',
              color: '#22C55E',
              fontSize: 13,
              fontWeight: 700,
              letterSpacing: '0.18em',
              padding: '5px 12px',
              borderRadius: 5,
            }}
          >
            CLOSED
          </span>
        </div>
        {hintsUsed > 0 && (
          <div className="ar-kick" style={{ marginTop: 10 }}>
            CASE CLOSED · HINTS USED {hintsUsed}
          </div>
        )}
        <div className="ar-mono" style={{ fontSize: hintsUsed > 0 ? 40 : 52, fontWeight: 700, color: '#F59E0B', lineHeight: 1.1, marginTop: 10 }}>
          +{paidLabel(arenaCase.points, hintsUsed)}
        </div>
        <div className="ar-lab" style={{ marginTop: 2 }}>
          POINTS · {arenaCase.difficulty.toUpperCase()}
        </div>
        <p className="ar-note" style={{ margin: '14px 0 16px' }}>
          {hintsUsed > 0 ? (
            paidNote(arenaCase.points, hintsUsed)
          ) : (
            <>
              Season total {fmt(SOLVE_SAMPLE.seasonBefore)} → {fmt(SOLVE_SAMPLE.seasonAfter)}. Points for a case are paid once;
              you can replay it any time for practice.
            </>
          )}
        </p>
        <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 10 }}>
          {stats.map((s) => (
            <div key={s.label} className="ar-amber-card" style={{ padding: '10px 8px' }}>
              <dd className="ar-mono" style={{ margin: 0, fontSize: 15, fontWeight: 700, color: '#FFD4B0' }}>
                {s.value}
              </dd>
              <dt className="ar-lab" style={{ marginTop: 4 }}>
                {s.label}
              </dt>
            </div>
          ))}
        </dl>

        {next && (
          <Link
            href={`/arena/archive/${next.slug}`}
            className="ar-row"
            style={{
              justifyContent: 'center',
              flexDirection: 'column',
              gap: 3,
              margin: '16px 0 0',
              padding: '12px 14px',
              border: '1px dashed rgba(245,158,11,.55)',
              borderRadius: 8,
            }}
          >
            <span className="ar-mono" style={{ fontSize: 10.5, fontWeight: 700, color: '#F59E0B', letterSpacing: '0.1em' }}>
              CASE FILE NO. {caseNumber(next.num)} UNSEALED
            </span>
            <span style={{ fontSize: 13.5, fontWeight: 600, color: '#FFD4B0' }}>{next.title}</span>
          </Link>
        )}

        <div className="ar-row" style={{ gap: 12, justifyContent: 'center', marginTop: 20, flexWrap: 'wrap' }}>
          <Link href="/arena/archive" className="ar-ba" data-autofocus>
            Open the Archive
          </Link>
          <button type="button" className="ar-bs" onClick={onStay}>
            Stay in the console
          </button>
        </div>
      </div>
    </div>
  );
}
