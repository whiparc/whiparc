// Which game emails are turned off. Held in memory until notification
// preferences have an endpoint: a reload turns everything back on.

import { create } from 'zustand';
import { EMAIL_KINDS, type EmailKind } from './arenaSample';

interface EmailPrefs {
  off: Partial<Record<EmailKind, boolean>>;
  /** A change was made, so the settings view says SAVED. */
  saved: boolean;
  set: (kind: EmailKind, on: boolean) => void;
  setAll: (on: boolean) => void;
}

export const useEmailPrefs = create<EmailPrefs>((update) => ({
  off: {},
  saved: false,
  set: (kind, on) => update((s) => ({ off: { ...s.off, [kind]: !on }, saved: true })),
  setAll: (on) => update({ off: Object.fromEntries(EMAIL_KINDS.map((k) => [k.id, !on])), saved: true }),
}));
