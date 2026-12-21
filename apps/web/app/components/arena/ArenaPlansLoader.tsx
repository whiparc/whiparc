'use client';

import { useState } from 'react';
import { ArenaPlans } from './ArenaPlans';

/** Reads ?from=hosted (the link on the hosted-time card) once the page is in the browser. */
export function ArenaPlansLoader() {
  const [fromHosted] = useState(
    () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('from') === 'hosted',
  );
  return <ArenaPlans fromHosted={fromHosted} />;
}
