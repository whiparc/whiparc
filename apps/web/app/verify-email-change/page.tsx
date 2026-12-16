'use client';

import { useEffect, useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuthStore } from '../store/useAuthStore';
import { AccessStatusScreen, AccessTerminal } from '../components/arena/ArenaAccess';
import { AccessAction, AccessHeading, AccessLinkItem, AccessMessage, AccessWaiting } from '../components/arena/AccessCard';
import { HoldArcie } from '../components/arena/screenGuides';
import { EMAIL_CHANGE_SCRIPT } from '../components/arena/screenScripts';

function VerifyEmailChangeContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const token = searchParams.get('token');
  const { confirmEmailChange } = useAuthStore();

  const [status, setStatus] = useState<'confirming' | 'success' | 'error'>('confirming');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [newEmail, setNewEmail] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- no token to check, same idle-state pattern as verify-email's status effect
      setStatus('error');
      setErrorMessage('This link is missing a token.');
      return;
    }

    let isMounted = true;
    (async () => {
      const result = await confirmEmailChange(token);
      if (!isMounted) return;
      if (result.success) {
        setNewEmail(result.email ?? null);
        setStatus('success');
      } else {
        setStatus('error');
        setErrorMessage(result.error || 'This link is invalid or has expired.');
      }
    })();
    return () => {
      isMounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const moment =
    status === 'confirming'
      ? 'confirming'
      : status === 'success'
        ? newEmail
          ? 'updated'
          : 'updatedPlain'
        : token
          ? 'failed'
          : 'noToken';

  return (
    <AccessTerminal
      transmission="Change-of-address desk. Click the link from your new inbox and I’ll swap the email over."
      guide={<HoldArcie script={EMAIL_CHANGE_SCRIPT} moment={moment} />}
    >
      {status === 'confirming' && <AccessWaiting title="CONFIRMING" text="Confirming your new email..." />}

      {status === 'success' && (
        <>
          <AccessHeading title="EMAIL UPDATED">
            Email updated!{' '}
            {newEmail ? (
              <>
                Your account now signs in with <b>{newEmail}</b>.
              </>
            ) : (
              'Your account email has been updated.'
            )}
          </AccessHeading>
          <ol className="ac-list">
            <AccessAction label="BACK TO ACCOUNT" onClick={() => router.push('/account')} />
          </ol>
        </>
      )}

      {status === 'error' && (
        <>
          <AccessHeading title="CONFIRMATION FAILED">Confirmation failed</AccessHeading>
          <AccessMessage tone="err">{errorMessage}</AccessMessage>
          <ol className="ac-list">
            <AccessLinkItem n={1} label="BACK TO ACCOUNT" href="/account" />
          </ol>
        </>
      )}
    </AccessTerminal>
  );
}

export default function VerifyEmailChangePage() {
  return (
    <Suspense fallback={<AccessStatusScreen state="loading" />}>
      <VerifyEmailChangeContent />
    </Suspense>
  );
}
