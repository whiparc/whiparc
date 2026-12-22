// What Arcie's hint panel says for how many hints have been taken. Pure, so it
// can be tested without a screen. The hints themselves are sample data.

import { HINTS, HINT_LEVELS, type HintLevel } from './arenaSample';

/** The states the sample can show, set with ?hint= on the console. */
export type HintState = 'normal' | 'out' | 'free' | 'offline';

export interface HintQuery {
  /** Any ?hint= value opens the panel. */
  open: boolean;
  state: HintState;
}

export function readHintQuery(search: string): HintQuery {
  const value = new URLSearchParams(search).get('hint');
  const state: HintState = value === 'out' || value === 'free' || value === 'offline' ? value : 'normal';
  return { open: value !== null, state };
}

/** "[HINTS] LEFT", "0 LEFT" or "PRO ONLY". */
export function hintsLeft(state: HintState): string {
  if (state === 'free') return 'PRO ONLY';
  return `${state === 'out' ? '0' : HINTS.dailyLimit} LEFT`;
}

/** The next hint to take, if there is one. */
export function nextHint(taken: number): HintLevel | undefined {
  return HINT_LEVELS[taken];
}

/** What the case still pays: "500", or "500 − [COST 1]". */
export function casePays(points: number, taken: number): string {
  return [String(points), ...HINT_LEVELS.slice(0, taken).map((h) => h.cost)].join(' − ');
}

/** The same, bracketed once something has come off it: "[500 − COST 1]". */
export function paidLabel(points: number, taken: number): string {
  if (taken === 0) return String(points);
  const costs = HINT_LEVELS.slice(0, taken).map((h) => h.cost.replace(/[[\]]/g, ''));
  return `[${[String(points), ...costs].join(' − ')}]`;
}

/** "500 for the case, minus [COST 1] for one nudge." */
export function paidNote(points: number, taken: number): string {
  const parts = HINT_LEVELS.slice(0, taken).map((h) => `${h.cost} for one ${h.name.toLowerCase()}`);
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0];
  return `${points} for the case, minus ${list}.`;
}

export function asksForTheAnswer(question: string): boolean {
  const q = question.toLowerCase();
  return HINTS.answerWords.some((word) => q.includes(word));
}

export interface Reply {
  label: string;
  text: string;
  /** The question costs a hint, so ask before showing it. */
  confirm: boolean;
}

/** Arcie's answer to a typed question. Asking for the answer costs nothing. */
export function replyTo(question: string, taken: number): Reply {
  const next = nextHint(taken);
  if (asksForTheAnswer(question) || !next) return { label: 'NO ANSWERS', text: HINTS.refusal, confirm: false };
  return {
    label: 'ABOUT THAT',
    text: `Fair question. That one counts as a ${next.name.toLowerCase()}. Say yes below and I’ll answer it.`,
    confirm: true,
  };
}
