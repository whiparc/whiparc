import { create } from 'zustand';

interface AccountNotice {
  /** The message the home page shows after the session ends from the menu. */
  notice: 'signed-out' | 'deleted' | null;
  /**
   * True from the moment the menu ends the session until the home page is
   * showing, so ArenaGate sends the visitor home rather than to sign-up.
   */
  leaving: boolean;
}

export const useAccountNotice = create<AccountNotice>(() => ({ notice: null, leaving: false }));
