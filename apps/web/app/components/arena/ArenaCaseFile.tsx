'use client';

import { useEffect, useState } from 'react';
import { ApiError } from '../../lib/apiFetch';
import { useAuthStore } from '../../store/useAuthStore';
import { ErrorScreen } from '../error/ErrorScreen';
import { AccessStatusScreen } from './ArenaAccess';
import { ArenaCaseIntro } from './ArenaCaseIntro';
import { ArenaHandle, handleWasSkipped } from './ArenaHandle';
import { useArenaMe } from './arenaApi';
import { caseStatus, type ArenaCase } from './arenaData';
import { useSampleCases } from './sampleProgress';

/**
 * Which face of a case file this visitor gets: the signed-out preview, the
 * sealed screen, or the file. It works from the sample data until the case
 * endpoints are wired up; they will answer with the same CASE_LOCKED error.
 */
export function ArenaCaseFile({ arenaCase }: { arenaCase: ArenaCase }) {
  // ArenaGate renders this only once the session is known.
  const token = useAuthStore((s) => s.token);
  const { me, loaded, load } = useArenaMe();
  const cases = useSampleCases();
  // Rendered only after the session loads, so the browser's storage is there to read.
  const [skipped] = useState(() => typeof window !== 'undefined' && handleWasSkipped());

  useEffect(() => {
    if (token && !loaded) void load(token);
  }, [token, loaded, load]);

  if (!token) return <ArenaCaseIntro arenaCase={arenaCase} preview />;

  // First visit: a public handle comes before the first case. "Not now" lets
  // the player browse unranked. If the profile cannot be loaded the case opens
  // as usual; the handle can be picked from the profile later.
  if (!loaded) return <AccessStatusScreen state="loading" />;
  if (me && me.handle === null && !skipped) return <ArenaHandle />;

  const known = cases.find((c) => c.slug === arenaCase.slug) ?? arenaCase;
  if (caseStatus(known, cases) === 'locked') {
    const current = cases.find((c) => caseStatus(c, cases) === 'current');
    const locked = new ApiError({
      code: 'CASE_LOCKED',
      status: 403,
      details: current && { unlocks_after: { num: current.num, slug: current.slug, title: current.title } },
    });
    return <ErrorScreen error={locked} sealed={{ num: arenaCase.num, title: arenaCase.title }} />;
  }

  return <ArenaCaseIntro arenaCase={arenaCase} />;
}
