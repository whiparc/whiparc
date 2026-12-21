// The handle form's rules. The server owns them (apps/api/arena_profile.go):
// the checks here only tick the three rules while someone types. A save is
// always decided by the server, and its sentence is shown word for word.

export const HANDLE_PATTERN = /^[A-Za-z][A-Za-z0-9_]{2,19}$/;
export const HANDLE_MAX = 20;
export const HANDLE_MIN = 3;

export type RuleState = 'todo' | 'ok' | 'bad';

export interface HandleRule {
  id: 'length' | 'chars' | 'start';
  label: string;
  state: RuleState;
}

/** The three rules, ticked for what has been typed so far. */
export function handleRules(value: string): HandleRule[] {
  const empty = value.length === 0;
  const state = (ok: boolean): RuleState => (empty ? 'todo' : ok ? 'ok' : 'bad');
  return [
    { id: 'length', label: '3 to 20 characters', state: state(value.length >= HANDLE_MIN && value.length <= HANDLE_MAX) },
    { id: 'chars', label: 'Letters, digits and underscores', state: state(/^[A-Za-z0-9_]*$/.test(value)) },
    { id: 'start', label: 'Starts with a letter', state: state(/^[A-Za-z]/.test(value)) },
  ];
}

/** Whether a handle passes the three rules (the server may still refuse it). */
export function handleLooksValid(value: string): boolean {
  return HANDLE_PATTERN.test(value);
}

export function handleInitials(handle: string | null | undefined, fallback = '?'): string {
  if (!handle) return fallback;
  return handle.slice(0, 2).toUpperCase();
}

/** Why a signed-in player is not on the public leaderboard, in words. */
export type LeaderboardBlocker = 'no_handle' | 'email_unverified' | 'opted_out';

export function blockerNote(blockers: LeaderboardBlocker[] | undefined, wantsLeaderboard: boolean): string | null {
  if (!wantsLeaderboard) {
    return "You can still play and earn points. You just won't show on the public leaderboard.";
  }
  if (blockers?.includes('email_unverified')) {
    return 'Verify your email to be ranked. You can play now; you appear on the leaderboard once your email is verified.';
  }
  return null;
}

export const SKIP_KEY = 'whiparc-arena-handle-skipped';
