import { create } from 'zustand';

interface ArcieState {
  /** His voice, on or off, on every screen. There is no voice yet. */
  soundOn: boolean;
  /** The account menu is up: its own Arcie takes over from the screen's. */
  menuOpen: boolean;
}

export const useArcieStore = create<ArcieState>(() => ({ soundOn: false, menuOpen: false }));
