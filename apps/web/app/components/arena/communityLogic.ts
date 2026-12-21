import {
  COMMUNITY_CASES,
  COMMUNITY_DIFFICULTIES,
  MY_CASES,
  type CommunityCase,
  type CommunityDifficulty,
} from './arenaSample';

/** The four steps of the submit form, in order. */
export const SUBMIT_STEPS = [
  { id: 1, name: 'STORY', about: 'Title, story, difficulty' },
  { id: 2, name: 'CANVAS SEED', about: 'Where players start' },
  { id: 3, name: 'PRIVATE CHECKS', about: 'Checks and solution' },
  { id: 4, name: 'SEND', about: 'Check and send' },
] as const;

export interface SubmitQuery {
  /** ?test=fail: the checks test finds nothing broken in the seed. */
  testFails: boolean;
  /** ?state=no-handle: the player has not picked a public handle. */
  noHandle: boolean;
}

export function readSubmitQuery(search: string): SubmitQuery {
  const params = new URLSearchParams(search);
  return { testFails: params.get('test') === 'fail', noHandle: params.get('state') === 'no-handle' };
}

/** Send for review needs the author's word, and a seed that fails a check. */
export function canSend(agreed: boolean, testFails: boolean): boolean {
  return agreed && !testFails;
}

export function difficultyPoints(difficulty: CommunityDifficulty): number {
  return COMMUNITY_DIFFICULTIES.find((d) => d.id === difficulty)!.points;
}

export function difficultyLabel(difficulty: CommunityDifficulty): string {
  return COMMUNITY_DIFFICULTIES.find((d) => d.id === difficulty)!.label;
}

export function findCommunityCase(slug: string): CommunityCase | undefined {
  return COMMUNITY_CASES.find((c) => c.slug === slug);
}

export interface MyCasesQuery {
  /** ?view=queue opens the staff review queue. */
  view: 'mine' | 'queue';
  /** ?case=s1 to s5 picks one of your cases; the third by default. */
  picked: string;
  /** Named in the address, so a phone opens on the case instead of the list. */
  open: boolean;
}

export function readMyCasesQuery(search: string): MyCasesQuery {
  const params = new URLSearchParams(search);
  const named = MY_CASES.find((c) => c.id === params.get('case'));
  return {
    view: params.get('view') === 'queue' ? 'queue' : 'mine',
    picked: named?.id ?? 's3',
    open: !!named,
  };
}
