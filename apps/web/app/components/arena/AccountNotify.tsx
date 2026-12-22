'use client';

import { useEffect, useState } from 'react';
import { useAuthStore } from '../../store/useAuthStore';
import { BackIcon } from './accountIcons';
import { loadArcie, saveArcie, useArcieLive } from './arcieLive';
import { ACCOUNT_EMAIL_NAMES, EMAIL_KINDS } from './arenaSample';
import { useEmailPrefs } from './emailPrefs';

/** Which game emails arrive. Account emails are listed but cannot be turned off. */
export function AccountNotify({ email, onBack }: { email: string; onBack: () => void }) {
  const off = useEmailPrefs((s) => s.off);
  const [saved, setSaved] = useState(false);
  const token = useAuthStore((s) => s.token) ?? '';
  useEffect(() => {
    if (token) void useEmailPrefs.getState().load(token);
    void loadArcie(token || null);
  }, [token]);
  const allOff = EMAIL_KINDS.every((k) => off[k.id]);
  const arcie = useArcieLive((s) => s.settings);

  function flip(change: Promise<boolean>) {
    setSaved(false);
    void change.then(setSaved);
  }

  return (
    <>
      <button type="button" className="p-back" onClick={onBack}>
        <BackIcon />
        ACCOUNT ACTIONS
      </button>
      <h3 className="p-st">EMAIL NOTIFICATIONS</h3>
      <div className="n-head">
        <p className="p-sub">Which game emails reach {email}. Changes save at once.</p>
        {saved && (
          <span className="n-saved" role="status">
            SAVED
          </span>
        )}
      </div>

      <div className="n-list">
        {EMAIL_KINDS.map((k) => (
          <div key={k.id} className="n-row">
            <div className="n-txt">
              <div className="nm">{k.title}</div>
              <div className="ds">{k.about}</div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={!off[k.id]}
              aria-label={`${k.plural}`}
              className={off[k.id] ? 'tg' : 'tg on'}
              onClick={() => flip(useEmailPrefs.getState().set(token, k.id, !!off[k.id]))}
            >
              <i />
            </button>
          </div>
        ))}
        <div className="n-row n-last">
          <div className="n-txt">
            <div className="nm">PAUSE ALL GAME EMAILS</div>
            <div className="ds">Turns off the four above. Account emails still arrive.</div>
          </div>
          <button type="button" className="p-gh" onClick={() => flip(useEmailPrefs.getState().setAll(token, allOff))}>
            {allOff ? 'TURN BACK ON' : 'PAUSE ALL'}
          </button>
        </div>
      </div>

      <div className="n-lab">ACCOUNT EMAILS · ALWAYS ON</div>
      <div>
        {[...ACCOUNT_EMAIL_NAMES, 'New sign-in to your account'].map((name, i) => (
          <div key={name} className="n-row n-fixed">
            <div className="n-txt">
              <div className="ds">
                {name}
                {i === ACCOUNT_EMAIL_NAMES.length && <span className="prop">PROPOSAL</span>}
              </div>
            </div>
            <button type="button" role="switch" aria-checked="true" aria-label={name} className="tg on lock" disabled>
              <i />
            </button>
          </div>
        ))}
      </div>
      <p className="p-hint n-note">These only arrive when something happens to your account, so they can’t be turned off.</p>

      {arcie?.ai_available && (
        <>
          <div className="n-lab">ARCIE</div>
          <div className="n-row">
            <div className="n-txt">
              <div className="nm">AI LINES</div>
              <div className="ds">Arcie writes some of his own lines about what you are doing. Off keeps only the written ones.</div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={arcie.ai_on}
              aria-label="AI lines from Arcie"
              className={arcie.ai_on ? 'tg on' : 'tg'}
              onClick={() => flip(saveArcie({ ai_on: !arcie.ai_on }))}
            >
              <i />
            </button>
          </div>
        </>
      )}
    </>
  );
}
