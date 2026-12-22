// The signed-in devices list. The backend keeps no sessions yet, so the list is
// sample data and signing a device out only changes what is shown.

import { create } from 'zustand';
import { SESSIONS, type DeviceSession } from './arenaSample';

interface Devices {
  /** Signed out in this opening of the menu: kept greyed so the change shows. */
  greyed: string[];
  /** Signed out earlier: gone from the list. */
  removed: string[];
  signOut: (id: string) => void;
  signOutOthers: () => void;
  /** The menu closed. */
  forget: () => void;
}

export const useDevices = create<Devices>((set) => ({
  greyed: [],
  removed: [],
  signOut: (id) => set((s) => ({ greyed: [...s.greyed, id] })),
  signOutOthers: () => set({ greyed: [], removed: SESSIONS.filter((d) => !d.current).map((d) => d.id) }),
  forget: () => set((s) => ({ greyed: [], removed: [...s.removed, ...s.greyed] })),
}));

/** The devices to list, and how many of them are still signed in. */
export function deviceRows(greyed: string[], removed: string[]): { rows: Array<DeviceSession & { out: boolean }>; live: number } {
  const rows = SESSIONS.filter((d) => !removed.includes(d.id)).map((d) => ({ ...d, out: greyed.includes(d.id) }));
  return { rows, live: rows.filter((d) => !d.out).length };
}

export const deviceCount = (live: number) => `${live} ${live === 1 ? 'device' : 'devices'}`;
