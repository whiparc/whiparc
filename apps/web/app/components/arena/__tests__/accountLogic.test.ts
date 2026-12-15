import { describe, expect, it } from 'vitest';
import {
  SIGN_IN_HREF,
  WORKSPACE_HREF,
  canDisconnect,
  clockParts,
  emailMatches,
  initialsOf,
  padPosition,
  readLinkReturn,
} from '../accountLogic';
import { isSafeRedirectPath } from '../../../lib/oauthRedirect';

describe('initialsOf', () => {
  it('takes the first and last word', () => {
    expect(initialsOf('Ada Lovelace')).toBe('AL');
    expect(initialsOf('  ada   king  lovelace ')).toBe('AL');
  });

  it('takes two letters of a single word, and copes with none', () => {
    expect(initialsOf('grace')).toBe('GR');
    expect(initialsOf('x')).toBe('X');
    expect(initialsOf('   ')).toBe('?');
  });
});

describe('emailMatches', () => {
  it('ignores case and outer spaces, like the API', () => {
    expect(emailMatches('  Ada@Example.test ', 'ada@example.test')).toBe(true);
  });

  it('stays locked for anything else', () => {
    expect(emailMatches('ada@example.tes', 'ada@example.test')).toBe(false);
    expect(emailMatches('', '')).toBe(false);
  });
});

describe('canDisconnect', () => {
  it('never removes the last way to sign in', () => {
    expect(canDisconnect(false, 1)).toBe(false);
    expect(canDisconnect(false, 2)).toBe(true);
    expect(canDisconnect(true, 1)).toBe(true);
  });
});

describe('readLinkReturn', () => {
  it('reports a connected provider and keeps the rest of the query', () => {
    expect(readLinkReturn('?tab=2&linked=github')).toEqual({
      notice: { title: 'CONNECTED', text: 'You can now sign in with GitHub.' },
      search: '?tab=2',
    });
  });

  it('words an error, including one it does not know', () => {
    expect(readLinkReturn('?linkError=already_linked')?.notice).toEqual({
      title: null,
      text: 'That account is already linked to a different Whiparc user.',
    });
    expect(readLinkReturn('?linkError=nope')).toMatchObject({ notice: { title: null }, search: '' });
  });

  it('does not treat a cancel as an error', () => {
    expect(readLinkReturn('?linkError=cancelled')?.notice).toEqual({ title: 'CANCELLED', text: 'Nothing was connected.' });
  });

  it('ignores an ordinary address and a made-up provider', () => {
    expect(readLinkReturn('')).toBeNull();
    expect(readLinkReturn('?linked=toString')).toBeNull();
  });
});

describe('clockParts', () => {
  it('pads the time and date', () => {
    expect(clockParts(new Date(2026, 0, 5, 7, 4, 9))).toEqual({ hm: '07:04', ss: '09', date: '05.01.2026' });
  });
});

describe('padPosition', () => {
  const screen = { top: 40, right: 1000, bottom: 840 };

  it('hangs under the icon, 6px past its right edge', () => {
    expect(padPosition({ top: 50, right: 960, bottom: 94 }, screen)).toEqual({ top: 62, right: 34, room: 738 });
  });

  it('stays on the screen when the icon is at its edge', () => {
    expect(padPosition({ top: 50, right: 998, bottom: 94 }, screen).right).toBe(6);
  });
});

describe('sign-in and workspace targets', () => {
  it('sends a plain sign-in to the Arena, not the old dashboard', () => {
    const url = new URL(SIGN_IN_HREF, 'http://localhost');
    expect(url.pathname).toBe('/login');
    expect(url.searchParams.get('redirect')).toBe('/arena/challenges');
    // The login page and the OAuth hand-back only honour redirects this accepts.
    expect(isSafeRedirectPath(url.searchParams.get('redirect'))).toBe(true);
  });

  it('opens the old dashboard from the account menu', () => {
    expect(WORKSPACE_HREF).toBe('/dashboard');
  });
});
