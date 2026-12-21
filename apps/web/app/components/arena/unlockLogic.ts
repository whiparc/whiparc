// Case unlocked: the Archive remembers the statuses it last showed, so the
// moment plays once per unlock. This is a proposal in the design: the server
// only reports statuses (GET /api/arena/cases), the web app notices the change.

import type { CaseStatus } from './arenaData';

export type StatusMap = Record<string, CaseStatus>;

export interface Unlock {
  /** The case that was just closed. */
  closed: string;
  /** The case that just opened. */
  opened: string;
}

/**
 * Compares the statuses last shown with the current ones. A case that was
 * `current` and is now `solved`, while the next one went from `locked` to
 * `current`, is an unlock. Returns undefined when nothing changed, and on a
 * first visit (no `before`).
 */
export function findUnlock(before: StatusMap | null, now: StatusMap, order: string[]): Unlock | undefined {
  if (!before) return undefined;
  for (let i = 0; i < order.length - 1; i++) {
    const slug = order[i];
    const next = order[i + 1];
    if (before[slug] !== 'solved' && now[slug] === 'solved' && before[next] === 'locked' && now[next] === 'current') {
      return { closed: slug, opened: next };
    }
  }
  // The last case closing has no next case to open.
  return undefined;
}

/** Whether the last case just closed, with nothing left to open. */
export function closedLast(before: StatusMap | null, now: StatusMap, order: string[]): boolean {
  if (!before || order.length === 0) return false;
  const last = order[order.length - 1];
  return before[last] !== 'solved' && now[last] === 'solved';
}

export const STATUS_KEY = 'whiparc-arena-archive-statuses';

export function readStatuses(storage: Pick<Storage, 'getItem'>, key = STATUS_KEY): StatusMap | null {
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as StatusMap) : null;
  } catch {
    return null;
  }
}

export function writeStatuses(storage: Pick<Storage, 'setItem'>, map: StatusMap, key = STATUS_KEY): void {
  try {
    storage.setItem(key, JSON.stringify(map));
  } catch {
    // Storage can be full or blocked; the moment simply will not repeat or play.
  }
}

/** The phases of the animation, in order. */
export type UnlockPhase = 'closing' | 'unsealing' | 'ready';

export const UNLOCK_TIMING = { closing: 0, unsealing: 1800, ready: 3600 };
