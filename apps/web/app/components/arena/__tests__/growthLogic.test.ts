import { describe, expect, it } from 'vitest';
import { readAccountLink } from '../accountLogic';
import { closedOnCli, readCliOption } from '../cliSolveLogic';
import {
  SAMPLE_DESK,
  canSend,
  deleteDraft,
  readMyCasesQuery,
  readSubmitQuery,
  review,
  withdraw,
  type CommunityDesk,
} from '../communityLogic';
import { deviceRows } from '../deviceSessions';
import { SESSIONS } from '../arenaSample';
import { asksForTheAnswer, casePays, paidLabel, paidNote, readHintQuery, replyTo } from '../hintLogic';
import { readUnsubscribeQuery, unsubscribeCopy } from '../unsubscribeLogic';

describe('hints', () => {
  it('takes each hint off what the case pays', () => {
    expect(casePays(500, 0)).toBe('500');
    expect(casePays(500, 2)).toBe('500 − [COST 1] − [COST 2]');
    expect(paidLabel(500, 0)).toBe('500');
    expect(paidLabel(500, 1)).toBe('[500 − COST 1]');
    expect(paidNote(500, 1)).toBe('500 for the case, minus [COST 1] for one nudge.');
  });

  it('refuses to give the answer and charges nothing for asking', () => {
    expect(asksForTheAnswer('Just tell me the ANSWER')).toBe(true);
    expect(replyTo('just tell me the answer', 0)).toMatchObject({ label: 'NO ANSWERS', confirm: false });
    expect(replyTo('why is the target unhealthy?', 0)).toMatchObject({ label: 'ABOUT THAT', confirm: true });
  });

  it('reads the state from the address', () => {
    expect(readHintQuery('')).toEqual({ open: false, state: 'normal' });
    expect(readHintQuery('?hint=open')).toEqual({ open: true, state: 'normal' });
    expect(readHintQuery('?hint=free')).toEqual({ open: true, state: 'free' });
  });
});

describe('CLI solves', () => {
  it('is option A unless the address asks for B', () => {
    expect(readCliOption('')).toBe('a');
    expect(readCliOption('?cli=b')).toBe('b');
    expect(readCliOption('?cli=anything')).toBe('a');
  });

  it('marks only cases that were already closed', () => {
    expect(closedOnCli(1)).toBe(false);
    expect(closedOnCli(15)).toBe(false);
  });
});

describe('community cases', () => {
  it('can be sent only with the license accepted and the test not failing', () => {
    expect(canSend(true, false)).toBe(true);
    expect(canSend(false, false)).toBe(false);
    expect(canSend(true, true)).toBe(false);
  });

  it('reads the states from the address', () => {
    expect(readSubmitQuery('?test=fail')).toEqual({ testFails: true, noHandle: false });
    expect(readMyCasesQuery('?view=queue')).toMatchObject({ view: 'queue' });
    expect(readMyCasesQuery('?case=s2')).toMatchObject({ picked: 's2', open: true });
  });
});

describe('unsubscribe', () => {
  it('falls back to the first email and outcome', () => {
    expect(readUnsubscribeQuery('?kind=nope&state=nope')).toEqual({ kind: 'streak-reminder', state: 'one' });
    expect(readUnsubscribeQuery('?kind=weekly-summary&state=already')).toEqual({ kind: 'weekly-summary', state: 'already' });
  });

  it('names the email it turned off', () => {
    expect(unsubscribeCopy('one', 'streak-reminder').title).toBe('Streak reminders are off');
    expect(unsubscribeCopy('undone', 'weekly-summary').title).toBe('Weekly summaries are on again');
  });
});

describe('emailed account links', () => {
  it('opens only the two new views, and drops the parameter', () => {
    expect(readAccountLink('?account=notify')).toEqual({ view: 'notify', search: '' });
    expect(readAccountLink('?account=sessions&daily=done')).toEqual({ view: 'sessions', search: '?daily=done' });
    expect(readAccountLink('?account=data')).toBeNull();
    expect(readAccountLink('')).toBeNull();
  });
});

describe('signed-in devices', () => {
  it('keeps a device just signed out on the list, and drops one signed out earlier', () => {
    expect(deviceRows(SESSIONS, [], []).live).toBe(4);
    expect(deviceRows(SESSIONS, ['d2'], [])).toMatchObject({ live: 3 });
    expect(deviceRows(SESSIONS, ['d2'], []).rows).toHaveLength(4);
    expect(deviceRows(SESSIONS, [], ['d2']).rows).toHaveLength(3);
  });
});

describe('my cases and the review queue', () => {
  const find = (desk: CommunityDesk, id: string) => desk.cases.find((c) => c.id === id);

  it('deletes only a draft', () => {
    expect(find(deleteDraft(SAMPLE_DESK, 's1'), 's1')).toBeUndefined();
    expect(deleteDraft(SAMPLE_DESK, 's2').cases).toHaveLength(SAMPLE_DESK.cases.length);
  });

  it('sends a withdrawn case back to draft and out of the queue', () => {
    const desk = withdraw(SAMPLE_DESK, 's2');
    expect(find(desk, 's2')?.status).toBe('draft');
    expect(desk.queue.map((q) => q.id)).toEqual(['q2', 'q3']);
  });

  it('moves your case on when it is reviewed', () => {
    const accepted = review(SAMPLE_DESK, 'q1', true, '');
    expect(find(accepted, 's2')).toMatchObject({ status: 'accepted', when: 'ACCEPTED DEC 22' });
    expect(accepted.queue).toHaveLength(2);
    const sent = review(SAMPLE_DESK, 'q1', false, ' Break the seed. ');
    expect(find(sent, 's2')).toMatchObject({ status: 'changes', reviewerNote: 'Break the seed.' });
  });

  it('leaves your cases alone when the case is someone else’s', () => {
    expect(review(SAMPLE_DESK, 'q2', true, '').cases).toEqual(SAMPLE_DESK.cases);
  });
});
