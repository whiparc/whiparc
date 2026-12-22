'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useAuthStore } from '../store/useAuthStore';
import { buildOAuthLoginUrl, resolvePostAuthPath } from '../lib/oauthRedirect';
import { AccessTerminal, GitHubMark, GoogleMark, Spinner } from '../components/arena/ArenaAccess';
import { AccessArcie } from '../components/arena/screenGuides';
import '../components/arena/account.css';

// Login and sign-up in the Arena access terminal (Login & Sign up page of the
// Arena design canvas). Dark only, so there is no theme toggle. The fields,
// providers, messages, loading state and the flow logic below are unchanged
// from the previous design.

// What the address can ask the screen to say. Only these words are ever shown.
const REDIRECT_NOTICES = new Map([
  ['exists', 'You already have an account with this email — sign in below.'],
  ['oauth_cancelled', 'Sign-in was cancelled. Pick a way in when you’re ready.'],
  ['oauth_failed', 'GitHub or Google could not sign you in. Please try again.'],
]);

export function LoginPageV2() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { token, login, signup, isLoading, error, clearError } = useAuthStore();

  const [email, setEmail] = useState(() => searchParams.get('email') ?? '');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // What Arcie, on the card, is reacting to.
  const [passwordFocused, setPasswordFocused] = useState(false);
  const [nameMissing, setNameMissing] = useState(false);
  const [edited, setEdited] = useState(false);

  // The sign-in/sign-up mode switch below links to a hardcoded '/login' or
  // '/login?mode=signup' — without this, that silently drops a `redirect`
  // param (e.g. from the /templates "Get Started" flow) the moment someone
  // switches modes on this page.
  const withRedirect = (path: string) => {
    const redirect = searchParams.get('redirect');
    if (!redirect) return path;
    return `${path}${path.includes('?') ? '&' : '?'}redirect=${encodeURIComponent(redirect)}`;
  };

  // Both are plain functions of the URL, so they are derived on render rather
  // than mirrored into state by an effect.
  const isSignUp = searchParams.get('mode') === 'signup';
  // Informational (non-error) notice passed via redirect, e.g. after a signup
  // attempt on an already-registered email bounces here, or from the API when
  // GitHub or Google sends the visitor back without signing them in.
  const notice = REDIRECT_NOTICES.get(searchParams.get('notice') ?? '') ?? null;

  // Navigating between login/signup (or arriving with a new email/notice) is a
  // fresh start for the form: drop the previous attempt's error and let any
  // flow that already knows the address (an invite link, the already-registered
  // bounce above) prefill it. Adjusted during render, keyed on the query string
  // — https://react.dev/learn/you-might-not-need-an-effect#adjusting-some-state-when-a-prop-changes
  const paramsKey = searchParams.toString();
  const [seenParamsKey, setSeenParamsKey] = useState(paramsKey);
  if (paramsKey !== seenParamsKey) {
    setSeenParamsKey(paramsKey);
    setFormError(null);
    setPasswordFocused(false);
    setNameMissing(false);
    setEdited(false);
    const prefillEmail = searchParams.get('email');
    if (prefillEmail) setEmail(prefillEmail);
  }

  useEffect(() => {
    clearError();
  }, [searchParams, clearError]);

  // The mode switch sits at the bottom of the screen, and the screen inside the
  // bezel keeps its scroll position across a query-only navigation, so start
  // the other mode (and the already-registered notice) from the top.
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    headingRef.current?.closest('.ar-content')?.scrollTo({ top: 0 });
  }, [paramsKey]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setAttempt((n) => n + 1);
    setNameMissing(false);
    setEdited(false);

    const emailTrimmed = email.trim();
    const nameTrimmed = name.trim();

    if (!emailTrimmed || !password) {
      setFormError('Please fill in all fields.');
      return;
    }
    if (isSignUp && !nameTrimmed) {
      setFormError('Please enter your full name.');
      return;
    }
    // Mirrors the API's password policy (apps/api/password_policy.go), which
    // is the authority — this just avoids a round trip for the obvious case.
    if (isSignUp && Array.from(password).length < 8) {
      setFormError('Password must be at least 8 characters.');
      return;
    }

    let success = false;
    if (isSignUp) {
      success = await signup(nameTrimmed, emailTrimmed, password);
      if (!success && useAuthStore.getState().signupEmailExists) {
        // Already registered — send them to sign in with a friendly notice
        // instead of showing an error on the signup form.
        router.push(withRedirect(`/login?mode=login&notice=exists&email=${encodeURIComponent(emailTrimmed)}`));
        return;
      }
    } else {
      success = await login(emailTrimmed, password);
    }

    if (success) await continueAfterAuth();
  };

  // Resumes whatever the user was trying to do before being sent here —
  // shared with the OAuth callback page so this continuation (including the
  // /templates/{id} fork special case) works the same way regardless of
  // which sign-in path was used.
  const continueAfterAuth = async () => {
    const redirect = searchParams.get('redirect');
    const token = useAuthStore.getState().token ?? '';
    router.push(await resolvePostAuthPath(redirect, token));
  };

  // Switching between sign in and sign up is a link to the other mode, with
  // any `redirect` param carried over (see withRedirect above).
  const switchModeHref = withRedirect(isSignUp ? '/login' : '/login?mode=signup');

  const notification = error || formError;

  // The error sits above the form, which can be out of view on a short screen
  // after submitting. `attempt` covers the same message coming back twice.
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    errorRef.current?.scrollIntoView({ block: 'nearest' });
  }, [notification, attempt]);

  // A complaint stands until the visitor starts correcting it.
  const complaint = edited
    ? null
    : error?.includes('Invalid email or password')
      ? 'wrong'
      : nameMissing || formError === 'Please enter your full name.'
        ? 'name'
        : formError === 'Password must be at least 8 characters.'
          ? 'short'
          : null;
  const redirected = searchParams.get('notice');
  // Read from the session itself, so no other line shows in between.
  const arcieMoment = attempt > 0 && token
    ? 'done'
    : isLoading
      ? 'busy'
      : (complaint ??
        (passwordFocused
          ? 'password'
          : redirected === 'exists'
            ? 'exists'
            : redirected === 'oauth_failed' || redirected === 'oauth_cancelled'
              ? 'failed'
              : 'arrive'));

  return (
    <AccessTerminal
      guide={<AccessArcie signUp={isSignUp} moment={arcieMoment} />}
      transmission={
        isSignUp
          ? 'A new operator. Wonderful. Fill in the form and try not to set anything on fire before your first case.'
          : 'Identify yourself, operator. The Archive doesn’t open for strangers, and I’ve already cleaned up after one today.'
      }
    >
      <div className="ac-head" aria-hidden="true">
        ACTION LIST <span className="ac-slashes">{'////'}</span>
      </div>
      <h1 ref={headingRef} className="ac-title">
        <span className="ac-ul">{isSignUp ? 'R' : 'I'}</span>
        {isSignUp ? 'EGISTER OPERATOR' : 'DENTIFY OPERATOR'}
      </h1>
      <p className="ac-sub">
        {isSignUp
          ? 'Create your account. Join teams shipping infrastructure as diagrams.'
          : 'Welcome back. Sign in to your workspace.'}
      </p>

      {searchParams.get('notice') === 'signed-out-remotely' && !notification && (
        <div className="am">
          <div className="toast static" role="status">
            <b>SIGNED OUT</b>
            <span>This device was signed out from your account settings. Sign in again to keep playing.</span>
            <Link href={withRedirect('/login')}>SIGN IN</Link>
          </div>
        </div>
      )}

      {notice && !notification && (
        <div className="ac-msg ac-note" role="status">
          <span className="ac-msg-k" aria-hidden="true">
            i
          </span>
          <div>
            <span className="ac-msg-l">{'NOTE //'}</span>
            <p>{notice}</p>
          </div>
        </div>
      )}

      {notification && (
        <div ref={errorRef} className="ac-msg ac-err" role="alert">
          <span className="ac-msg-k" aria-hidden="true">
            !
          </span>
          <div>
            <span className="ac-msg-l">{'ERR //'}</span>
            <p>{notification}</p>
          </div>
        </div>
      )}

      <ol className="ac-list">
        <li className="ac-sel">
          <div className="ac-item">
            <span>
              <span className="ac-mk" aria-hidden="true">
                ▸
              </span>
              {isSignUp ? '1.CREATE ACCOUNT WITH EMAIL' : '1.SIGN IN WITH EMAIL'}
            </span>
          </div>
          <form
            onSubmit={handleSubmit}
            className="ac-form"
            aria-label={isSignUp ? 'Create account with email' : 'Sign in with email'}
          >
            {isSignUp && (
              <label className="ac-field">
                <span className="ac-lab">
                  <span>FULL NAME</span>
                </span>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setNameMissing(false);
                    setEdited(true);
                  }}
                  onInvalid={() => {
                    setNameMissing(true);
                    setEdited(false);
                  }}
                  placeholder="Richard Henricks"
                  className="ac-in"
                />
              </label>
            )}
            <label className="ac-field">
              <span className="ac-lab">
                <span>EMAIL ADDRESS</span>
              </span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="ac-in"
              />
            </label>
            <label className="ac-field">
              <span className="ac-lab">
                <span>PASSWORD</span>
                {!isSignUp && (
                  <Link href="/forgot-password" className="ac-link" data-arcie-say="forgot">
                    FORGOT?
                  </Link>
                )}
              </span>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setEdited(true);
                }}
                onFocus={() => setPasswordFocused(true)}
                onBlur={() => setPasswordFocused(false)}
                placeholder={isSignUp ? 'At least 8 characters' : '••••••••'}
                autoComplete={isSignUp ? 'new-password' : 'current-password'}
                className="ac-in"
              />
            </label>

            <button type="submit" disabled={isLoading} className="ac-go" aria-label={isLoading ? 'Working' : undefined}>
              {isLoading ? (
                <Spinner size={16} stroke={3} />
              ) : (
                <>
                  <span aria-hidden="true">▶</span> {isSignUp ? 'CREATE ACCOUNT' : 'SIGN IN'}
                </>
              )}
            </button>
          </form>
        </li>
        <li>
          <a className="ac-item" data-arcie-say="provider" href={buildOAuthLoginUrl('github', searchParams.get('redirect'))}>
            <span>2.CONTINUE WITH GITHUB</span>
            <GitHubMark />
          </a>
        </li>
        <li>
          <a className="ac-item" data-arcie-say="provider" href={buildOAuthLoginUrl('google', searchParams.get('redirect'))}>
            <span>3.CONTINUE WITH GOOGLE</span>
            <GoogleMark />
          </a>
        </li>
        <li>
          <Link className="ac-item" href={switchModeHref}>
            <span style={{ display: 'block' }}>
              <span className="ac-item-note">{isSignUp ? 'ALREADY HAVE AN ACCOUNT?' : 'NEW TO WHIPARC?'}</span>
              {isSignUp ? '4.SIGN IN' : '4.CREATE ACCOUNT'}
            </span>
            <span aria-hidden="true">›</span>
          </Link>
        </li>
      </ol>
    </AccessTerminal>
  );
}
