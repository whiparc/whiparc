// Which game emails are turned off, kept by /api/arena/me/email-prefs.

import { create } from 'zustand';
import { arena } from './arenaClient';
import { EMAIL_KINDS, type EmailKind } from './arenaSample';

type Wire = Record<string, boolean>;

const key = (kind: EmailKind) => kind.replaceAll('-', '_');
const PATH = '/api/arena/me/email-prefs';

interface EmailPrefs {
  off: Partial<Record<EmailKind, boolean>>;
  load: (token: string) => Promise<void>;
  set: (token: string, kind: EmailKind, on: boolean) => Promise<boolean>;
  setAll: (token: string, on: boolean) => Promise<boolean>;
}

const offFrom = (wire: Wire): EmailPrefs['off'] => Object.fromEntries(EMAIL_KINDS.map((k) => [k.id, wire[key(k.id)] === false]));

export const useEmailPrefs = create<EmailPrefs>((update) => {
  async function save(token: string, body: Wire): Promise<boolean> {
    const res = await arena<Wire>(PATH, { token, method: 'PATCH', body });
    if (res.ok) update({ off: offFrom(res.data) });
    return res.ok;
  }
  return {
    off: {},
    async load(token) {
      const res = await arena<Wire>(PATH, { token });
      if (res.ok) update({ off: offFrom(res.data) });
    },
    set: (token, kind, on) => save(token, { [key(kind)]: on }),
    setAll: (token, on) => save(token, Object.fromEntries(EMAIL_KINDS.map((k) => [key(k.id), on]))),
  };
});
