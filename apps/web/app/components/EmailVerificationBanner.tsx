'use client';

import React, { useEffect } from 'react';
import { Icon } from '@iconify/react';
import { useAuthStore } from '../store/useAuthStore';
import { useVerificationStore } from '../store/useVerificationStore';
import './arena/verify.css';

/**
 * Asks an unverified user to verify their email. `arena` is the amber strip
 * under the Arena top bar; without it, the banner on the dashboard and
 * workspace, which follow their own light and dark themes.
 */
export default function EmailVerificationBanner({ arena = false }: { arena?: boolean }) {
  const { user, fetchMe } = useAuthStore();
  const { sending, sentNotice, errorNotice, cooldown, resend } = useVerificationStore();

  const needsVerification = !!user && !user.email_verified;

  useEffect(() => {
    if (!needsVerification) return;

    // Check verification status with backend on mount
    fetchMe();

    // Check verification status whenever user switches back to this tab
    const onFocus = () => {
      fetchMe();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [needsVerification, fetchMe]);

  if (!user || user.email_verified) {
    return null;
  }

  const locked = sending || cooldown > 0;
  const label = sending ? 'Sending...' : cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend Link';

  if (arena) {
    return (
      <div className="ar-vb" role="status">
        <span className="ar-vb-k" aria-hidden="true">
          !
        </span>
        <div className="ar-vb-t">
          <span className="ar-vb-l">{'UNVERIFIED //'}</span>
          <p>
            <b>Verify your email:</b> We sent a verification link to <u>{user.email}</u>. Please verify your account to unlock all features.
          </p>
          {sentNotice && (
            <p className="ar-vb-n ok">
              <span aria-hidden="true">✓ </span>
              {sentNotice}
            </p>
          )}
          {errorNotice && <p className="ar-vb-n err">{errorNotice}</p>}
        </div>
        <button type="button" className={`ar-vb-go ${sending ? 'busy' : cooldown > 0 ? 'wait' : ''}`} onClick={resend} disabled={locked}>
          {sending && <Icon icon="lucide:loader-2" className="animate-spin" width={13} aria-hidden="true" />}
          {label}
        </button>
      </div>
    );
  }

  return (
    <div className="bg-amber-950/40 border-b border-amber-600/30 text-amber-200 px-4 py-2.5 text-xs md:text-sm flex flex-wrap items-center justify-between gap-2 shadow-sm">
      <div className="flex items-center gap-2">
        <Icon icon="lucide:alert-circle" className="w-4 h-4 text-amber-400 shrink-0" />
        <span>
          <strong className="font-semibold text-amber-300">Verify your email:</strong> We sent a verification link to{' '}
          <span className="underline decoration-amber-500/50">{user.email}</span>. Please verify your account to unlock all features.
        </span>
      </div>

      <div className="flex items-center gap-3">
        {sentNotice && (
          <span className="text-emerald-400 flex items-center gap-1 font-medium text-xs">
            <Icon icon="lucide:check" className="w-3.5 h-3.5" />
            {sentNotice}
          </span>
        )}
        {errorNotice && (
          <span className="text-rose-400 flex items-center gap-1 font-medium text-xs">
            <Icon icon="lucide:x" className="w-3.5 h-3.5" />
            {errorNotice}
          </span>
        )}
        <button
          onClick={resend}
          disabled={locked}
          className="px-2.5 py-1 bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/40 rounded transition-colors disabled:opacity-50 disabled:cursor-not-allowed font-medium text-xs flex items-center gap-1"
        >
          {sending && <Icon icon="lucide:loader-2" className="w-3 h-3 animate-spin" />}
          {label}
        </button>
      </div>
    </div>
  );
}
