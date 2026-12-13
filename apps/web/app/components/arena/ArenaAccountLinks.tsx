'use client';

import Link from 'next/link';
import { useAuthStore } from '../../store/useAuthStore';

// The home page links whose target depends on the session. The session lives in
// localStorage, so the server render uses the signed-out targets and the links
// update once the store has hydrated.

function useSignedIn() {
  const { user, hasHydrated } = useAuthStore();
  return hasHydrated && !!user;
}

/** "Start free": the sign-up screen (which switches to sign-in), or the dashboard. */
export function StartFreeLink() {
  const signedIn = useSignedIn();

  return (
    <Link
      href={signedIn ? '/dashboard' : '/login?mode=signup'}
      className="ar-btn"
      style={{ fontSize: 12, padding: '8px 16px', borderRadius: 6 }}
    >
      Start free
    </Link>
  );
}

/**
 * The way into the workspace editor for people who want to build their own
 * infrastructure instead of solving cases. Signed out, it goes through sign-in
 * and resumes at the workspace afterwards.
 */
export function WorkspaceLink() {
  const signedIn = useSignedIn();

  return (
    <Link href={signedIn ? '/workspace' : '/login?redirect=/workspace'} className="ar-ghost-btn">
      Open the workspace
    </Link>
  );
}
