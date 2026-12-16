'use client';

import { useEffect, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuthStore } from '../../store/useAuthStore';
import { AccessStatusScreen } from './ArenaAccess';
import { signUpThen } from './ArenaAccountLinks';
import { useAccountNotice } from './accountNotice';

/** A case file's own page: signed out, it shows a preview with a sign-in gate. */
const CASE_PREVIEW = /^\/arena\/archive\/[^/]+$/;

/**
 * Keeps signed-out visitors out of the Arena screens, including by typed or
 * bookmarked address. The one exception is a case file, which has a preview. The session lives in localStorage, so this can only run
 * in the browser: it controls what is shown, not what is downloaded. Anything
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
