'use client';

import Link from 'next/link';
import EmailVerificationBanner from '../EmailVerificationBanner';
import { useEffect, useRef, useState } from 'react';
import { ArcieHints } from './ArcieHints';
import { ArenaAccount } from './ArenaAccount';
import { ArenaFrame } from './ArenaFrame';
import { ConsoleOutput } from './ConsoleOutput';
import { CliModal, HostedLimitModal, HostedMeter, HostedToast, LocalStrip } from './HostedTime';
import { ProgressRing } from './ProgressRing';
import { SolvedCard } from './SolvedCard';
import { DIFFICULTY_COLOR, caseNumber, type ArenaCase, type CaseWorkspace } from './arenaData';
import { BONUS, HINT_CASE_NUM, HOSTED, LOCAL_PLAY, SAMPLE_CHECKS, SAMPLE_RUN_MS, SG_FLAG } from './arenaSample';
import {
  beginRun,
  criterionStates,
  finishRun,
  isClosed,
  passedChecks,
  runStartFailed,
  startState,
  validate,
  type ConsoleState,
  type CriterionState,
} from './consoleLogic';
import { hintsLeft, paidLabel, readHintQuery } from './hintLogic';
import { crossedWarning, isHostedFree, minutesFromQuery, type LocalState } from './hostedLogic';
import { ArrowLeftIcon, CheckIcon, Line } from './icons';
import { ConsoleArcie } from './screenGuides';
import { markSampleSolved, useSampleCases } from './sampleProgress';
import './arenaScreens.css';

const CROSS_PATH = 'M18 6L6 18M6 6l12 12';

type Tab = 'canvas' | 'code' | 'output';
type Modal = null | 'used' | 'cli' | 'solved';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'canvas', label: 'Canvas' },
  { id: 'code', label: 'Terraform' },
  { id: 'output', label: 'Validation output' },
];

/** The sample-data switches on the console URL: see arenaSample.ts. */
function readSampleQuery() {
  if (typeof window === 'undefined') return { hosted: null, run: null, local: null };
  const q = new URLSearchParams(window.location.search);
  return { hosted: q.get('hosted'), run: q.get('run'), local: q.get('local') };
}

function SectionLabel({ children }: { children: string }) {
  return (
    <span className="ar-mono" style={{ fontSize: 9, fontWeight: 700, color: '#F59E0B', letterSpacing: '0.06em' }}>
      {children}
    </span>
  );
}

function Skeleton({ width, height = 9 }: { width: string; height?: number }) {
  return <div aria-hidden="true" style={{ width, height, borderRadius: 4, background: 'rgba(255,106,61,.1)', margin: '6px 0' }} />;
}

function CriterionIcon({ state }: { state: CriterionState }) {
  if (state === 'pass') return <CheckIcon size={13} color="#22C55E" width={2.5} />;
  if (state === 'fail') return <Line d={CROSS_PATH} size={13} color="#F87171" width={2.5} />;
  if (state === 'running') return <span className="ar-spin" aria-hidden="true" style={{ width: 12, height: 12, borderTopColor: '#F59E0B' }} />;
  return <Line d="M12 7v5l3 2M21 12a9 9 0 11-18 0 9 9 0 0118 0z" size={13} color="#8A6450" width={2} />;
}

const CRITERION_WORD: Record<CriterionState, string> = {
  pass: ' (met)',
  fail: ' (not met)',
  running: ' (being checked)',
  pending: ' (not checked yet)',
};

function ScenarioCard({ ws, con, narrow }: { ws: CaseWorkspace; con: ConsoleState; narrow?: boolean }) {
  const states = criterionStates(con);
  const passed = passedChecks(con);
  const total = SAMPLE_CHECKS.length;
  return (
    <section className="ar-card" style={{ flex: narrow ? '0 0 300px' : '1 1 320px', minWidth: 'min(280px, 100%)', padding: 20 }} aria-label="Scenario">
      <div className="ar-row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
        <SectionLabel>SCENARIO</SectionLabel>
        {!ws.placeholder && (
          <ProgressRing
            done={passed}
            total={total}
            size={34}
            stroke={10}
            color={passed === total ? '#22C55E' : '#F59E0B'}
            fontSize={8}
            label={`${passed}/${total}`}
          />
        )}
      </div>

      {ws.placeholder ? (
        <div>
          <Skeleton width="100%" />
          <Skeleton width="92%" />
          <Skeleton width="64%" />
          <div style={{ height: 14 }} />
          <SectionLabel>ACCEPTANCE CRITERIA</SectionLabel>
          <Skeleton width="80%" />
          <Skeleton width="70%" />
          <div style={{ height: 14 }} />
          <SectionLabel>INCIDENT LOG</SectionLabel>
          <Skeleton width="100%" height={46} />
        </div>
      ) : (
        <>
          <p style={{ fontSize: 12.5, lineHeight: 1.6, color: '#C98A64', margin: '0 0 16px' }}>{ws.scenario}</p>

          <SectionLabel>ACCEPTANCE CRITERIA</SectionLabel>
          <ul style={{ listStyle: 'none', margin: '10px 0 16px', padding: 0 }}>
            {SAMPLE_CHECKS.map((c, i) => (
              <li key={c.id} className="ar-row" style={{ gap: 8, padding: '5px 0' }}>
                <CriterionIcon state={states[i]} />
                <span style={{ fontSize: 11.5, color: '#C98A64' }}>
                  {c.label}
                  <span className="ar-sr-only">{CRITERION_WORD[states[i]]}</span>
                </span>
              </li>
            ))}
          </ul>

          <SectionLabel>INCIDENT LOG</SectionLabel>
          <div
            className="ar-mono"
            style={{
              marginTop: 8,
              background: '#0A0906',
              border: '1px solid rgba(255,106,61,.2)',
              borderRadius: 7,
              padding: 10,
              fontSize: 10.5,
              lineHeight: 1.65,
              color: '#A3826E',
            }}
          >
            {ws.incidentLog.map((l) => (
              <div key={l.text} style={l.error ? { color: '#EF4444' } : undefined}>
                {l.text}
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

/** Which check a canvas resource stands for, when it has one. */
const RESOURCE_CHECK: Record<string, string> = { VPC: 'vpc', 'Security group': 'sg', 'ECS service': 'ecs' };

function resourceStatus(label: string, con: ConsoleState): { text: string; color: string; flagged?: boolean } {
  const id = RESOURCE_CHECK[label];
  if (con.phase === 'running') return { text: 'APPLYING', color: '#F59E0B' };
  const ranLive = con.phase === 'run_fail' || con.phase === 'solved';
  if (!id) return ranLive ? { text: 'HEALTHY', color: '#22C55E' } : { text: 'READY', color: '#A3826E' };
  const result = con.results[id];
  // Validate marks the node it flagged; only a Run makes anything healthy.
  if (result === 'fail' && con.phase === 'val_fail' && label === SG_FLAG.resource) {
    return { text: SG_FLAG.status, color: '#EF4444', flagged: true };
  }
  if (result === 'fail') return { text: 'FAILING', color: '#F87171' };
  if (ranLive && result === 'pass') return { text: 'HEALTHY', color: '#22C55E' };
  // The live check has not run yet.
  if (label === 'ECS service' && !ranLive) return { text: 'NOT RUN', color: '#A3826E' };
  return { text: 'READY', color: '#A3826E' };
}

function CanvasPanel({ ws, con }: { ws: CaseWorkspace; con: ConsoleState }) {
  return (
    <div style={{ position: 'relative', padding: '32px 20px', minHeight: 260 }}>
      <div style={{ position: 'relative', maxWidth: 600, margin: '0 auto' }}>
        {ws.placeholder ? (
          <div
            className="ar-row"
            aria-hidden="true"
            style={{ justifyContent: 'space-between', flexWrap: 'wrap', rowGap: 20, gap: 14 }}
          >
            {Array.from({ length: ws.sandbox.resources }, (_, i) => (
              <div key={i} style={{ width: 110, height: 78, border: '1px dashed rgba(255,106,61,.25)', borderRadius: 10 }} />
            ))}
          </div>
        ) : (
          <ol
            className="ar-row"
            style={{ listStyle: 'none', margin: 0, padding: 0, justifyContent: 'space-between', flexWrap: 'wrap', rowGap: 20 }}
          >
            {ws.resources.map((r) => {
              const status = resourceStatus(r.label, con);
              return (
                <li
                  key={r.label}
                  style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, width: 110 }}
                >
                  <div
                    style={{
                      width: 54,
                      height: 54,
                      borderRadius: 10,
                      background: '#0A0906',
                      border: `2px solid ${status.color}`,
                      boxShadow: status.flagged ? '0 0 16px rgba(239,68,68,.35)' : undefined,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Line d={r.icon} size={22} color={status.color} />
                  </div>
                  <span className="ar-mono" style={{ fontSize: 9.5, fontWeight: 600, color: '#FFD4B0', textAlign: 'center', textTransform: 'uppercase' }}>
                    {r.label}
                  </span>
                  <span className="ar-mono" style={{ fontSize: 9, fontWeight: 700, color: status.color }}>
                    {status.text}
                  </span>
                </li>
              );
            })}
          </ol>
        )}
        {!ws.placeholder && con.phase === 'val_fail' && con.results.sg === 'fail' && (
          <div
            role="status"
            className="ar-row"
            style={{
              gap: 10,
              justifyContent: 'center',
              margin: '22px auto 0',
              padding: '10px 14px',
              border: '1px dashed rgba(239,68,68,.5)',
              borderRadius: 10,
              background: 'rgba(239,68,68,.06)',
            }}
          >
            <Line d="M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z" size={16} color="#EF4444" />
            <span className="ar-mono" style={{ fontSize: 10.5, color: '#FFB08A' }}>
              Validate flagged <b style={{ color: '#F87171' }}>{SG_FLAG.resource}</b>: {SG_FLAG.text}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

function CodePanel({ ws }: { ws: CaseWorkspace }) {
  return (
    <div className="ar-mono" style={{ padding: '18px 22px', fontSize: 11.5, lineHeight: 1.8, color: '#A3826E', overflow: 'auto' }}>
      <div style={{ color: '#6B4A38', fontSize: 10, marginBottom: 6 }}>{'// read only: change the design on the canvas'}</div>
      {ws.terraform.map((l, i) => (
        <div
          key={i}
          style={{
            whiteSpace: 'pre',
            ...(l.muted ? { color: '#6B4A38' } : null),
            ...(l.note ? { color: '#EF4444', fontSize: 10 } : null),
            ...(l.flag ? { background: 'rgba(239,68,68,0.12)', margin: '0 -22px', padding: '2px 22px' } : null),
          }}
        >
          {l.text}
        </div>
      ))}
    </div>
  );
}

/** What Arcie says for the state the console is in. */
function arcieMoment(con: ConsoleState, modal: Modal, cliConnected: boolean, local: LocalState, placeholder: boolean): string | undefined {
  if (modal === 'used') return 'used';
  if (modal === 'cli') return cliConnected ? 'connected' : 'cli';
  if (modal === 'solved') return 'passed';
  if (con.phase === 'running') return 'running';
  if (!placeholder) {
    if (con.phase === 'run_error') return 'error';
    if (con.phase === 'solved') return con.closed ? 'replay' : 'passed';
    if (con.phase === 'run_fail') return 'checks';
    if (con.phase === 'val_pass') return con.note === 'fixed' ? 'fixed' : 'valPass';
    if (con.phase === 'val_fail') return con.note === 'many' ? 'valFailMany' : con.note === 'again' ? 'valFailAgain' : 'valFail';
  }
  if (local !== 'off') return 'local';
  return undefined;
}

export function ArenaWorkspace({ arenaCase, workspace: ws }: { arenaCase: ArenaCase; workspace: CaseWorkspace }) {
  const cases = useSampleCases();
  const placeholder = !!ws.placeholder;
  const hosted = isHostedFree(arenaCase.num);
  const num = caseNumber(arenaCase.num);
  const diffColor = DIFFICULTY_COLOR[arenaCase.difficulty];
  const next = cases.find((c) => c.num === arenaCase.num + 1);

  const [sample] = useState(readSampleQuery);
  const [tab, setTab] = useState<Tab>('canvas');
  const [con, setCon] = useState<ConsoleState>(() => startState(cases.find((c) => c.slug === arenaCase.slug)?.solved ?? arenaCase.solved));
  const [minutes, setMinutes] = useState(() => minutesFromQuery(sample.hosted));
  const [local, setLocal] = useState<LocalState>(sample.local === 'quiet' ? 'quiet' : 'off');
  const [modal, setModal] = useState<Modal>(null);
  const [cliConnected, setCliConnected] = useState(false);
  const [toast, setToast] = useState(false);
  const [activeSeconds, setActiveSeconds] = useState(0);

  // Arcie hints: sample text for one case, until the endpoint exists.
  const [hintQuery] = useState(() => readHintQuery(typeof window === 'undefined' ? '' : window.location.search));
  const [hintsOpen, setHintsOpen] = useState(hintQuery.open);
  const [taken, setTaken] = useState(hintQuery.state === 'out' ? 1 : 0);

  // The timers and the latest state, for callbacks that outlive a render.
  const startedAt = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef({ con, minutes });
  useEffect(() => {
    latest.current = { con, minutes };
  });
  useEffect(() => {
    startedAt.current = Date.now();
    return () => clearTimeout(timer.current);
  }, []);

  // The prototype connects the CLI about four seconds after its screen opens.
  useEffect(() => {
    if (modal !== 'cli' || cliConnected) return;
    const t = setTimeout(() => setCliConnected(true), LOCAL_PLAY.connectAfterMs);
    return () => clearTimeout(t);
  }, [modal, cliConnected]);

  const busy = con.phase === 'running';
  const usesHosted = hosted && local === 'off';

  function run() {
    if (busy) return;
    if (usesHosted && latest.current.minutes <= 0) {
      setModal('used');
      return;
    }
    setTab('output');
    const started = beginRun(latest.current.con);
    setCon(started);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const before = latest.current.con;
      if (placeholder) {
        setCon({ ...before, phase: 'start' });
      } else if (sample.run === 'error' && before.runs === 1) {
        // The sample's "run could not start" state: no hosted time is used.
        setCon(runStartFailed(before));
        return;
      } else {
        const done = finishRun(before);
        setCon(done);
        if (done.phase === 'solved' && !isClosed(before)) {
          setActiveSeconds((Date.now() - startedAt.current) / 1000);
          markSampleSolved(window.localStorage, arenaCase.slug);
          setModal('solved');
        }
      }
      if (usesHosted) {
        const left = latest.current.minutes;
        const after = Math.max(0, left - HOSTED.sampleRunCostMinutes);
        setMinutes(after);
        if (crossedWarning(left, after)) setToast(true);
      }
    }, SAMPLE_RUN_MS);
  }

  function runValidate() {
    if (busy) return;
    setTab('output');
    if (!placeholder) setCon(validate(con));
  }

  const passed = passedChecks(con);
  const failingLabel = ws.resources.find((r) => r.label === 'ECS service')?.label;
  const sandboxLabel = busy ? 'APPLYING' : con.phase === 'run_fail' || con.phase === 'solved' ? 'LIVE' : 'READY';
  const sandboxColor = busy ? '#F59E0B' : '#22C55E';
  const points = arenaCase.points || BONUS.solveHard;
  // Hints switch off once the case is closed.
  const hints = !placeholder && arenaCase.num === HINT_CASE_NUM && !(con.phase === 'solved' || con.closed);
  const hintPanel = hints && hintsOpen;

  return (
    <ArenaFrame
      unit="HANDLER UNIT · WD-03"
      meta={ws.session}
      // The hint panel is Arcie too, so his guide steps aside while it is open.
      guide={
        hintPanel ? null : <ConsoleArcie
          passed={placeholder ? 0 : passed}
          total={SAMPLE_CHECKS.length}
          failing={placeholder ? undefined : failingLabel}
          moment={arcieMoment(con, modal, cliConnected, local, placeholder)}
          closed={con.phase === 'solved' || con.closed}
        />
      }
    >
      <div
        className="ar-row"
        data-am-bar
        style={{
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
          padding: 'clamp(12px,1.4vw,16px) clamp(20px,3vw,40px)',
          borderBottom: '1px solid rgba(255,106,61,.2)',
        }}
      >
        <div className="ar-row" style={{ gap: 16, flexWrap: 'wrap' }}>
          <Link href={`/arena/archive/${arenaCase.slug}`} className="ar-row" style={{ gap: 6, fontSize: 12, color: '#A3826E' }}>
            <ArrowLeftIcon />
            <span>Back to case file</span>
          </Link>
          <span aria-hidden="true" style={{ width: 1, height: 16, background: 'rgba(255,106,61,.25)' }} />
          <h1 style={{ fontSize: 14, fontWeight: 700, color: '#FFD4B0' }}>{arenaCase.title}</h1>
          <span
            className="ar-mono"
            style={{ fontSize: 9, fontWeight: 700, color: diffColor, background: `${diffColor}1F`, padding: '3px 9px', borderRadius: 4, textTransform: 'uppercase' }}
          >
            {arenaCase.difficulty}
          </span>
          {con.phase === 'solved' && !con.closed && (
            <span className="ar-tag ar-t-pass">
              CLOSED · +{paidLabel(points, taken)}
            </span>
          )}
        </div>
        <div className="ar-row" style={{ gap: 10, flexWrap: 'wrap' }}>
          {hints && (
            <button type="button" className="ar-hint-chip" aria-expanded={hintsOpen} onClick={() => setHintsOpen((o) => !o)}>
              ● ARCIE HINTS · {hintsLeft(hintQuery.state)}
            </button>
          )}
          {usesHosted && <HostedMeter minutesLeft={minutes} />}
          {local !== 'off' && (
            <span className={`ar-tag ${local === 'quiet' ? 'ar-t-wait' : 'ar-t-pass'}`}>
              {local === 'quiet' ? 'LOCAL · RECONNECTING' : 'LOCAL · NO LIMIT'}
            </span>
          )}
          <button type="button" className="ar-bs" style={{ minHeight: 34 }} onClick={run} disabled={busy}>
            {busy ? (
              <>
                <span className="ar-spin" aria-hidden="true" />
                Running
              </>
            ) : local !== 'off' ? (
              'Run locally'
            ) : (
              'Run'
            )}
          </button>
          <button type="button" className="ar-bp" style={{ minHeight: 34 }} onClick={runValidate} disabled={busy}>
            Validate
          </button>
          <span aria-hidden="true" style={{ width: 1, height: 20, background: 'rgba(255,106,61,.25)', margin: '0 4px' }} />
          <ArenaAccount />
        </div>
      </div>
      <EmailVerificationBanner arena />
      {local !== 'off' && <LocalStrip quiet={local === 'quiet'} num={num} />}

      <div
        className="ar-row"
        style={{ alignItems: 'stretch', gap: 20, flexWrap: 'wrap', padding: 'clamp(18px,2.4vw,26px) clamp(20px,3vw,40px)' }}
      >
        <ScenarioCard ws={ws} con={con} narrow={hintPanel} />

        <section className="ar-card" style={{ flex: hintPanel ? '2 1 460px' : '2 1 500px', minWidth: 'min(320px, 100%)', display: 'flex', flexDirection: 'column' }}>
          <div role="tablist" aria-label="Console views" className="ar-row" style={{ borderBottom: '1px solid rgba(255,106,61,.2)', padding: '0 6px', flexWrap: 'wrap' }}>
            {TABS.map((t) => {
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  id={`ar-tab-${t.id}`}
                  aria-selected={active}
                  aria-controls="ar-console-panel"
                  onClick={() => setTab(t.id)}
                  style={{
                    flex: '0 0 auto',
                    background: 'transparent',
                    border: 'none',
                    borderBottom: `2px solid ${active ? '#FF6A3D' : 'transparent'}`,
                    color: active ? '#FFD4B0' : '#A3826E',
                    fontWeight: active ? 700 : 600,
                    fontSize: 12,
                    padding: '12px 16px',
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                  }}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
          <div id="ar-console-panel" role="tabpanel" aria-labelledby={`ar-tab-${tab}`}>
            {tab === 'canvas' && <CanvasPanel ws={ws} con={con} />}
            {tab === 'code' && <CodePanel ws={ws} />}
            {tab === 'output' && <ConsoleOutput state={con} placeholder={placeholder} paid={paidLabel(points, taken)} onRunAgain={run} />}
          </div>
        </section>

        {hintPanel && (
          <ArcieHints
            points={points}
            taken={taken}
            state={hintQuery.state}
            onTake={() => setTaken((t) => t + 1)}
            onClose={() => setHintsOpen(false)}
          />
        )}
      </div>

      <div
        className="ar-row ar-mono"
        style={{ justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', padding: '10px clamp(20px,3vw,40px) 18px', fontSize: 10, color: '#6B4A38' }}
      >
        <span>
          SANDBOX: <span style={{ color: sandboxColor, fontWeight: 700 }}>{sandboxLabel}</span> · TEARS DOWN AFTER 15 MIN IDLE ·{' '}
          {ws.sandbox.resources} RESOURCES · {ws.sandbox.region}
        </span>
        {placeholder && <span>CASE FILE NO. {num} · FREE PLAN · HOSTED ALLOWANCE: CASES 01 AND 02</span>}
      </div>

      {toast && <HostedToast onClose={() => setToast(false)} />}
      {modal === 'solved' && (
        <SolvedCard
          arenaCase={arenaCase}
          runs={con.runs}
          validates={con.validates}
          activeSeconds={activeSeconds}
          next={next}
          hintsUsed={taken}
          onStay={() => setModal(null)}
        />
      )}
      {modal === 'used' && (
        <HostedLimitModal
          onClose={() => setModal(null)}
          onCli={() => {
            setCliConnected(false);
            setModal('cli');
          }}
        />
      )}
      {modal === 'cli' && (
        <CliModal
          caseNum={num}
          connected={cliConnected}
          onBack={() => setModal('used')}
          onDone={() => {
            setLocal('connected');
            setModal(null);
          }}
        />
      )}
    </ArenaFrame>
  );
}
