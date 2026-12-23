'use client';

import Link from 'next/link';
import { useId, useState, type FormEvent } from 'react';
import { useAuthStore } from '../../store/useAuthStore';
import { ArenaFrame } from './ArenaFrame';
import { ArenaNav } from './ArenaNav';
import { BILLING, WAITLIST } from './arenaSample';
import { validEmail, waitlistMoment } from './billingLogic';
import { arena } from './arenaClient';
import { CheckIcon } from './icons';
import { BillingArcie } from './screenGuides';
import './arenaScreens.css';

const TEAM_POINTS = [
  `Pro for every seat, ${BILLING.seats} seats minimum`,
  'Private cases and hiring assessments',
  'Progress dashboard for the team lead',
  `${BILLING.price} a seat a month`,
];

/**
 * The Team waitlist. Open to anyone: signed in, the email starts as the
 * account's. Nothing is sent to a server yet (POST /api/waitlist is a
 * proposal), so joined addresses are kept in this browser to show the
 * "already on the list" state.
 */
export function ArenaWaitlist() {
  const user = useAuthStore((s) => s.user);
  const signedIn = !!useAuthStore((s) => s.token);
  const emailId = useId();
  const sizeId = useId();
  const noteId = useId();
  const [email, setEmail] = useState(user?.email ?? '');
  const [size, setSize] = useState(WAITLIST.sizes[0]);
  const [uses, setUses] = useState<string[]>([WAITLIST.uses[0]]);
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);
  const [done, setDone] = useState<{ repeat: boolean } | null>(null);
  const [failed, setFailed] = useState('');

  const bad = tried && !validEmail(email);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!validEmail(email)) {
      setTried(true);
      return;
    }
    setFailed('');
    void arena<{ already_joined: boolean }>('/api/arena/waitlist', {
      method: 'POST',
      body: { email: email.trim(), team_size: size, uses, note },
    }).then((res) => {
      if (res.ok) setDone({ repeat: res.data.already_joined });
      else setFailed(res.error.serverMessage || res.error.message);
    });
  }

  return (
    <ArenaFrame
      unit="DISPLAY UNIT · WD-05"
      shortUnit="WD-05 · TEAM"
      meta="TEAM · AFTER THE BETA"
      guide={<BillingArcie moment={waitlistMoment({ joined: !!done, repeat: !!done?.repeat, bad })} />}
    >
      <ArenaNav active="home" variant={signedIn ? 'compact' : 'landing'} />

      <div className="ar-pad" style={{ paddingTop: 'clamp(30px,3.5vw,44px)', paddingBottom: 48 }}>
        <span className="ar-kick" style={{ display: 'block' }}>
          * WHIPARC ARENA · TEAM *
        </span>
        <h1 style={{ fontSize: 30, color: '#FFD4B0', margin: '10px 0 6px', textShadow: '0 0 10px rgba(255,106,61,.3)' }}>Join the Team waitlist</h1>
        <p style={{ fontSize: 13.5, lineHeight: 1.6, color: '#C98A64', margin: '0 0 22px' }}>
          Team opens after the beta. Leave your work email and you&apos;ll hear first.
        </p>

        <div className="ar-row" style={{ gap: 24, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <div style={{ flex: '2 1 420px', minWidth: 0, maxWidth: 620 }}>
            {!done ? (
              <form onSubmit={submit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div>
                  <label className="ar-flab" htmlFor={emailId}>
                    WORK EMAIL
                  </label>
                  <input
                    id={emailId}
                    className={`ar-field ${bad ? 'ar-bad' : ''}`}
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    aria-invalid={bad}
                    aria-describedby={bad ? `${emailId}-err` : undefined}
                    placeholder="lead@yourcompany.example"
                    autoComplete="email"
                    style={{ fontSize: 14 }}
                  />
                  {bad && (
                    <p id={`${emailId}-err`} className="ar-mono" role="alert" style={{ fontSize: 11, color: '#F87171', margin: '6px 0 0' }}>
                      That doesn&apos;t look like an email address.
                    </p>
                  )}
                </div>
                <div>
                  <label className="ar-flab" htmlFor={sizeId}>
                    TEAM SIZE
                  </label>
                  <select id={sizeId} className="ar-field" value={size} onChange={(e) => setSize(e.target.value)}>
                    {WAITLIST.sizes.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <span className="ar-flab" id={`${noteId}-uses`}>
                    WHAT WOULD YOU USE IT FOR? (OPTIONAL)
                  </span>
                  <div className="ar-row" role="group" aria-labelledby={`${noteId}-uses`} style={{ gap: 8, flexWrap: 'wrap' }}>
                    {WAITLIST.uses.map((u) => {
                      const on = uses.includes(u);
                      return (
                        <button
                          key={u}
                          type="button"
                          className={`ar-chip ${on ? 'ar-on' : ''}`}
                          aria-pressed={on}
                          onClick={() => setUses((list) => (on ? list.filter((x) => x !== u) : [...list, u]))}
                        >
                          {u}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <label className="ar-flab" htmlFor={noteId}>
                    ANYTHING ELSE? (OPTIONAL)
                  </label>
                  <textarea
                    id={noteId}
                    className="ar-field"
                    rows={3}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="For example: we hire 10 SREs a year"
                  />
                </div>
                {failed && (
                  <p className="ar-note" role="alert" style={{ color: '#F87171', margin: 0 }}>
                    {failed}
                  </p>
                )}
                <div className="ar-row" style={{ gap: 10, flexWrap: 'wrap' }}>
                  <button type="submit" className="ar-ba">
                    Join the waitlist
                  </button>
                  <Link href="/arena/plans" className="ar-bs">
                    Back to plans
                  </Link>
                </div>
                <p className="ar-note" style={{ margin: 0 }}>
                  One email when Team opens, and maybe one question before. Nothing to pay. Leave the list any time from that email.
                </p>
              </form>
            ) : (
              <div className="ar-rise" role="status">
                <div className="ar-row" style={{ gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                  <div className="ar-stamp ar-mono" style={{ color: '#F59E0B', fontSize: 12, padding: '5px 10px' }}>
                    ON THE LIST
                  </div>
                  <h2 style={{ fontSize: 24, color: '#FFD4B0', margin: 0 }}>{done.repeat ? "You're already on the list" : "You're on the Team waitlist"}</h2>
                </div>
                <p style={{ fontSize: 14, lineHeight: 1.6, color: '#C98A64', margin: '12px 0 18px' }}>
                  {done.repeat
                    ? 'This email has already joined. Nothing else to do.'
                    : `We'll write to ${email.trim()} when Team opens. Nothing to pay now, and your own account stays as it is.`}
                </p>
                <div className="ar-row" style={{ gap: 10, flexWrap: 'wrap' }}>
                  <Link href="/arena/plans" className="ar-bs">
                    Back to plans
                  </Link>
                  <Link href="/arena/challenges" className="ar-ba">
                    Back to the cases
                  </Link>
                </div>
              </div>
            )}
          </div>

          <div style={{ flex: '1 1 280px', minWidth: 0, maxWidth: 360 }}>
            <section className="ar-amber-card" style={{ padding: '18px 20px' }} aria-label="Team plan">
              <div className="ar-row" style={{ justifyContent: 'space-between' }}>
                <span style={{ fontFamily: "var(--font-display), 'Space Grotesk', sans-serif", fontWeight: 700, fontSize: 18, color: '#FFD4B0' }}>Team</span>
                <span className="ar-tag ar-t-kind">AFTER THE BETA</span>
              </div>
              <div style={{ marginTop: 10 }}>
                {TEAM_POINTS.map((p) => (
                  <div key={p} className="ar-row" style={{ gap: 9, padding: '4px 0' }}>
                    <CheckIcon size={13} color="#22C55E" width={3} />
                    <span style={{ fontSize: 13, color: '#C98A64' }}>{p}</span>
                  </div>
                ))}
              </div>
              <p className="ar-note" style={{ margin: '10px 0 0' }}>
                What Team includes isn&apos;t final. Your answers help decide it.
              </p>
            </section>
          </div>
        </div>
      </div>
    </ArenaFrame>
  );
}
