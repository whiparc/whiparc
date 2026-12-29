'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuthStore } from '../../store/useAuthStore';
import EmailVerificationBanner from '../EmailVerificationBanner';
import type { ApiError } from '../../lib/apiFetch';
import { ArenaAccount } from './ArenaAccount';
import { ArenaCanvas } from './ArenaCanvas';
import { ArenaFrame } from './ArenaFrame';
import { useArenaMe } from './arenaApi';
import {
  followRun,
  resetAttempt,
  runAttempt,
  saveCanvas,
  startAttempt,
  takeHint,
  validateAttempt,
  type Canvas,
  type CheckOutcome,
  type CheckReport,
  type ConsoleData,
  type HintLevelId,
  type HintState,
  type RunResult,
} from './arenaClient';
import { DIFFICULTY_COLOR, caseNumber, type Difficulty } from './arenaData';
import { ArrowLeftIcon, CheckIcon, Line } from './icons';
import { ProgressRing } from './ProgressRing';
import { ConsoleArcie } from './screenGuides';
import './arenaScreens.css';
import './arenaConsole.css';

/** Canvas changes are saved this long after the last one. */
export const AUTOSAVE_MS = 1500;

type Tab = 'canvas' | 'code' | 'output';

interface RunView {
  stage: string;
  detail: string;
  lines: string[];
  result: RunResult | null;
}

const STAGES = ['queued', 'plan', 'apply', 'live'];

const HINT_NAMES: Array<{ id: HintLevelId; name: string; about: string }> = [
  { id: 'nudge', name: 'NUDGE', about: 'Where to look' },
  { id: 'pointer', name: 'POINTER', about: 'Which resource and which setting' },
  { id: 'walkthrough', name: 'WALKTHROUGH', about: 'What is wrong and why. Never the fix' },
];

/** What a refusal means for the player. */
function sentence(error: ApiError): string {
  return error.serverMessage || error.message;
}

function CheckLine({ check }: { check: CheckOutcome }) {
  const tag = { pass: ['ar-t-pass', 'PASS'], fail: ['ar-t-fail', 'FAIL'], pending: ['ar-t-mute', 'ON RUN'] }[check.status];
  return (
    <li className="ar-chk" data-status={check.status}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="ar-row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <span className="ar-chk-tt">{check.label}</span>
          <span className="ar-tag ar-t-kind">{check.kind}</span>
        </div>
        {check.detail && <div className="ar-chk-dd">{check.detail}</div>}
      </div>
      <span className={`ar-tag ${tag[0]}`}>{tag[1]}</span>
    </li>
  );
}

function Output({ report, run, running }: { report: CheckReport | null; run: RunView | null; running: boolean }) {
  const result = run?.result;
  return (
    <div style={{ padding: '4px 0 0' }}>
      {!report && !run && (
        <p className="ar-note" style={{ margin: 0, padding: '14px 16px 18px' }}>
          Validate checks your design in under a second, with no sandbox. Run builds it in the sandbox and checks what really
          came up. Only a passing Run closes the case.
        </p>
      )}
      {run && running && (
        <div style={{ padding: '12px 16px' }}>
          <ol aria-label="Run stages" className="ar-row" style={{ listStyle: 'none', margin: 0, padding: 0, gap: 8, flexWrap: 'wrap' }}>
            {STAGES.map((s) => (
              <li
                key={s}
                aria-current={run.stage === s ? 'step' : undefined}
                className={`ar-tag ${run.stage === s ? 'ar-t-wait' : STAGES.indexOf(s) < STAGES.indexOf(run.stage) ? 'ar-t-pass' : 'ar-t-mute'}`}
              >
                {s.toUpperCase()}
              </li>
            ))}
          </ol>
          <p className="ar-note" role="status">
            {run.detail}
          </p>
        </div>
      )}
      {run && run.lines.length > 0 && (
        <div className="ar-term ar-runlog" role="log" aria-label="Run log" style={{ margin: '0 16px 12px' }}>
          {run.lines.map((l, i) => (
            <div key={i}>{l}</div>
          ))}
        </div>
      )}
      {report && (
        <>
          <div className="ar-row" style={{ justifyContent: 'space-between', padding: '10px 16px' }}>
            <span className="ar-kick">{report.mode === 'run' ? 'RUN CHECKS' : 'VALIDATE'}</span>
            <span className="ar-lab">
              {report.passed} OF {report.total} PASS
            </span>
          </div>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }} aria-label="Checks">
            {report.results.map((r) => (
              <CheckLine key={r.id} check={r} />
            ))}
          </ul>
        </>
      )}
      {result && (
        <div style={{ padding: '14px 16px 18px' }} role="status">
          <div className="ar-mono" style={{ fontSize: 12, fontWeight: 700, color: result.status === 'passed' ? '#22C55E' : '#F87171' }}>
            {result.status === 'passed'
              ? `CASE CLOSED · +${result.points_gained ?? 0} points`
              : result.status === 'failed'
                ? 'NOT YET'
                : 'THE RUN COULD NOT FINISH'}
          </div>
          {result.message && <p className="ar-note">{result.message}</p>}
        </div>
      )}
    </div>
  );
}

function Hints({
  hints,
  points,
  onTake,
  error,
}: {
  hints: HintState;
  points: number;
  onTake: (level: HintLevelId) => void;
  error: string;
}) {
  const [confirming, setConfirming] = useState(false);
  const next = HINT_NAMES[hints.taken.length];
  const cost = hints.costs[hints.taken.length] ?? 0;
  const pays = points - hints.taken.reduce((sum, h) => sum + h.cost, 0);
  return (
    <aside className="ar-card" aria-label="Arcie hints" style={{ flex: '1 1 260px', minWidth: 'min(260px, 100%)', padding: 16 }}>
      <div className="ar-kick">ASK ARCIE · CASE PAYS {Math.max(0, pays)}</div>
      {hints.taken.map((h) => (
        <p key={h.level} className="ar-note">
          <b className="ar-mono">{h.level.toUpperCase()}: </b>
          {h.text}
        </p>
      ))}
      {error && (
        <p className="ar-note" role="alert" style={{ color: '#F87171' }}>
          {error}
        </p>
      )}
      {!next && <p className="ar-note">That was the last hint on this case. The rest is you.</p>}
      {next && !confirming && (
        <button type="button" className="ar-ba" onClick={() => (cost > 0 ? setConfirming(true) : onTake(next.id))}>
          {next.name}: {next.about}
        </button>
      )}
      {next && confirming && (
        <div className="ar-row" style={{ gap: 8, flexWrap: 'wrap' }} role="group" aria-label="Spend points on a hint">
          <span className="ar-note">Spend {cost} points of this case?</span>
          <button
            type="button"
            className="ar-ba"
            onClick={() => {
              setConfirming(false);
              onTake(next.id);
            }}
          >
            Yes, show it
          </button>
          <button type="button" className="ar-bs" onClick={() => setConfirming(false)}>
            Not yet
          </button>
        </div>
      )}
    </aside>
  );
}

/** The refusals a bigger plan lifts. Only these point at the plans. */
const PLAN_LIMITS = ['PLAN_REQUIRED', 'HOSTED_TIME_USED', 'RUN_LIMIT'];

interface ConsoleProps {
  slug: string;
  /** Called when a Run of this console passes, for the story world's win scene. */
  onPassed?: (result: RunResult) => void;
}

function Console({ token, slug, onPassed }: ConsoleProps & { token: string }) {
  const [data, setData] = useState<ConsoleData | null>(null);
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [canvas, setCanvas] = useState<Canvas>({ nodes: [], edges: [] });
  const [terraform, setTerraform] = useState({ text: '', problem: '' });
  const [report, setReport] = useState<CheckReport | null>(null);
  const [run, setRun] = useState<RunView | null>(null);
  const [running, setRunning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>('canvas');
  const [notice, setNotice] = useState<ApiError | null>(null);
  // A passing run closes the attempt: the server takes nothing more for it.
  const [finished, setFinished] = useState(false);
  // It can also be closed elsewhere, by a pass from the terminal or another tab,
  // which this screen only learns from a refusal.
  const refused = useCallback((error: ApiError) => {
    setNotice(error);
    if (error.code === 'ATTEMPT_CLOSED') setFinished(true);
  }, []);
  const [hintError, setHintError] = useState('');
  const [hintsOpen, setHintsOpen] = useState(false);
  const [save, setSave] = useState<'saved' | 'saving' | 'unsaved'>('saved');
  const reloadMe = useArenaMe((s) => s.load);

  // The canvas being edited and the version the server has, for saves that
  // finish after the screen has moved on.
  const latest = useRef(canvas);
  const version = useRef(1);
  const dirty = useRef(false);
  const saving = useRef<Promise<boolean>>(Promise.resolve(true));
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const unfollow = useRef<(() => void) | undefined>(undefined);
  const attemptId = useRef('');

  const show = useCallback((d: ConsoleData) => {
    setData(d);
    setCanvas(d.attempt.canvas);
    setTerraform({ text: d.terraform, problem: d.terraform_error ?? '' });
    setReport(d.last_result);
    latest.current = d.attempt.canvas;
    version.current = d.attempt.canvas_version;
    attemptId.current = d.attempt.id;
    dirty.current = false;
    setFinished(false);
    setSave('saved');
  }, []);

  const load = useCallback(async () => {
    const res = await startAttempt(token, slug);
    if (res.ok) {
      setLoadError(null);
      show(res.data);
    } else {
      setLoadError(res.error);
    }
  }, [token, slug, show]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading from the server
    void load();
    return () => {
      clearTimeout(timer.current);
      unfollow.current?.();
    };
  }, [load]);

  /** Saves until the server has what is on screen. False if it would not take it. */
  const flush = useCallback(async (): Promise<boolean> => {
    clearTimeout(timer.current);
    saving.current = saving.current.then(async () => {
      while (dirty.current) {
        dirty.current = false;
        setSave('saving');
        const res = await saveCanvas(token, attemptId.current, latest.current, version.current);
        if (!res.ok) {
          setSave('unsaved');
          refused(res.error);
          if (res.error.code === 'CANVAS_CONFLICT') await load();
          else dirty.current = true;
          return false;
        }
        version.current = res.data.canvas_version;
        setTerraform({ text: res.data.terraform, problem: res.data.terraform_error ?? '' });
      }
      setSave('saved');
      return true;
    });
    return saving.current;
  }, [token, load, refused]);

  function change(next: Canvas) {
    latest.current = next;
    dirty.current = true;
    setCanvas(next);
    setSave('unsaved');
    setNotice(null);
    setReport(null);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), AUTOSAVE_MS);
  }

  async function validate() {
    setBusy(true);
    setTab('output');
    setRun(null);
    if (await flush()) {
      const res = await validateAttempt(token, attemptId.current, version.current);
      if (res.ok) {
        setReport(res.data.result);
        setData((d) => d && { ...d, attempt: { ...d.attempt, validates: res.data.validates } });
      } else {
        refused(res.error);
      }
    }
    setBusy(false);
  }

  async function start() {
    setBusy(true);
    setNotice(null);
    setTab('output');
    if (!(await flush())) {
      setBusy(false);
      return;
    }
    const res = await runAttempt(token, attemptId.current, version.current);
    setBusy(false);
    let runId = res.ok ? res.data.run_id : '';
    if (!res.ok) {
      // A run already going is followed, not refused.
      const going = res.error.code === 'RUN_IN_PROGRESS' ? res.error.details?.run_id : undefined;
      if (typeof going !== 'string') {
        refused(res.error);
        return;
      }
      runId = going;
    }
    setRunning(true);
    setReport(null);
    setRun({ stage: 'queued', detail: '', lines: [], result: null });
    const checks: CheckOutcome[] = [];
    unfollow.current?.();
    unfollow.current = followRun(token, runId, (e) => {
      if (e.type === 'stage') setRun((r) => r && { ...r, stage: e.data.stage, detail: e.data.detail });
      if (e.type === 'log') setRun((r) => r && { ...r, lines: [...r.lines, ...e.data.lines].slice(-200) });
      if (e.type === 'check') {
        checks.push(e.data);
        setReport({
          mode: 'run',
          canvas_version: version.current,
          passed: checks.filter((c) => c.status === 'pass').length,
          total: checks.length,
          results: [...checks],
        });
      }
      if (e.type === 'result') {
        setRun((r) => r && { ...r, result: e.data });
        setRunning(false);
        if (e.data.status === 'passed') {
          setData((d) => d && { ...d, closed: true });
          setFinished(true);
          onPassed?.(e.data);
        }
        void reloadMe(token);
      }
    });
  }

  async function reset() {
    clearTimeout(timer.current);
    dirty.current = false;
    await saving.current;
    // A finished attempt cannot be reset, so this starts the next one.
    if (finished) {
      setRun(null);
      setNotice(null);
      await load();
      return;
    }
    const res = await resetAttempt(token, attemptId.current);
    if (res.ok) {
      show(res.data);
      setRun(null);
      setNotice(null);
    } else {
      refused(res.error);
    }
  }

  async function hint(level: HintLevelId) {
    const res = await takeHint(token, attemptId.current, level);
    if (res.ok) {
      setHintError('');
      setData((d) => d && { ...d, hints: res.data });
    } else {
      setHintError(sentence(res.error));
    }
  }

  if (!data) {
    return (
      <ArenaFrame unit="HANDLER UNIT · WD-03">
        <div style={{ padding: 'clamp(24px,4vw,48px)' }}>
          {loadError ? (
            <div role="alert">
              <p style={{ color: '#FFD4B0' }}>{sentence(loadError)}</p>
              <div className="ar-row" style={{ gap: 12 }}>
                <button type="button" className="ar-bs" onClick={() => void load()}>
                  Try again
                </button>
                <Link href="/arena/archive" className="ar-ba">
                  Open the Archive
                </Link>
              </div>
            </div>
          ) : (
            <p className="ar-note" role="status">
              Opening the console…
            </p>
          )}
        </div>
      </ArenaFrame>
    );
  }

  const c = data.case;
  const result = run?.result ?? null;
  const byId = new Map(report?.results.map((r) => [r.id, r.status]));
  const passed = data.checks.filter((check) => byId.get(check.id) === 'pass').length;
  const difficulty = (c.difficulty.charAt(0).toUpperCase() + c.difficulty.slice(1).toLowerCase()) as Difficulty;
  const color = DIFFICULTY_COLOR[difficulty] ?? '#F59E0B';
  const moment = running
    ? 'running'
    : result
      ? result.status === 'passed'
        ? 'passed'
        : result.status === 'error'
          ? 'error'
          : 'checks'
      : report
        ? report.results.some((r) => r.status === 'fail')
          ? 'valFail'
          : 'valPass'
        : undefined;

  return (
    <ArenaFrame
      unit="HANDLER UNIT · WD-03"
      meta={`CASE FILE NO. ${caseNumber(c.num)}`}
      guide={<ConsoleArcie passed={passed} total={data.checks.length} moment={moment} closed={data.closed} caseSlug={c.slug} />}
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
          <Link href={`/arena/archive/${c.slug}`} className="ar-row" style={{ gap: 6, fontSize: 12, color: '#A3826E' }}>
            <ArrowLeftIcon />
            <span>Back to case file</span>
          </Link>
          <h1 style={{ fontSize: 14, fontWeight: 700, color: '#FFD4B0' }}>{c.title}</h1>
          <span className="ar-mono" style={{ fontSize: 9, fontWeight: 700, color, background: `${color}1F`, padding: '3px 9px', borderRadius: 4 }}>
            {difficulty.toUpperCase()}
          </span>
          {data.closed && <span className="ar-tag ar-t-pass">CLOSED</span>}
        </div>
        <div className="ar-row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <span className="ar-mono ar-lab" role="status">
            {save === 'saved' ? 'SAVED' : save === 'saving' ? 'SAVING…' : 'NOT SAVED YET'}
          </span>
          {data.hints.costs.length > 0 && (
            <button type="button" className="ar-hint-chip" aria-expanded={hintsOpen} onClick={() => setHintsOpen((o) => !o)}>
              ● ARCIE HINTS
            </button>
          )}
          <button type="button" className="ar-bs" style={{ minHeight: 34 }} onClick={() => void reset()} disabled={busy || running}>
            Reset
          </button>
          <button type="button" className="ar-bs" style={{ minHeight: 34 }} onClick={() => void start()} disabled={busy || running || finished}>
            {running ? 'Running' : 'Run'}
          </button>
          <button type="button" className="ar-bp" style={{ minHeight: 34 }} onClick={() => void validate()} disabled={busy || running || finished}>
            Validate
          </button>
          <ArenaAccount />
        </div>
      </div>
      <EmailVerificationBanner arena />
      {notice && (
        <div role="alert" className="ar-note" style={{ padding: '10px clamp(20px,3vw,40px)', color: '#FFB08A' }}>
          {sentence(notice)} {PLAN_LIMITS.includes(notice.code ?? '') && <Link href="/arena/plans">Plans</Link>}
        </div>
      )}

      <div
        className="ar-row"
        style={{ alignItems: 'stretch', gap: 20, flexWrap: 'wrap', padding: 'clamp(18px,2.4vw,26px) clamp(20px,3vw,40px)' }}
      >
        <section className="ar-card" style={{ flex: '1 1 260px', minWidth: 'min(260px, 100%)', padding: 20 }} aria-label="Scenario">
          <div className="ar-row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
            <span className="ar-kick">SCENARIO</span>
            <ProgressRing
              done={passed}
              total={data.checks.length}
              size={34}
              stroke={10}
              color={passed === data.checks.length ? '#22C55E' : '#F59E0B'}
              fontSize={8}
              label={`${passed}/${data.checks.length}`}
            />
          </div>
          <p style={{ fontSize: 12.5, lineHeight: 1.6, color: '#C98A64', margin: '0 0 16px' }}>{c.scenario}</p>
          <span className="ar-kick">ACCEPTANCE CRITERIA</span>
          <ul style={{ listStyle: 'none', margin: '10px 0 16px', padding: 0 }}>
            {data.checks.map((check) => (
              <li key={check.id} className="ar-row" style={{ gap: 8, padding: '5px 0' }}>
                {byId.get(check.id) === 'pass' ? (
                  <CheckIcon size={13} color="#22C55E" width={2.5} />
                ) : byId.get(check.id) === 'fail' ? (
                  <Line d="M18 6L6 18M6 6l12 12" size={13} color="#F87171" width={2.5} />
                ) : (
                  <Line d="M12 12h.01" size={13} color="#8A6450" width={3} />
                )}
                <span style={{ fontSize: 11.5, color: '#C98A64' }}>
                  {check.label}
                  <span className="ar-sr-only">
                    {byId.get(check.id) === 'pass' ? ' (met)' : byId.get(check.id) === 'fail' ? ' (not met)' : ' (not checked yet)'}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          <span className="ar-kick">INCIDENT LOG</span>
          <div className="ar-term" style={{ marginTop: 8 }}>
            {c.incident_log?.map((l) => (
              <div key={l.text} style={l.error ? { color: '#EF4444' } : undefined}>
                {l.text}
              </div>
            ))}
          </div>
        </section>

        <section className="ar-card" style={{ flex: '3 1 520px', minWidth: 'min(320px, 100%)' }}>
          <div role="tablist" aria-label="Console views" className="ar-row" style={{ borderBottom: '1px solid rgba(255,106,61,.2)', padding: '0 6px', flexWrap: 'wrap' }}>
            {(
              [
                ['canvas', 'Canvas'],
                ['code', 'Terraform'],
                ['output', 'Validation output'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                id={`ar-tab-${id}`}
                aria-selected={tab === id}
                aria-controls="ar-console-panel"
                onClick={() => setTab(id)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  borderBottom: `2px solid ${tab === id ? '#FF6A3D' : 'transparent'}`,
                  color: tab === id ? '#FFD4B0' : '#A3826E',
                  fontWeight: tab === id ? 700 : 600,
                  fontSize: 12,
                  padding: '12px 16px',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <div id="ar-console-panel" role="tabpanel" aria-labelledby={`ar-tab-${tab}`}>
            {tab === 'canvas' && (
              <ArenaCanvas
                canvas={canvas}
                locked={data.rules.locked_nodes ?? []}
                allowed={data.rules.allowed_node_types ?? []}
                disabled={running || finished}
                onChange={change}
              />
            )}
            {tab === 'code' && (
              <pre className="ar-mono ar-tfcode">
                {terraform.problem ? `# ${terraform.problem}` : `# read only: change the design on the canvas\n\n${terraform.text}`}
              </pre>
            )}
            {tab === 'output' && <Output report={report} run={run} running={running} />}
          </div>
        </section>

        {hintsOpen && <Hints hints={data.hints} points={c.points} onTake={(l) => void hint(l)} error={hintError} />}
      </div>

      {result?.status === 'passed' && (
        <div style={{ padding: '0 clamp(20px,3vw,40px) 20px' }}>
          <div className="ar-amber-card ar-row" style={{ gap: 16, padding: 16, flexWrap: 'wrap' }} role="status">
            <b className="ar-mono" style={{ color: '#22C55E' }}>
              CLOSED · +{result.points_gained ?? 0}
            </b>
            {result.season_points && (
              <span className="ar-note">
                Season total {result.season_points.before} → {result.season_points.after}
              </span>
            )}
            {result.rank?.after != null && <span className="ar-note">Rank #{result.rank.after}</span>}
            {!!result.streak && <span className="ar-note">{result.streak} day streak</span>}
            {result.unlocked && (
              <Link href={`/arena/archive/${result.unlocked.slug}`} className="ar-ba">
                Case File {caseNumber(result.unlocked.num)} unsealed: {result.unlocked.title}
              </Link>
            )}
            <Link href="/arena/archive" className="ar-bs">
              Open the Archive
            </Link>
            <span className="ar-note">Reset starts this case again.</span>
          </div>
        </div>
      )}
    </ArenaFrame>
  );
}

/** The console of one case, for the signed-in player. */
export function ArenaConsole({ slug, onPassed }: ConsoleProps) {
  const token = useAuthStore((s) => s.token);
  if (!token) return <ArenaFrame unit="HANDLER UNIT · WD-03">{null}</ArenaFrame>;
  return <Console key={slug} token={token} slug={slug} onPassed={onPassed} />;
}
