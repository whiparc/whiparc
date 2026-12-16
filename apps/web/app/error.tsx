'use client';

import { ErrorScreen } from './components/error/ErrorScreen';
import { errorInfo } from './components/error/errorStates';

// What a page shows when it throws. Throwing an ApiError from a page's main
// load gets the screen for its code; anything else is a crash.
export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorScreen error={errorInfo(error)} onRetry={retry} />;
}
