import { describe, expect, it } from 'vitest';
import { BILLING_SCRIPT } from '../screenScripts';
import {
  canPay,
  checkoutMoment,
  join,
  manageMoment,
  railFor,
  readCycle,
  readJoined,
  readPhase,
  readProblem,
  readSubscription,
  renewsLine,
  summaryRows,
  validEmail,
  waitlistMoment,
} from '../billingLogic';

describe('checkout', () => {
  it('reads the switches and defaults to a monthly pick', () => {
    expect(readCycle('yearly')).toBe('yearly');
    expect(readCycle('weekly')).toBe('monthly');
    expect(readPhase('pay')).toBe('pay');
    expect(readPhase('processing')).toBe('pick');
    expect(readProblem('declined')).toBe('declined');
    expect(readProblem('x')).toBeNull();
  });

  it('keeps processing on the PAY step', () => {
    expect(railFor('pick')).toEqual(['now', 'todo', 'todo']);
    expect(railFor('processing')).toEqual(['done', 'now', 'todo']);
    expect(railFor('done')).toEqual(['done', 'done', 'done']);
  });

  it('lists the yearly saving only for a yearly plan', () => {
    expect(summaryRows('monthly').map((r) => r.label)).toEqual(['Pro, 1 month', 'Tax ([COUNTRY])']);
    const yearly = summaryRows('yearly');
    expect(yearly.map((r) => r.label)).toEqual(['Pro, 1 year', 'Yearly saving', 'Tax ([COUNTRY])']);
    expect(yearly[1].good).toBe(true);
    expect(renewsLine('yearly')).toContain('every year');
    expect(renewsLine('monthly')).toContain('every month');
  });

  it('allows paying only on the pay step with the form up', () => {
    expect(canPay('pay', null)).toBe(true);
    expect(canPay('pay', 'declined')).toBe(true);
    expect(canPay('pay', 'down')).toBe(false);
    expect(canPay('processing', null)).toBe(false);
    expect(canPay('pick', null)).toBe(false);
  });

  it('chooses a line for each state and stays quiet where the board has none', () => {
    expect(checkoutMoment('pick', null, false)).toBe('pick');
    expect(checkoutMoment('pay', null, false)).toBe('pay');
    expect(checkoutMoment('pay', 'declined', false)).toBe('declined');
    expect(checkoutMoment('processing', null, false)).toBe('processing');
    expect(checkoutMoment('done', null, false)).toBe('done');
    expect(checkoutMoment('pay', 'down', false)).toBe('quiet');
    expect(checkoutMoment('pick', null, true)).toBe('quiet');
  });
});

describe('manage billing', () => {
  it('reads the plan state', () => {
    expect(readSubscription('cancelled')).toBe('cancelled');
    expect(readSubscription('pastdue')).toBe('pastdue');
    expect(readSubscription('zzz')).toBe('active');
  });

  it('picks the line for each state', () => {
    const base = { state: 'active' as const, confirming: false, yearlyAsked: false, resumed: false };
    expect(manageMoment(base)).toBe('active');
    expect(manageMoment({ ...base, confirming: true })).toBe('confirm');
    expect(manageMoment({ ...base, state: 'cancelled' })).toBe('cancelled');
    expect(manageMoment({ ...base, resumed: true })).toBe('resumed');
    expect(manageMoment({ ...base, state: 'pastdue' })).toBe('quiet');
  });
});

describe('waitlist', () => {
  it('checks the email shape', () => {
    expect(validEmail('lead@yourcompany.example')).toBe(true);
    expect(validEmail(' a@b.co ')).toBe(true);
    expect(validEmail('lead@yourcompany')).toBe(false);
    expect(validEmail('lead yourcompany.example')).toBe(false);
    expect(validEmail('')).toBe(false);
  });

  it('keeps the first date for a repeat join, whatever the case', () => {
    const first = join({}, 'Lead@Co.example', 'Dec 20');
    expect(first).toMatchObject({ repeat: false, date: 'Dec 20' });
    const again = join(first.joined, ' lead@co.example ', 'Dec 21');
    expect(again).toMatchObject({ repeat: true, date: 'Dec 20' });
  });

  it('reads a saved list and ignores a broken one', () => {
    expect(readJoined('{"a@b.co":"Dec 1"}')).toEqual({ 'a@b.co': 'Dec 1' });
    expect(readJoined('{"a@b.co":3}')).toEqual({});
    expect(readJoined('not json')).toEqual({});
    expect(readJoined('[1]')).toEqual({});
    expect(readJoined(null)).toEqual({});
  });

  it('says a line for the form, a bad address and a join, and none for a repeat', () => {
    expect(waitlistMoment({ joined: false, repeat: false, bad: false })).toBe('form');
    expect(waitlistMoment({ joined: false, repeat: false, bad: true })).toBe('bad');
    expect(waitlistMoment({ joined: true, repeat: false, bad: false })).toBe('joined');
    expect(waitlistMoment({ joined: true, repeat: true, bad: false })).toBe('quiet');
  });
});

describe('billing Arcie', () => {
  it('has every moment the logic can ask for', () => {
    const wanted = ['pick', 'pay', 'processing', 'done', 'declined', 'active', 'confirm', 'cancelled', 'resumed', 'form', 'bad', 'joined', 'quiet'];
    for (const key of wanted) expect(BILLING_SCRIPT.moments[key], key).toBeDefined();
  });

  it('says nothing for the quiet state', () => {
    expect(BILLING_SCRIPT.moments.quiet.line).toBe('');
  });
});
