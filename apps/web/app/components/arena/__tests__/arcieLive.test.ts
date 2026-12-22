import { describe, expect, it } from 'vitest';
import { arcieKind } from '../arcieLive';

describe('arcieKind', () => {
  it('names results whenever they happen', () => {
    expect(arcieKind('valFail', false)).toBe('validate_failed');
    expect(arcieKind('checks', false)).toBe('run_failed');
    expect(arcieKind('passed', true)).toBe('run_passed');
  });

  it('counts any other first moment as opening the screen, and later ones as nothing', () => {
    expect(arcieKind('ready', true)).toBe('open');
    expect(arcieKind('hard', false)).toBeNull();
    expect(arcieKind('running', false)).toBeNull();
  });
});
