'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useAuthStore } from '../../store/useAuthStore';
import { emailMatches } from './accountLogic';
import { useAccountNotice } from './accountNotice';
import { trapTab } from './accountFocus';
import { ArcieMini, DownloadGlyph, WarnIcon } from './accountIcons';

interface Blocker {
  team_id: string;
  team_name: string;
  reason: string;
}

function ErrorBox({ title, text }: { title: string; text: string }) {
  return (
    <div className="dz-err">
      <span className="k" aria-hidden="true">
        !
      </span>
      <div>
        <div className="l">{title.toUpperCase()}</div>
        <p>{text}</p>
      </div>
    </div>
  );
}

/**
 * The two-step delete console. Step 1 says what goes and what stays; step 2
 * takes the account's email and password. The API checks both again.
 */
export function AccountDelete({
  email,
  hasPassword,
  onCancel,
  onDownload,
  onSetPassword,
}: {
  email: string;
  hasPassword: boolean;
  onCancel: () => void;
  onDownload: () => void;
  onSetPassword: () => void;
}) {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2>(1);
  const [typed, setTyped] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ title: string; text: string } | null>(null);
  const [blockers, setBlockers] = useState<Blocker[]>([]);
  const dialogRef = useRef<HTMLDivElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);

  const matches = emailMatches(typed, email);
  const blocked = blockers.length > 0;

  // Keeping the account is the default on step 1; typing is next on step 2.
  useEffect(() => {
    if (step === 1) keepRef.current?.focus();
    else if (emailRef.current) emailRef.current.focus();
    else dialogRef.current?.focus();
  }, [step, blocked]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onCancel();
      else trapTab(e, dialogRef.current);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy, onCancel]);

  const remove = async (e: FormEvent) => {
    e.preventDefault();
    if (!matches || busy) return;
    setBusy(true);
    setError(null);
    // Set before the call: the store drops the session as soon as it succeeds,
    // and ArenaGate must then send the visitor home, not to sign-up.
    useAccountNotice.setState({ leaving: true });
    const result = await useAuthStore.getState().deleteAccount(password, typed.trim());
    if (result.success) {
      useAccountNotice.setState({ notice: 'deleted' });
      router.push('/');
      return;
    }
    useAccountNotice.setState({ leaving: false });
    setBusy(false);
    if (result.blockers?.length) {
      setBlockers(result.blockers);
    } else if (result.error === 'Incorrect password') {
      setError({ title: 'Incorrect password', text: 'That password doesn’t match. Nothing was deleted.' });
    } else {
      setError({ title: 'Could not delete', text: result.error || 'Nothing was deleted. Please try again.' });
    }
  };

  return (
    <>
      <div className="p-scrim dz-scrim" />
      <div
        ref={dialogRef}
        className="dz"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="am-dz-title"
        aria-describedby="am-dz-text"
        tabIndex={-1}
      >
        <div className="dz-in">
          <div className="dz-band" aria-hidden="true" />
          <div className="dz-head">
            <div>
              <h2 className="dz-warn" id="am-dz-title">
                WARNING!
              </h2>
              <div className="dz-sub">PERMANENT ACCOUNT DELETION</div>
            </div>
            <span className="dz-step">STEP {step} / 2</span>
          </div>
          <div className="dz-body">
            {step === 1 ? (
              <>
                <p className="dz-p" id="am-dz-text">
                  Deleting your account can’t be undone. Here is exactly what happens.
                </p>
                <div className="dz-cols">
                  <div className="dz-box">
                    <div className="dz-bl">DELETED FOREVER</div>
                    <ul>
                      <li>Your account, your sign-ins and your photo</li>
                      <li>Your personal workspace with every project, credential and agent in it</li>
                      <li>The templates you published</li>
                    </ul>
                  </div>
                  <div className="dz-box keep">
                    <div className="dz-bl">STAYS WITH YOUR TEAMS</div>
                    <ul>
                      <li>Work you made inside other people’s teams stays with them</li>
                    </ul>
                  </div>
                </div>
                <div className="dz-tip">
                  <DownloadGlyph />
                  <span>Want a copy first?</span>
                  <button type="button" onClick={onDownload}>
                    DOWNLOAD MY DATA
                  </button>
                </div>
                <div className="dz-btns">
                  <button type="button" className="dz-go" onClick={() => setStep(2)}>
                    CONTINUE
                  </button>
                  <button ref={keepRef} type="button" className="dz-keep" onClick={onCancel}>
                    KEEP MY ACCOUNT
                  </button>
                </div>
              </>
            ) : blocked ? (
              <>
                <p className="dz-p" id="am-dz-text">
                  You can’t delete your account yet. Sort these out first, then come back.
                </p>
                {blockers.map((b, i) => (
                  <ErrorBox key={`${b.team_id}-${i}`} title={b.team_name} text={b.reason} />
                ))}
                <div className="dz-btns">
                  <button type="button" className="dz-keep" onClick={onCancel}>
                    CLOSE
                  </button>
                </div>
              </>
            ) : !hasPassword ? (
              <>
                <p className="dz-p" id="am-dz-text">
                  To confirm it’s you, deleting needs your password. You sign in with GitHub or Google only, so set a password first.
                </p>
                <div className="dz-btns">
                  <button type="button" className="dz-keep" onClick={onCancel}>
                    CANCEL
                  </button>
                  <button type="button" className="dz-go" onClick={onSetPassword}>
                    SET A PASSWORD
                  </button>
                </div>
              </>
            ) : (
              <form onSubmit={remove}>
                <p className="dz-p" id="am-dz-text">
                  Confirm it’s you. The delete button unlocks once your email matches.
                </p>
                <div className="dz-form">
                  <div className="field">
                    <label className="lab" htmlFor="am-dz-email">
                      <span>
                        TYPE <b>{email}</b> TO CONFIRM
                      </span>
                    </label>
                    <input
                      ref={emailRef}
                      id="am-dz-email"
                      className={matches ? 'in match' : 'in'}
                      type="email"
                      autoComplete="off"
                      placeholder={email}
                      value={typed}
                      onChange={(e) => setTyped(e.target.value)}
                      data-testid="delete-confirm-email"
                    />
                  </div>
                  <div className="field">
                    <label className="lab" htmlFor="am-dz-pw">
                      CURRENT PASSWORD
                    </label>
                    <input
                      id="am-dz-pw"
                      className="in"
                      type="password"
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      data-testid="delete-password"
                    />
                  </div>
                  <div className="arc">
                    <ArcieMini />
                    <b>ARCIE</b>
                    <span>No undo on this one. I checked twice.</span>
                  </div>
                </div>
                <div role="alert">{error && <ErrorBox title={error.title} text={error.text} />}</div>
                <div className="dz-btns">
                  <button type="button" className="dz-keep" onClick={onCancel} disabled={busy}>
                    CANCEL
                  </button>
                  <button type="submit" className="dz-kill" disabled={!matches || busy} data-testid="delete-account-submit">
                    <WarnIcon />
                    {busy ? 'DELETING…' : 'PERMANENTLY DELETE ACCOUNT'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
