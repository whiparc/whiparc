import {
  COMMUNITY_CASES,
  COMMUNITY_DIFFICULTIES,
  MY_CASES,
  REVIEW_QUEUE,
  type CommunityCase,
  type CommunityDifficulty,
  type Submission,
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

/** Your cases and the staff queue, as the buttons on My cases leave them. */
export interface CommunityDesk {
  cases: Submission[];
  queue: typeof REVIEW_QUEUE;
}

export const SAMPLE_DESK: CommunityDesk = { cases: MY_CASES, queue: REVIEW_QUEUE };

/** The day the sample stamps on what you do here. */
const TODAY = 'Dec 22';

export function deleteDraft(desk: CommunityDesk, id: string): CommunityDesk {
  return { ...desk, cases: desk.cases.filter((c) => c.id !== id || c.status !== 'draft') };
}

/** A withdrawn case goes back to draft and leaves the queue. */
export function withdraw(desk: CommunityDesk, id: string): CommunityDesk {
  const item = desk.cases.find((c) => c.id === id && c.status === 'review');
  if (!item) return desk;
  const draft: Submission = {
    id: item.id,
    title: item.title,
    kind: item.kind,
    status: 'draft',
    when: 'SAVED JUST NOW · STEP 4 OF 4',
    timeline: [
      { label: 'STORY · CANVAS SEED', detail: 'Done' },
      { label: 'PRIVATE CHECKS', detail: 'Done' },
      { label: 'SEND FOR REVIEW', detail: 'Not yet', todo: true },
    ],
    note: 'Only you can see a draft.',
  };
  return {
    cases: desk.cases.map((c) => (c.id === id ? draft : c)),
    queue: desk.queue.filter((q) => q.title !== item.title),
  };
}

/** Accept, or Ask for changes. If the case is one of yours, it moves on too. */
export function review(desk: CommunityDesk, queueId: string, accept: boolean, note: string): CommunityDesk {
  const entry = desk.queue.find((q) => q.id === queueId);
  if (!entry) return desk;
  const day = TODAY.toUpperCase();
  const decide = (item: Submission): Submission => {
    const [sent] = item.timeline;
    const base = { id: item.id, title: item.title, kind: item.kind };
    if (!accept) {
      return {
        ...base,
        status: 'changes',
        when: `REVIEWER ANSWERED ${day}`,
        timeline: [sent, { label: 'CHANGES ASKED', detail: TODAY }, { label: 'RESEND', detail: 'Waiting on you', todo: true }],
        reviewerNote: note.trim() || undefined,
      };
    }
    const difficulty = item.kind.split(' · ')[1];
    return {
      ...base,
      status: 'accepted',
      when: `ACCEPTED ${day}`,
      timeline: [
        sent,
        { label: 'ACCEPTED', detail: `${TODAY} · difficulty kept at ${difficulty[0]}${difficulty.slice(1).toLowerCase()}` },
        { label: 'PUBLISHED', detail: 'With the next community drop, [DATE]', todo: true },
      ],
      note: 'Accepted cases are locked. Ask the reviewer if something needs fixing before it goes live.',
    };
  };
  return {
    cases: desk.cases.map((c) => (c.title === entry.title && c.status === 'review' ? decide(c) : c)),
    queue: desk.queue.filter((q) => q.id !== queueId),
  };
}
