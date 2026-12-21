import { describe, expect, it } from 'vitest';
import { readAccountLink } from '../accountLogic';
import { closedOnCli, readCliOption } from '../cliSolveLogic';
import { canSend, readMyCasesQuery, readSubmitQuery } from '../communityLogic';
import { deviceRows } from '../deviceSessions';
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
    expect(deviceRows([], []).live).toBe(4);
    expect(deviceRows(['d2'], [])).toMatchObject({ live: 3 });
    expect(deviceRows(['d2'], []).rows).toHaveLength(4);
    expect(deviceRows([], ['d2']).rows).toHaveLength(3);
  });
});
