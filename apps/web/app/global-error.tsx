'use client';

import { ErrorScreen } from './components/error/ErrorScreen';
import { errorInfo } from './components/error/errorStates';
import './globals.css';

// Stands in for the root layout when that itself throws, so it brings its own
// document and styles.
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        <title>Signal lost - Whiparc</title>
        <ErrorScreen error={errorInfo(error)} onRetry={retry} />
      </body>
    </html>
  );
}
