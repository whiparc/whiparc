'use client';

// The Top 15 as this visitor sees it. The titles are the fixed catalogue in
// arenaData.ts; which cases are live, their pass rates and the daily case come
// from GET /api/arena/cases, and the player's progress from GET /api/arena/me.

import { useEffect } from 'react';
import { create } from 'zustand';
import { useAuthStore } from '../../store/useAuthStore';
import { useArenaMe, type ArenaMe } from './arenaApi';
import { getCases, type CaseList } from './arenaClient';
import { CASES, type ArenaCase } from './arenaData';

interface ListState {
  list: CaseList | null;
  loaded: boolean;
  load: () => Promise<void>;
}

export const useCaseList = create<ListState>((set) => ({
  list: null,
  loaded: false,
  async load() {
    const res = await getCases();
    set(res.ok ? { list: res.data, loaded: true } : { loaded: true });
  },
}));

/** A case the server has not published stays sealed for everyone. */
export function mergeCases(list: CaseList | null, me: ArenaMe | null): ArenaCase[] {
  const live = new Map(list?.cases.map((c) => [c.slug, c]));
  const solved = new Set(me?.progress.solved);
  // Signed out, the first live case is the one on offer.
  const current = me ? me.progress.current : list?.cases[0]?.slug;
  return CASES.map((c) => {
    const api = live.get(c.slug);
    const done = solved.has(c.slug);
    return {
      ...c,
      ...(api && { title: api.title, points: api.points }),
      passRate: api?.pass_rate ?? null,
      solved: done,
      status: done ? 'solved' : c.slug === current && api ? 'current' : 'locked',
    };
  });
}

export function useArenaCases(): { cases: ArenaCase[]; loaded: boolean; list: CaseList | null; me: ArenaMe | null } {
  const token = useAuthStore((s) => s.token);
  const { list, loaded, load } = useCaseList();
  const { me, loaded: meLoaded, load: loadMe } = useArenaMe();

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (token) void loadMe(token);
  }, [token, loadMe]);

  const mine = token ? me : null;
  return { cases: mergeCases(list, mine), loaded: loaded && (!token || meLoaded), list, me: mine };
}

/** "06:42:11" until the given time. */
export function untilLabel(iso: string, now: number): string {
  const s = Math.max(0, Math.floor((Date.parse(iso) - now) / 1000));
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':');
}
