'use client';

// GET and PATCH /api/arena/me (apps/api/arena_profile.go), shared by every
// screen that shows the player. The response never carries the account name or
// email.

import { create } from 'zustand';
import { apiFetch, type ApiError } from '../../lib/apiFetch';
import type { LeaderboardBlocker } from './handleLogic';

export interface ArenaMe {
  handle: string | null;
  on_leaderboard: boolean;
  leaderboard_eligible: boolean;
  leaderboard_blockers: LeaderboardBlocker[];
  season: string;
  points: { season: number; total: number };
  rank: number | null;
  percentile: number | null;
  solved: number;
  streak: {
    current: number;
    best: number;
    /** This week, Monday first: true where a Run passed. */
    week: boolean[];
    today: boolean;
    next_milestone: number;
    bonus: number;
    ends_at: string;
  };
  /** The last 84 days, oldest first, one number a day. */
  activity: number[];
  badges: string[];
  plan: string;
  hosted: { minutes_left: number; minutes_cap: number; resets_at: string } | null;
  daily: {
    slug: string;
    num: number;
    title: string;
    category: string;
    difficulty: string;
    points: number;
    bonus: number;
    done: boolean;
    resets_at: string;
  } | null;
  progress: { solved: string[]; current?: string; cli: string[] };
}

export type ArenaMeResult = { ok: true; me: ArenaMe } | { ok: false; error: ApiError };

export async function getArenaMe(token: string): Promise<ArenaMeResult> {
  const res = await apiFetch<ArenaMe>('/api/arena/me', { token });
  return res.ok ? { ok: true, me: res.data } : res;
}

export async function patchArenaMe(
  token: string,
  body: { handle?: string; on_leaderboard?: boolean },
): Promise<ArenaMeResult> {
  const res = await apiFetch<ArenaMe>('/api/arena/me', {
    token,
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.ok ? { ok: true, me: res.data } : res;
}

interface MeState {
  me: ArenaMe | null;
  /** True once a load has finished, whether or not it worked. */
  loaded: boolean;
  /** The error of the last load, for a screen that wants to say so. */
  error: ApiError | null;
  load: (token: string) => Promise<void>;
  set: (me: ArenaMe) => void;
}

/** The signed-in player's Arena profile, shared by every screen that needs it. */
// Screens and their top bar ask at the same moment; one request serves both.
let inFlight: Promise<void> | null = null;

export const useArenaMe = create<MeState>((set, get) => ({
  me: null,
  loaded: false,
  error: null,
  load(token) {
    inFlight ??= getArenaMe(token)
      .then((res) => {
        if (res.ok) set({ me: res.me, loaded: true, error: null });
        else set({ loaded: true, error: res.error, me: get().me });
      })
      .finally(() => {
        inFlight = null;
      });
    return inFlight;
  },
  set: (me) => set({ me, loaded: true, error: null }),
}));
