'use client';

import { useEffect, useRef, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useAuthStore } from '../store/useAuthStore';
import { AccessStatusScreen, AccessTerminal } from '../components/arena/ArenaAccess';
import { AccessAction, AccessHeading, AccessLinkItem, AccessMessage, AccessWaiting } from '../components/arena/AccessCard';
import { HoldArcie } from '../components/arena/screenGuides';
import { VERIFY_SCRIPT } from '../components/arena/screenScripts';

function VerifyEmailContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token');
  const { verifyEmail, resendVerification, user } = useAuthStore();

  const [status, setStatus] = useState<'verifying' | 'success' | 'error' | 'idle'>(token ? 'verifying' : 'idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [resendStatus, setResendStatus] = useState<string | null>(null);
  const [isResending, setIsResending] = useState(false);
  const [alreadyVerified, setAlreadyVerified] = useState(false);

  // One verification request per token. The link is single-use, so a second
  // request (React StrictMode re-running this effect in dev, or the store
  // identity changing) would fail with "already used" and overwrite the
  // success the first one already produced.
  const startedForToken = useRef<string | null>(null);

  useEffect(() => {
    if (!token || startedForToken.current === token) return;
    startedForToken.current = token;

    (async () => {
      const result = await verifyEmail(token);
      if (result.success) {
        setStatus('success');
      } else if (useAuthStore.getState().user?.email_verified) {
        // The link is single-use and already spent, but the signed-in account
        // is verified — typically verified another way in the meantime
        // (accepting a team invite verifies the invited address). Telling
        // them "failed" and offering a resend would just be confusing.
        setAlreadyVerified(true);
        setStatus('success');
      } else {
        setStatus('error');
        setErrorMessage(result.error || 'Verification failed. The link may have expired or is invalid.');
      }
    })();
  }, [token, verifyEmail]);

  const handleResend = async () => {
    setIsResending(true);
    setResendStatus(null);
    const result = await resendVerification();
    setIsResending(false);
    if (result.success) {
      setResendStatus('A new verification email has been sent. Check your inbox or server logs.');
    } else if ((result.error || '').toLowerCase().includes('already verified')) {
      // Not a failure from the person's point of view — the goal state
      // (verified) is already true, so say that instead of "Verification Failed".
      setAlreadyVerified(true);
      setStatus('success');
    } else {
      setErrorMessage(result.error || 'Failed to resend verification email.');
    }
  };

  const moment =
    status === 'verifying'
      ? 'verifying'
      : status === 'success'
        ? alreadyVerified
          ? 'already'
          : 'verified'
        : status === 'idle'
          ? 'noLink'
          : isResending
            ? 'resending'
            : resendStatus
              ? 'resent'
              : user
                ? 'failed'
                : 'signedOut';

  return (
    <AccessTerminal
      transmission="Verification desk. One click from your inbox and the whole Arena opens up."
      guide={<HoldArcie script={VERIFY_SCRIPT} moment={moment} />}
    >
      {status === 'verifying' && <AccessWaiting title="VERIFYING" text="Verifying your email..." />}

      {status === 'success' && (
        <>
          <AccessHeading title={alreadyVerified ? 'ALREADY VERIFIED' : 'EMAIL VERIFIED'}>
            {alreadyVerified
              ? 'Already verified. This email is already verified — there is nothing more to do.'
              : 'Email verified. Your account is verified. You now have full access to Whiparc.'}
          </AccessHeading>
          <ol className="ac-list">
            <AccessAction label="ARENA" href="/arena/challenges" />
          </ol>
        </>
      )}

      {status === 'error' && (
        <>
          <AccessHeading title="VERIFICATION FAILED">Verification failed</AccessHeading>
          <AccessMessage tone="err">{errorMessage}</AccessMessage>
          {resendStatus && <AccessMessage tone="ok">{resendStatus}</AccessMessage>}
          <ol className="ac-list">
            {user ? (
              <AccessAction label="RESEND VERIFICATION EMAIL" onClick={handleResend} busy={isResending} />
            ) : (
              <AccessAction label="SIGN IN TO RESEND THE LINK" href="/login" />
            )}
            <AccessLinkItem n={2} label="ARENA" href="/arena/challenges" />
          </ol>
        </>
      )}

      {status === 'idle' && (
        <>
          <AccessHeading title="VERIFY YOUR EMAIL">
            Verify your email. Check your inbox (or the API logs in local development) for the verification link.
          </AccessHeading>
          <ol className="ac-list">
            <AccessAction label="ARENA" href="/arena/challenges" />
          </ol>
        </>
      )}
    </AccessTerminal>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={<AccessStatusScreen state="loading" />}>
      <VerifyEmailContent />
    </Suspense>
  );
}
