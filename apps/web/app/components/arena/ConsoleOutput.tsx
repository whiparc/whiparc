'use client';

import { useEffect, useState } from 'react';
import { BONUS, RUN_LOG, RUN_START_FAILED_LOG, RUN_STAGES, SAMPLE_CLOSED_ON, type CheckKind } from './arenaSample';
import {
  STAGE_STATES,
  checkRows,
  footerFor,
  outputHeading,
  stageDetail,
  type CheckRow,
  type ConsoleState,
  type RowStatus,
  type StageState,
} from './consoleLogic';
import { CheckIcon, Line } from './icons';
import './arenaScreens.css';

const CROSS = 'M18 6L6 18M6 6l12 12';

const TONE_COLOR = { pass: '#22C55E', fail: '#F87171', wait: '#F59E0B' } as const;

const STATUS_TAG: Record<RowStatus, { className: string; text: string }> = {
  pass: { className: 'ar-t-pass', text: 'PASS' },
  fail: { className: 'ar-t-fail', text: 'FAIL' },
  onrun: { className: 'ar-t-mute', text: 'ON RUN' },
  waiting: { className: 'ar-t-wait', text: 'WAITING' },
};

function RowIcon({ status }: { status: RowStatus }) {
  if (status === 'waiting') return <span className="ar-spin" aria-hidden="true" />;
  const [bg, node] =
    status === 'pass'
      ? ['rgba(34,197,94,.14)', <CheckIcon key="c" size={13} color="#22C55E" width={3} />]
      : status === 'fail'
        ? ['rgba(239,68,68,.16)', <Line key="x" d={CROSS} size={13} color="#F87171" width={2.8} />]
        : ['rgba(255,106,61,.08)', <Line key="d" d="M12 12h.01" size={13} color="#8A6450" width={3} />];
  return (
    <span className="ar-chk-ic" style={{ background: bg }} aria-hidden="true">
      {node}
    </span>
  );
}

function CheckLine({ row }: { row: CheckRow }) {
  const tag = STATUS_TAG[row.status];
  return (
    <li className="ar-chk" data-status={row.status}>
      <RowIcon status={row.status} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="ar-row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <span className="ar-chk-tt">{row.def.label}</span>
          <KindTag kind={row.def.kind} />
        </div>
        <div className="ar-chk-dd">{row.detail}</div>
      </div>
      <span className={`ar-tag ${tag.className}`}>{tag.text}</span>
    </li>
  );
}

function KindTag({ kind }: { kind: CheckKind }) {
  return <span className="ar-tag ar-t-kind">{kind}</span>;
}

/** The four stages of a Run, with where it has got to. */
function StageStrip({ runN, states }: { runN: number; states: StageState[] }) {
  return (
    <ol
      aria-label="Run stages"
      style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8 }}
    >
      {RUN_STAGES.map((stage, i) => {
        const st = states[i];
        const color = st === 'done' ? '#22C55E' : st === 'active' ? '#F59E0B' : '#8A6450';
        return (
          <li
            key={stage.id}
            aria-current={st === 'active' ? 'step' : undefined}
            style={{
              padding: '9px 11px',
              borderRadius: 8,
              border: `1px solid ${st === 'active' ? 'rgba(245,158,11,.55)' : 'rgba(255,106,61,.2)'}`,
              background: st === 'active' ? 'rgba(245,158,11,.07)' : 'transparent',
            }}
          >
            <div className="ar-row" style={{ gap: 7 }}>
              {st === 'done' && <CheckIcon size={12} color="#22C55E" width={3} />}
              {st === 'active' && <span className="ar-spin" aria-hidden="true" style={{ width: 11, height: 11 }} />}
              <span className="ar-mono" style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.06em', color }}>
                {stage.label}
              </span>
              <span className="ar-sr-only">{st === 'done' ? ' (done)' : st === 'active' ? ' (in progress)' : ' (waiting)'}</span>
            </div>
            <div className="ar-mono" style={{ fontSize: 9.5, color: '#A3826E', marginTop: 4 }}>
              {stageDetail(stage, runN)}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Terminal({ lines, live }: { lines: string[]; live?: boolean }) {
  return (
    <div className="ar-term" role="log" aria-label="Run log">
      {lines.map((l, i) => (
        <div key={l} className={live && i === lines.length - 1 ? 'ar-caret' : undefined}>
          {l}
        </div>
      ))}
    </div>
  );
}

function useLiveSeconds(active: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!active) return;
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 500);
    return () => {
      clearInterval(timer);
      setSeconds(0);
    };
  }, [active]);
  return seconds;
}

/**
 * The Validation output tab: Validate and Run results check by check. It draws
 * what the console state says, so each phase of the design is one state.
 */
export function ConsoleOutput({
  state,
  placeholder = false,
  paid,
  onRunAgain,
}: {
  state: ConsoleState;
  /** A console whose case has no designed checks: the strip shows, the case's log does not. */
  placeholder?: boolean;
  onRunAgain: () => void;
  /** What the case pays once hints have come off it. */
  paid?: string;
}) {
  const heading = outputHeading(state);
  const live = useLiveSeconds(state.phase === 'running');
  const rows = checkRows(state);
  const footer = footerFor(state);
  const subText = heading.live ? `● LIVE · ${Math.floor(live / 60)} M ${String(live % 60).padStart(2, '0')} S` : heading.sub;

  return (
    <div style={{ padding: '4px 0 0' }}>
      <div className="ar-row" style={{ justifyContent: 'space-between', gap: 12, padding: '14px 16px 8px', flexWrap: 'wrap' }}>
        <span className="ar-kick">{heading.kick}</span>
        <span className="ar-lab" style={{ color: heading.live ? '#22C55E' : undefined }}>
          {subText}
        </span>
      </div>

      {state.phase === 'start' && (
        <p className="ar-note" style={{ margin: 0, padding: '4px 16px 18px' }}>
          Validate checks your design in under a second, with no sandbox. Run builds it in the sandbox and checks what really
          came up. Only a passing Run closes the case.
        </p>
      )}

      {state.phase === 'running' && (
        <div style={{ padding: '4px 16px 12px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <StageStrip runN={state.runs} states={STAGE_STATES} />
          {!placeholder && <Terminal lines={RUN_LOG} live />}
        </div>
      )}

      {state.phase === 'run_error' && (
        <div style={{ padding: '4px 16px 16px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Terminal lines={RUN_START_FAILED_LOG} />
          <div className="ar-row" style={{ gap: 12, flexWrap: 'wrap' }}>
            <button type="button" className="ar-bs" onClick={onRunAgain} style={{ minHeight: 34 }}>
              Run again
            </button>
            <span className="ar-note">This run doesn&apos;t count against your hosted time.</span>
          </div>
        </div>
      )}

      {rows.length > 0 && (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, borderTop: '1px dashed rgba(255,106,61,.15)' }} aria-label="Checks">
          {rows.map((row) => (
            <CheckLine key={row.def.id} row={row} />
          ))}
        </ul>
      )}

      {footer && (
        <div style={{ padding: '14px 16px 18px', borderTop: '1px dashed rgba(255,106,61,.15)' }}>
          <div className="ar-mono" style={{ fontSize: 12, fontWeight: 700, color: TONE_COLOR[footer.tone] }}>
            {paid ? footer.headline.replace(`+${BONUS.solveHard} points`, `+${paid} points`) : footer.headline}
          </div>
          <p className="ar-note" style={{ margin: '5px 0 0' }}>
            {footer.note.replace('{date}', SAMPLE_CLOSED_ON.date).replace('{points}', String(SAMPLE_CLOSED_ON.points))}
          </p>
        </div>
      )}
    </div>
  );
}
