import { describe, expect, it } from 'vitest';
import { blockerNote, handleInitials, handleLooksValid, handleRules } from '../handleLogic';

describe('handleRules', () => {
  it('leaves every rule undecided while the field is empty', () => {
    expect(handleRules('').map((r) => r.state)).toEqual(['todo', 'todo', 'todo']);
  });

  it('ticks all three for a good handle', () => {
    expect(handleRules('shift_lead').map((r) => r.state)).toEqual(['ok', 'ok', 'ok']);
  });

  it('flags length, characters and first letter separately', () => {
    expect(handleRules('ab').map((r) => r.state)).toEqual(['bad', 'ok', 'ok']);
    expect(handleRules('a-bcd').map((r) => r.state)).toEqual(['ok', 'bad', 'ok']);
    expect(handleRules('9lives').map((r) => r.state)).toEqual(['ok', 'ok', 'bad']);
    expect(handleRules('a'.repeat(21))[0].state).toBe('bad');
  });
});

describe('handleLooksValid', () => {
  it('matches the server pattern at its edges', () => {
    expect(handleLooksValid('abc')).toBe(true);
    expect(handleLooksValid('a'.repeat(20))).toBe(true);
    expect(handleLooksValid('a'.repeat(21))).toBe(false);
    expect(handleLooksValid('ab')).toBe(false);
    expect(handleLooksValid('_abc')).toBe(false);
    expect(handleLooksValid('has space')).toBe(false);
  });
});

describe('handleInitials', () => {
  it('uses the first two letters of the handle, never the account name', () => {
    expect(handleInitials('shift_lead')).toBe('SH');
    expect(handleInitials(null)).toBe('?');
    expect(handleInitials(undefined, 'BP')).toBe('BP');
  });
});

describe('blockerNote', () => {
  it('explains an opt-out and an unverified email, and is silent otherwise', () => {
    expect(blockerNote([], false)).toMatch(/won't show on the public leaderboard/);
    expect(blockerNote(['email_unverified'], true)).toMatch(/Verify your email/);
    expect(blockerNote([], true)).toBeNull();
    expect(blockerNote(undefined, true)).toBeNull();
  });
});
