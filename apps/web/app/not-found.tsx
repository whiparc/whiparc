'use client';

import { useSyncExternalStore } from 'react';
import { findCase } from './components/arena/arenaData';
import { ErrorScreen } from './components/error/ErrorScreen';

const noSubscription = () => () => {};

/** Whether the unknown address is a case file that is not on record. */
function useMissingCase(): boolean {
  return useSyncExternalStore(
    noSubscription,
    () => {
      const slug = window.location.pathname.match(/^\/arena\/archive\/([^/]+)/)?.[1];
      return !!slug && !findCase(slug);
    },
    // The 404 page is prerendered without an address.
    () => false,
  );
}

export default function NotFound() {
  const missingCase = useMissingCase();
  return <ErrorScreen error={{ code: missingCase ? 'CASE_NOT_FOUND' : 'NOT_FOUND', status: 404 }} />;
}
