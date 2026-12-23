// The signed-in devices list, from /api/auth/sessions.

import { create } from 'zustand';
import { arena } from './arenaClient';
import type { DeviceSession } from './arenaSample';

interface Devices {
  list: DeviceSession[];
  /** Signed out in this opening of the menu: kept greyed so the change shows. */
  greyed: string[];
  /** Signed out earlier: gone from the list. */
  removed: string[];
  load: (token: string) => Promise<void>;
  signOut: (token: string, id: string) => Promise<void>;
  signOutOthers: (token: string) => Promise<void>;
  /** The menu closed. */
  forget: () => void;
}

interface ApiSession {
  id: string;
  name: string;
  kind: DeviceSession['kind'];
  last_seen: string;
  current: boolean;
}

/** "ACTIVE NOW", "LAST SEEN 2 HOURS AGO". */
export function seenLabel(iso: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000);
  if (!(minutes >= 10)) return 'ACTIVE NOW';
  const [n, unit] = minutes < 60 ? [minutes, 'MINUTE'] : minutes < 1440 ? [Math.floor(minutes / 60), 'HOUR'] : [Math.floor(minutes / 1440), 'DAY'];
  return `LAST SEEN ${n} ${unit}${n === 1 ? '' : 'S'} AGO`;
}

export const useDevices = create<Devices>((set) => ({
  list: [],
  greyed: [],
  removed: [],
  async load(token) {
    const res = await arena<{ sessions: ApiSession[] }>('/api/auth/sessions', { token });
    if (!res.ok) return;
    set({
      list: res.data.sessions.map((s) => ({
        id: s.id,
        name: s.name.toUpperCase(),
        kind: s.kind,
        seen: seenLabel(s.last_seen, Date.now()),
        current: s.current,
      })),
      removed: [],
    });
  },
  async signOut(token, id) {
    const res = await arena(`/api/auth/sessions/${encodeURIComponent(id)}`, { token, method: 'DELETE' });
    if (res.ok) set((s) => ({ greyed: [...s.greyed, id] }));
  },
  async signOutOthers(token) {
    const res = await arena('/api/auth/sessions/sign-out-others', { token, method: 'POST' });
    if (res.ok) set((s) => ({ greyed: [], removed: s.list.filter((d) => !d.current).map((d) => d.id) }));
  },
  forget: () => set((s) => ({ greyed: [], removed: [...s.removed, ...s.greyed] })),
}));

/** The devices to list, and how many of them are still signed in. */
export function deviceRows(
  list: DeviceSession[],
  greyed: string[],
  removed: string[],
): { rows: Array<DeviceSession & { out: boolean }>; live: number } {
  const rows = list.filter((d) => !removed.includes(d.id)).map((d) => ({ ...d, out: greyed.includes(d.id) }));
  return { rows, live: rows.filter((d) => !d.out).length };
}

export const deviceCount = (live: number) => `${live} ${live === 1 ? 'device' : 'devices'}`;
