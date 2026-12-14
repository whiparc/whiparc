'use client';

import { useEffect, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuthStore } from '../../store/useAuthStore';
import { AccessStatusScreen } from './ArenaAccess';
import { signUpThen } from './ArenaAccountLinks';
import { useAccountNotice } from './accountNotice';

/**
 * Keeps signed-out visitors out of the Arena screens, including by typed or
 * bookmarked address. The session lives in localStorage, so this can only run
 * in the browser: it controls what is shown, not what is downloaded. Anything
 * that must stay private has to be served by the API, which checks the token.
 */
export function ArenaGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { token, hasHydrated } = useAuthStore();
  const allowed = hasHydrated && !!token;

  // A rejected (expired or forged) token is cleared by fetchMe on load, which
  // lands here as signed out.
  // Signing out or deleting from the account menu goes home instead.
  useEffect(() => {
    if (hasHydrated && !token) router.replace(useAccountNotice.getState().leaving ? '/' : signUpThen(pathname));
  }, [hasHydrated, token, pathname, router]);

  if (!allowed) return <AccessStatusScreen state="loading" />;
  return children;
}
