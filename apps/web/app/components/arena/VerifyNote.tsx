'use client';

import { useAuthStore } from '../../store/useAuthStore';
import { useVerificationStore } from '../../store/useVerificationStore';
import { Spinner } from './ArenaAccess';

/**
 * The verify strip's words in the account menu, under the email. It shares the
 * strip's resend and 60-second wait, and shows nothing once verified.
 */
export function VerifyNote() {
  const user = useAuthStore((s) => s.user);
  const { sending, sentNotice, errorNotice, cooldown, resend } = useVerificationStore();

  if (!user || user.email_verified) return null;

  return (
    <div className="p-vf" role="status">
      <div className="p-vf-l">
        <span className="p-vf-k" aria-hidden="true">
          !
        </span>
        VERIFY YOUR EMAIL
      </div>
      <p className="p-vf-t">
        We sent a verification link to <u>{user.email}</u>. Please verify your account to unlock all features.
      </p>
      {sentNotice && (
        <p className="p-vf-n ok">
          <span aria-hidden="true">✓ </span>
          {sentNotice}
        </p>
      )}
      {errorNotice && <p className="p-vf-n err">{errorNotice}</p>}
      <button
        type="button"
        className={`p-vf-go ${sending ? 'busy' : cooldown > 0 ? 'wait' : ''}`}
        onClick={resend}
        disabled={sending || cooldown > 0}
      >
        {sending && <Spinner size={12} stroke={3} />}
        {sending ? 'Sending...' : cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend Link'}
      </button>
    </div>
  );
}
