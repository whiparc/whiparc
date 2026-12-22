'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuthStore } from '../../store/useAuthStore';
import { arena } from './arenaClient';
import type { EmailKind } from './arenaSample';
import { ArcieSays } from './ArcieSays';
import { ArenaFrame } from './ArenaFrame';
import { useEmailPrefs } from './emailPrefs';
import { SETTINGS_PATH } from './emailTemplates';
import { readUnsubscribeQuery, unsubscribeCopy, type UnsubscribeState } from './unsubscribeLogic';
import './arenaScreens.css';
import './emails.css';

const TONE = { off: '#FF6A3D', on: '#22C55E', warn: '#F59E0B' };
const signInFor = (path: string) => `/login?redirect=${encodeURIComponent(path)}`;

/**
 * Where an email's unsubscribe link lands. It needs no session, so it lives
 * outside the signed-in screens and has no Arena nav.
 */
export function ArenaUnsubscribe() {
  const token = useAuthStore((s) => (s.hasHydrated ? s.token : null));
  const signedIn = !!token;
  const set = useEmailPrefs((s) => s.set);
  const setAll = useEmailPrefs((s) => s.setAll);
  // The link in an email carries a token; without one the page shows its states.
  const [link] = useState(() => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('token')));
  const [kind, setKind] = useState<EmailKind | null>(null);
  // ArenaGate renders this only in the browser, so the address is there.
  const [query] = useState(() => readUnsubscribeQuery(typeof window === 'undefined' ? '' : window.location.search));
  const [state, setState] = useState<UnsubscribeState>(query.state);
  const shownKind = kind ?? query.kind;
  const copy = unsubscribeCopy(state, shownKind);
  const settings = signedIn ? SETTINGS_PATH : signInFor(SETTINGS_PATH);

  /** Turns the link's email off, or back on. False if the link was refused. */
  async function change(subscribe: boolean): Promise<boolean> {
    const res = await arena<{ kind: EmailKind; subscribed: boolean }>('/api/arena/unsubscribe', {
      method: 'POST',
      body: { token: link, subscribe },
    });
    if (res.ok) setKind(res.data.kind);
    else setState('expired');
    return res.ok;
  }

  // One click in the email is enough: opening the page turns the email off.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- set after the server answers
    if (link) void change(false);
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function undo() {
    if (state === 'all' && token) await setAll(token, true);
    else if (link) {
      if (!(await change(true))) return;
    } else if (token) await set(token, shownKind, true);
    setState('undone');
  }

  async function turnAllOff() {
    if (token && (await setAll(token, false))) setState('all');
  }

  const settingsLink = (primary: boolean) => (
    <Link href={settings} className={primary ? 'ar-bp' : 'ar-bs'}>
      Email settings
    </Link>
  );

  return (
    <ArenaFrame unit="DISPLAY UNIT · WD-05" shortUnit="WD-05 · EMAIL" meta="ONE-CLICK UNSUBSCRIBE" shortMeta="">
      <div className="ar-row ar-uns-top">
        <span className="ar-mail-wm">
          whip<span>arc</span>
        </span>
        <span className="ar-kick">EMAIL SETTINGS</span>
      </div>
      <div className="ar-uns-page">
        <div className="ar-uns">
          <div className="ar-card ar-uns-card">
            <div className="ar-kick" style={{ color: TONE[copy.tone] }}>
              {copy.kick}
            </div>
            <h1>{copy.title}</h1>
            <p>{copy.text}</p>
            <div className="ar-uns-actions">
              {(state === 'one' || state === 'all') && (
                <button type="button" className="ar-bs" onClick={() => void undo()}>
                  Undo
                </button>
              )}
              {state === 'one' && signedIn && (
                <button type="button" className="ar-bs" onClick={() => void turnAllOff()}>
                  Turn off all game emails
                </button>
              )}
              {state === 'undone' && (
                <Link href="/arena/challenges" className="ar-bp">
                  Go to Challenges
                </Link>
              )}
              {state === 'expired' ? (
                <Link href={signInFor(SETTINGS_PATH)} className="ar-bp">
                  Sign in
                </Link>
              ) : (
                settingsLink(state !== 'undone')
              )}
            </div>
          </div>
          <div style={{ marginTop: 18 }}>
            <ArcieSays key={state} label={copy.arcie.label} line={copy.arcie.line} face={copy.arcie.face} />
          </div>
        </div>
      </div>
    </ArenaFrame>
  );
}
