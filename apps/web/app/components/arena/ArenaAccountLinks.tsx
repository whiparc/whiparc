'use client';

import Link from 'next/link';
import type { ComponentProps } from 'react';
import { useAuthStore } from '../../store/useAuthStore';

// Arena links whose target depends on the session. The session lives in
// localStorage, so the server render uses the signed-out targets and the links
// update once the store has hydrated.

function useSignedIn() {
  const { user, hasHydrated } = useAuthStore();
  return hasHydrated && !!user;
}

/** Sign-up (which switches to sign-in), resuming at `path` afterwards. */
export function signUpThen(path: string) {
  return `/login?mode=signup&redirect=${path}`;
}

/**
 * A link to an Arena screen, used by the top bar and the home page buttons.
 * Signed out, it goes straight to sign-up for that screen. ArenaGate enforces
 * the same rule for anyone who opens the address directly.
 */
export function ArenaLink({ href, ...props }: Omit<ComponentProps<typeof Link>, 'href'> & { href: string }) {
  const signedIn = useSignedIn();

  return <Link href={signedIn ? href : signUpThen(href)} {...props} />;
}

/**
 * The way into building your own infrastructure instead of solving cases. For
 * now that is the dashboard, where a project opens in the workspace editor.
 * Signed out, it goes through sign-in and resumes at the dashboard.
 */
export function WorkspaceLink({ className = 'ar-ghost-btn' }: { className?: string }) {
  const signedIn = useSignedIn();

  return (
    <Link href={signedIn ? '/dashboard' : '/login?redirect=/dashboard'} className={className}>
      Open the workspace
    </Link>
  );
}
