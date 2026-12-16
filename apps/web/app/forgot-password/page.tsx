'use client';

import React, { useState } from 'react';
import { AccessTerminal } from '../components/arena/ArenaAccess';
import { AccessGo, AccessHeading, AccessLinkItem, AccessMessage, AccessSelected } from '../components/arena/AccessCard';
import { HoldArcie } from '../components/arena/screenGuides';
import { FORGOT_SCRIPT } from '../components/arena/screenScripts';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8080';

const NO_EMAIL = 'Please enter your email address.';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<'idle' | 'loading' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmed = email.trim();
    if (!trimmed) {
      setError(NO_EMAIL);
      return;
    }

    setStatus('loading');
    try {
      const res = await fetch(`${API_URL}/api/auth/forgot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: trimmed }),
      });
      // The backend always responds 200 here regardless of whether the
      // email matched an account, so this branch is really just a network
      // failure, not a "no account found" case.
      if (!res.ok) throw new Error('Something went wrong. Please try again.');
      setStatus('sent');
    } catch (err) {
      setStatus('idle');
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    }
  };

  const moment =
    status === 'sent' ? 'sent' : status === 'loading' ? 'sending' : error === NO_EMAIL ? 'empty' : error ? 'failed' : 'arrive';

  return (
    <AccessTerminal
      transmission="Lost your password? Classic. Give me your email and I’ll send a key. I’m a TV, but I know a guy."
      guide={<HoldArcie script={FORGOT_SCRIPT} moment={moment} />}
    >
      {status === 'sent' ? (
        <>
          <AccessHeading title="LINK DISPATCHED">Check your email</AccessHeading>
          <AccessMessage tone="ok">
            If an account exists for <b>{email.trim()}</b>, we&apos;ve sent a link to reset or set your password. It expires in 1 hour.
          </AccessMessage>
          <ol className="ac-list">
            <AccessLinkItem n={1} label="BACK TO SIGN IN" href="/login" />
          </ol>
        </>
      ) : (
        <>
          <AccessHeading title="RECOVER ACCESS">Forgot your password? Enter your email and we&apos;ll send you a link to reset it.</AccessHeading>
          {error && <AccessMessage tone="err">{error}</AccessMessage>}
          <ol className="ac-list">
            <AccessSelected n={1} label="SEND RESET LINK">
              <form className="ac-form" aria-label="SEND RESET LINK" onSubmit={handleSubmit}>
                <label className="ac-field">
                  <span className="ac-lab">
                    <span>EMAIL ADDRESS</span>
                  </span>
                  <input
                    className="ac-in"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.com"
                  />
                </label>
                <AccessGo type="submit" label="SEND RESET LINK" busy={status === 'loading'} />
              </form>
            </AccessSelected>
            <AccessLinkItem n={2} label="BACK TO SIGN IN" href="/login" />
          </ol>
        </>
      )}
    </AccessTerminal>
  );
}
