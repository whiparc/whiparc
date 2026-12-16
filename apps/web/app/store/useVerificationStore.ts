import { create } from 'zustand';
import { useAuthStore } from './useAuthStore';

// "Resend verification link", shared by every place that offers it (the verify
// strip and the account menu), so pressing one locks them all.

export const RESEND_WAIT_SECONDS = 60;

interface VerificationState {
  sending: boolean;
  sentNotice: string | null;
  errorNotice: string | null;
  /** Seconds left before the link can be asked for again. */
  cooldown: number;
  resend: () => Promise<void>;
}

const IDLE = { sending: false, sentNotice: null, errorNotice: null, cooldown: 0 };

let timer: ReturnType<typeof setInterval> | undefined;
// Counts account changes, so a reply for someone who has signed out is dropped.
let session = 0;

export const useVerificationStore = create<VerificationState>()((set, get) => ({
  ...IDLE,
  resend: async () => {
    if (get().cooldown > 0 || get().sending) return;
    set({ sending: true, sentNotice: null, errorNotice: null });

    const asked = session;
    const result = await useAuthStore.getState().resendVerification();
    if (asked !== session) return;

    if (!result.success) {
      set({ sending: false, errorNotice: result.error || 'Failed to send verification email.' });
      return;
    }
    set({
      sending: false,
      sentNotice: 'Verification link sent! Check your email (or server logs in dev mode).',
      cooldown: RESEND_WAIT_SECONDS,
    });
    clearInterval(timer);
    timer = setInterval(() => {
      const left = get().cooldown - 1;
      set({ cooldown: Math.max(0, left) });
      if (left <= 0) clearInterval(timer);
    }, 1000);
  },
}));

// Notices and the wait belong to one account.
useAuthStore.subscribe((state, before) => {
  if (state.user?.id === before.user?.id) return;
  session += 1;
  clearInterval(timer);
  useVerificationStore.setState(IDLE);
});
