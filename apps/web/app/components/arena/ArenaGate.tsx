'use client';

import { useEffect, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuthStore } from '../../store/useAuthStore';
import { AccessStatusScreen } from './ArenaAccess';
import { signUpThen } from './ArenaAccountLinks';
import { useAccountNotice } from './accountNotice';

/**
 * Pages a signed-out visitor may open: a case file shows a preview with a
 * sign-in gate, Plans is public, and so is the CLI install page (its pairing
 * step asks them to sign in) and the Team waitlist. Community cases are open to
 * read (My cases is not), and an unsubscribe link in an email has to work
 * without a session.
 */
const CASE_PREVIEW = /^\/arena\/(?:archive\/[^/]+|plans|cli|billing\/waitlist|community(?:\/(?!mine$)[^/]+)?|unsubscribe)$/;

/**
 * Keeps signed-out visitors out of the Arena screens, including by typed or
 * bookmarked address. The exceptions are listed above. The session lives in
 * localStorage, so this can only run in the browser: it controls what is shown, not what is downloaded. Anything
 * that must stay private has to be served by the API, which checks the token.
 */
export function ArenaGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { token, hasHydrated } = useAuthStore();
  const preview = CASE_PREVIEW.test(pathname);
  const allowed = hasHydrated && (!!token || preview);

  // A rejected (expired or forged) token is cleared by fetchMe on load, which
  // lands here as signed out.
  // Signing out or deleting from the account menu goes home instead.
  useEffect(() => {
    if (!hasHydrated || token) return;
    const { leaving } = useAccountNotice.getState();
    if (leaving || !preview) router.replace(leaving ? '/' : signUpThen(pathname));
  }, [hasHydrated, token, preview, pathname, router]);

  if (!allowed) return <AccessStatusScreen state="loading" />;
  return children;
}
