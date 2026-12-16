'use client';

import { ApiError } from '../../lib/apiFetch';
import { useAuthStore } from '../../store/useAuthStore';
import { ErrorScreen } from '../error/ErrorScreen';
import { ArenaCaseIntro } from './ArenaCaseIntro';
import { CASES, caseStatus, type ArenaCase } from './arenaData';

/**
 * Which face of a case file this visitor gets: the signed-out preview, the
 * sealed screen, or the file. It works from the sample data until the case
 * endpoints are wired up; they will answer with the same CASE_LOCKED error.
 */
export function ArenaCaseFile({ arenaCase }: { arenaCase: ArenaCase }) {
  // ArenaGate renders this only once the session is known.
  const token = useAuthStore((s) => s.token);

  if (!token) return <ArenaCaseIntro arenaCase={arenaCase} preview />;

  if (caseStatus(arenaCase) === 'locked') {
    const current = CASES.find((c) => caseStatus(c) === 'current');
    const locked = new ApiError({
      code: 'CASE_LOCKED',
      status: 403,
      details: current && { unlocks_after: { num: current.num, slug: current.slug, title: current.title } },
    });
    return <ErrorScreen error={locked} sealed={{ num: arenaCase.num, title: arenaCase.title }} />;
  }

  return <ArenaCaseIntro arenaCase={arenaCase} />;
}
