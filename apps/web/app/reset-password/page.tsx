'use client';

import React, { useEffect, useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuthStore } from '../store/useAuthStore';
import { AccessStatusScreen, AccessTerminal } from '../components/arena/ArenaAccess';
import { AccessAction, AccessGo, AccessHeading, AccessMessage, AccessSelected, AccessWaiting } from '../components/arena/AccessCard';
import { HoldArcie } from '../components/arena/screenGuides';
import { RESET_SCRIPT } from '../components/arena/screenScripts';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8080';

const TOO_SHORT = 'Password must be at least 8 characters.';
const MISMATCH = 'Passwords do not match.';

function ResetPasswordContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get('token');
  const { setSessionFromToken } = useAuthStore();

  const [checking, setChecking] = useState(true);
  const [valid, setValid] = useState(false);
  const [hasPassword, setHasPassword] = useState(true);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!token) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- no token to check, same idle-state pattern as verify-email's status effect
      setChecking(false);
      return;
    }
    let cancelled = false;
    fetch(`${API_URL}/api/auth/reset/check/${encodeURIComponent(token)}`)
      .then((res) => (res.ok ? res.json() : { valid: false }))
      .then((data: { valid: boolean; hasPassword?: boolean }) => {
        if (cancelled) return;
        setValid(data.valid);
        setHasPassword(data.hasPassword ?? true);
        setChecking(false);
      })
      .catch(() => {
        if (!cancelled) {
          setValid(false);
          setChecking(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    // Mirrors the API's password policy (apps/api/password_policy.go), which
    // is the authority — this just avoids a round trip for the obvious case.
    if (Array.from(password).length < 8) {
      setError(TOO_SHORT);
      return;
    }
    if (password !== confirm) {
      setError(MISMATCH);
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`${API_URL}/api/auth/reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      });
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(errText || 'Failed to reset password.');
      }
      const data: { token: string } = await res.json();
      setSessionFromToken(data.token);
      router.push('/arena/challenges');
    } catch (err) {
      setSubmitting(false);
      setError(err instanceof Error ? err.message : 'Failed to reset password.');
    }
  };

  const expired = !checking && (!token || !valid);
  const moment = checking
    ? 'checking'
    : expired
      ? 'expired'
      : submitting
        ? 'saving'
        : error === TOO_SHORT
          ? 'short'
          : error === MISMATCH
            ? 'mismatch'
            : error
              ? 'failed'
              : hasPassword
                ? 'arrive'
                : 'set';
  const action = hasPassword ? 'RESET PASSWORD' : 'SET PASSWORD';

  return (
    <AccessTerminal
      transmission="New password time. Make it longer than my antenna and harder to guess than my age."
      guide={<HoldArcie script={RESET_SCRIPT} moment={moment} />}
    >
      {checking ? (
        <AccessWaiting title="CHECKING LINK" text="Checking your link..." />
      ) : expired ? (
        <>
          <AccessHeading title="LINK EXPIRED">Link invalid or expired. This password link is no longer valid. Request a new one below.</AccessHeading>
          <ol className="ac-list">
            <AccessAction label="REQUEST A NEW LINK" href="/forgot-password" />
          </ol>
        </>
      ) : (
        <>
          <AccessHeading title={hasPassword ? 'NEW PASSWORD' : 'SET A PASSWORD'}>
            {hasPassword
              ? 'Reset your password. Choose a new password for your account.'
              : 'Set a password. Your account currently signs in via Google or GitHub only — set a password to also sign in that way.'}
          </AccessHeading>
          {error && <AccessMessage tone="err">{error}</AccessMessage>}
          <ol className="ac-list">
            <AccessSelected n={1} label={action}>
              <form className="ac-form" aria-label={action} onSubmit={handleSubmit}>
                <label className="ac-field">
                  <span className="ac-lab">
                    <span>NEW PASSWORD</span>
                  </span>
                  <input
                    className="ac-in"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    minLength={8}
                    autoComplete="new-password"
                  />
                </label>
                <label className="ac-field">
                  <span className="ac-lab">
                    <span>CONFIRM PASSWORD</span>
                  </span>
                  <input
                    className="ac-in"
                    type="password"
                    required
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    placeholder="••••••••"
                  />
                </label>
                <AccessGo type="submit" label={action} busy={submitting} />
              </form>
            </AccessSelected>
          </ol>
        </>
      )}
    </AccessTerminal>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<AccessStatusScreen state="loading" />}>
      <ResetPasswordContent />
    </Suspense>
  );
}
