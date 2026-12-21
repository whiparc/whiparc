// What the console shows after Validate and Run: the phase, the check rows and
// the footer line under them. Pure, so it can be tested without a screen. The
// outcomes come from arenaSample.ts until the API sends results_json and the
// run socket sends stages.

import {
  BONUS,
  RUN_STAGES,
  SAMPLE_ATTEMPTS,
  SAMPLE_CHECKS,
  SAMPLE_RUN_DURATION,
  SAMPLE_RUNS_TODAY_CAP,
  type CheckDef,
  type StageDef,
} from './arenaSample';

export type Phase = 'start' | 'val_pass' | 'val_fail' | 'running' | 'run_fail' | 'solved' | 'run_error';

/** Latest known result of one check. */
export type Result = 'pending' | 'pass' | 'fail';

/** What the last Validate meant, for Arcie and for the output heading. */
export type ValidateNote = 'pass' | 'fail' | 'again' | 'many' | 'fixed';

/** From this many failed checks in one Validate he says the "lot of red" line. */
export const MANY_FAILED = 3;

export interface ConsoleState {
  phase: Phase;
  /** The checks the latest Validate failed, and how many Validates in a row failed. */
  failed: string[];
  failStreak: number;
  note: ValidateNote | null;
  validates: number;
  runs: number;
  results: Record<string, Result>;
  /** The case was closed before this visit: a Run is practice and pays nothing. */
  closed: boolean;
}

export function startState(closed = false): ConsoleState {
  return {
    phase: 'start',
    failed: [],
    failStreak: 0,
    note: null,
    validates: 0,
    runs: 0,
    results: Object.fromEntries(SAMPLE_CHECKS.map((c) => [c.id, 'pending' as Result])),
    closed,
  };
}

const statics = SAMPLE_CHECKS.filter((c) => !c.live);

/** Run Validate: the static checks are answered, the live ones wait for Run. */
export function validate(s: ConsoleState): ConsoleState {
  const attempt = s.validates + 1;
  const fails = !isClosed(s) && SAMPLE_ATTEMPTS.validateFailsOn.includes(attempt);
  const results = { ...s.results };
  for (const c of statics) results[c.id] = c.id === 'sg' && fails ? 'fail' : 'pass';
  const failed = statics.filter((c) => results[c.id] === 'fail').map((c) => c.id);
  return {
    ...s,
    closed: isClosed(s),
    validates: attempt,
    results,
    phase: fails ? 'val_fail' : 'val_pass',
    failed,
    failStreak: fails ? s.failStreak + 1 : 0,
    note: validateNote(s.failed, failed),
  };
}

/**
 * What a Validate means next to the one before it: a fail, the same check
 * failing again, a lot of checks failing, a pass that fixes a fail, or a pass.
 */
export function validateNote(before: string[], now: string[]): ValidateNote {
  if (now.length >= MANY_FAILED) return 'many';
  if (now.length === 0) return before.length > 0 ? 'fixed' : 'pass';
  return now.some((id) => before.includes(id)) ? 'again' : 'fail';
}

/** "2ND", "3RD", "4TH": the try the heading names once Validate has failed twice in a row. */
export function ordinal(n: number): string {
  const tail = n % 100;
  if (tail >= 11 && tail <= 13) return `${n}TH`;
  return `${n}${['TH', 'ST', 'ND', 'RD'][n % 10 < 4 ? n % 10 : 0]}`;
}

/** Closed before this visit, or just now: a further Run is practice. */
export function isClosed(s: ConsoleState): boolean {
  return s.closed || s.phase === 'solved';
}

export function beginRun(s: ConsoleState): ConsoleState {
  return { ...s, runs: s.runs + 1, phase: 'running', closed: isClosed(s) };
}

/** Whether the next Run would not start (sample: ?run=error on the URL). */
export function runWillNotStart(attemptNumber: number): boolean {
  return SAMPLE_ATTEMPTS.runStartFailsOn.includes(attemptNumber);
}

/** A Run that could not start leaves the checks as they were and uses no hosted time. */
export function runStartFailed(s: ConsoleState): ConsoleState {
  return { ...s, phase: 'run_error' };
}

/** The Run finished. A failing security group fails it too, as the design says. */
export function finishRun(s: ConsoleState): ConsoleState {
  const sgFailing = s.results.sg === 'fail';
  const fails = !s.closed && SAMPLE_ATTEMPTS.runFailsOn.includes(s.runs);
  const results = { ...s.results };
  for (const c of SAMPLE_CHECKS) {
    if (c.id === 'sg') results[c.id] = sgFailing ? 'fail' : 'pass';
    else if (c.live) results[c.id] = fails || sgFailing ? 'fail' : 'pass';
    else results[c.id] = 'pass';
  }
  const allPass = Object.values(results).every((r) => r === 'pass');
  return { ...s, results, phase: allPass ? 'solved' : 'run_fail' };
}

export function passedChecks(s: ConsoleState): number {
  return SAMPLE_CHECKS.filter((c) => s.results[c.id] === 'pass').length;
}

/** The scenario card's acceptance criteria: pass, fail, running or still to check. */
export type CriterionState = 'pending' | 'pass' | 'fail' | 'running';

export function criterionStates(s: ConsoleState): CriterionState[] {
  return SAMPLE_CHECKS.map((c) => {
    if (s.phase === 'running' && c.live) return 'running';
    return s.results[c.id];
  });
}

export type RowStatus = 'pass' | 'fail' | 'onrun' | 'waiting';

export interface CheckRow {
  def: CheckDef;
  status: RowStatus;
  detail: string;
}

/** The rows of the Validation output tab, check by check. */
export function checkRows(s: ConsoleState): CheckRow[] {
  const showAll = s.phase === 'run_fail' || s.phase === 'solved' || s.phase === 'running';
  const defs = s.phase === 'val_pass' || s.phase === 'val_fail' || showAll ? SAMPLE_CHECKS : [];
  return defs.map((def) => {
    const r = s.results[def.id];
    if (def.live && s.phase === 'running') return { def, status: 'waiting', detail: 'Waiting for apply to finish' };
    if (def.live && (s.phase === 'val_pass' || s.phase === 'val_fail')) return { def, status: 'onrun', detail: def.pendingDetail };
    if (r === 'fail') return { def, status: 'fail', detail: def.failDetail };
    return { def, status: 'pass', detail: def.passDetail };
  });
}

export interface Footer {
  tone: 'pass' | 'fail' | 'wait';
  headline: string;
  note: string;
}

const SAME_RULE_NOTE = 'Same rule, same result. Rule 2 on the security group still allows 0.0.0.0/0 on port 22.';

export function footerFor(s: ConsoleState): Footer | null {
  const total = SAMPLE_CHECKS.length;
  switch (s.phase) {
    case 'val_pass':
      if (s.note === 'fixed') {
        return {
          tone: 'pass',
          headline: `${statics.length} of ${statics.length} static checks pass · fixed since the last Validate`,
          note: 'One live check is left. Run the case to check it and close the file.',
        };
      }
      return {
        tone: 'pass',
        headline: `${statics.length} of ${statics.length} static checks pass`,
        note: 'One live check is left. Run the case to check it and close the file. Validate never earns points.',
      };
    case 'val_fail': {
      const ok = statics.filter((c) => s.results[c.id] === 'pass').length;
      if (s.note === 'again') {
        return {
          tone: 'fail',
          headline: `Still ${ok} of ${statics.length} static checks pass`,
          note: SAME_RULE_NOTE,
        };
      }
      return {
        tone: 'fail',
        headline: `${ok} of ${statics.length} static checks pass`,
        note: 'Fix the security group on the canvas, then Validate again. Run still works, but it will fail the same check.',
      };
    }
    case 'run_fail':
      return {
        tone: 'fail',
        headline: `${passedChecks(s)} of ${total} checks pass`,
        note: 'No points yet. Fix the health check path and Run again. The sandbox stays up for 15 minutes.',
      };
    case 'solved':
      return s.closed
        ? {
            tone: 'pass',
            headline: `${total} of ${total} checks pass · already closed`,
            note: 'You closed this case on {date} for {points} points. Replays earn no new points.',
          }
        : {
            tone: 'pass',
            headline: `${total} of ${total} checks pass · case closed · +${BONUS.solveHard} points`,
            note: 'Points are paid once per case. Replays are for practice.',
          };
    default:
      return null;
  }
}

/** The small heading above the rows, and what sits on its right. */
export function outputHeading(s: ConsoleState): { kick: string; sub: string; live?: boolean } {
  switch (s.phase) {
    case 'start':
      return { kick: 'VALIDATION OUTPUT', sub: 'NOTHING CHECKED YET' };
    case 'val_fail':
      return {
        kick: s.failStreak >= 2 ? `VALIDATE · STATIC CHECKS · ${ordinal(s.failStreak)} TRY` : 'VALIDATE · STATIC CHECKS',
        sub: '0.3 S · NO SANDBOX USED',
      };
    case 'val_pass':
      return { kick: 'VALIDATE · STATIC CHECKS', sub: '0.4 S · NO SANDBOX USED' };
    case 'running':
      return { kick: `RUN ${s.runs} · LIVE SANDBOX`, sub: '● LIVE', live: true };
    case 'run_fail':
      return { kick: `RUN ${s.runs} · LIVE SANDBOX`, sub: `FINISHED IN ${SAMPLE_RUN_DURATION.fail}` };
    case 'solved':
      return { kick: `RUN ${s.runs} · LIVE SANDBOX`, sub: `FINISHED IN ${SAMPLE_RUN_DURATION.pass}` };
    case 'run_error':
      return { kick: `RUN ${s.runs} · LIVE SANDBOX`, sub: `STOPPED AFTER ${SAMPLE_RUN_DURATION.startFailed}` };
  }
}

/** Where each stage stands while a Run is going (the sample holds on APPLY until it finishes). */
export type StageState = 'done' | 'active' | 'next';

export const STAGE_STATES: StageState[] = ['done', 'done', 'active', 'next'];

export function stageDetail(stage: StageDef, runN: number): string {
  return stage.detail.replace('{n}', String(runN)).replace('{cap}', String(SAMPLE_RUNS_TODAY_CAP));
}

export { RUN_STAGES };

/** The hosted-time caption of the Run button's label in each mode. */
export function mmss(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
