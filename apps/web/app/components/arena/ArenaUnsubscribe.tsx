'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuthStore } from '../../store/useAuthStore';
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
  const signedIn = useAuthStore((s) => s.hasHydrated && !!s.token);
  const set = useEmailPrefs((s) => s.set);
  const setAll = useEmailPrefs((s) => s.setAll);
  // ArenaGate renders this only in the browser, so the address is there.
  const [query] = useState(() => readUnsubscribeQuery(typeof window === 'undefined' ? '' : window.location.search));
  const [state, setState] = useState<UnsubscribeState>(query.state);
  const copy = unsubscribeCopy(state, query.kind);
  const settings = signedIn ? SETTINGS_PATH : signInFor(SETTINGS_PATH);

  // One click in the email is enough: opening the page turns the email off.
  useEffect(() => {
    if (query.state === 'one') set(query.kind, false);
    if (query.state === 'all') setAll(false);
  }, [query, set, setAll]);

  function undo() {
    if (state === 'all') setAll(true);
    else set(query.kind, true);
    setState('undone');
  }

  function turnAllOff() {
    setAll(false);
    setState('all');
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
                <button type="button" className="ar-bs" onClick={undo}>
                  Undo
                </button>
              )}
              {state === 'one' && (
                <button type="button" className="ar-bs" onClick={turnAllOff}>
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
