import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../lib/apiFetch';
import {
  errorContent,
  errorInfo,
  errorState,
  isFormError,
  oauthProvider,
  signInHref,
  type ErrorContext,
} from '../errorStates';

const content = (code: string, status: number, extra: Partial<ErrorContext> = {}, serverMessage?: string) =>
  errorContent({ error: { code, status, serverMessage }, signedIn: true, here: '/projects/x?tab=1', ...extra });

const labels = (c: ReturnType<typeof content>) => c.actions.map((a) => a.label);
const plain = (parts: ReturnType<typeof content>['message']) =>
  parts.map((p) => (typeof p === 'string' ? p : p.b)).join('');

describe('errorState', () => {
  it.each([
    ['INTERNAL', 'server'],
    ['AUTH_REQUIRED', 'signin'],
    ['SESSION_EXPIRED', 'expired'],
    ['FORBIDDEN', 'forbidden'],
    ['CASE_LOCKED', 'sealed'],
    ['NOT_FOUND', 'notfound'],
    ['CASE_NOT_FOUND', 'notfound'],
    ['RATE_LIMITED', 'rate'],
    ['UNAVAILABLE', 'offline'],
    ['NETWORK', 'offline'],
    ['SOMETHING_NEW', 'server'],
    ['toString', 'server'],
  ])('maps %s to %s', (code, state) => {
    expect(errorState(code)).toBe(state);
  });
});

describe('form errors', () => {
  it('keeps 400, 409 and 422 on the form', () => {
    expect(isFormError({ code: 'BAD_REQUEST', status: 400 })).toBe(true);
    expect(isFormError({ code: 'CONFLICT', status: 409 })).toBe(true);
    expect(isFormError({ code: 'INVALID', status: 422 })).toBe(true);
    expect(isFormError({ code: 'EMAIL_TAKEN', status: 409 })).toBe(true);
  });

  it('gives everything else a screen', () => {
    expect(isFormError({ code: 'FORBIDDEN', status: 403 })).toBe(false);
    expect(isFormError({ code: 'INTERNAL', status: 500 })).toBe(false);
    expect(isFormError({ code: 'NETWORK', status: 0 })).toBe(false);
  });
});

describe('errorContent', () => {
  it.each([
    ['INTERNAL', 500, 'SIGNAL LOST', ['TRY AGAIN', 'GO BACK', 'HOME']],
    ['AUTH_REQUIRED', 401, 'SIGN IN TO CONTINUE', ['SIGN IN', 'CREATE ACCOUNT', 'GO BACK']],
    ['SESSION_EXPIRED', 401, 'SESSION ENDED', ['SIGN IN AGAIN', 'GO BACK']],
    ['FORBIDDEN', 403, 'NO ACCESS', ['HOME', 'SWITCH ACCOUNT', 'GO BACK']],
    ['NOT_FOUND', 404, 'NOTHING HERE', ['HOME', 'GO BACK']],
    ['CASE_NOT_FOUND', 404, 'NOTHING HERE', ['BROWSE CHALLENGES', 'THE ARCHIVE']],
    ['RATE_LIMITED', 429, 'SLOW DOWN', ['TRY AGAIN', 'GO BACK']],
    ['UNAVAILABLE', 503, 'NO SIGNAL', ['TRY AGAIN', 'GO BACK']],
    ['NETWORK', 0, 'NO SIGNAL', ['TRY AGAIN', 'GO BACK']],
    ['SOMETHING_NEW', 418, 'SIGNAL LOST', ['TRY AGAIN', 'GO BACK']],
  ])('%s has its title and buttons', (code, status, title, buttons) => {
    const c = content(code, status);
    expect(c.title).toBe(title);
    expect(labels(c)).toEqual(buttons);
  });

  it('shows the server sentence only for unknown codes and rate limits', () => {
    expect(plain(content('SOMETHING_NEW', 418, {}, 'Teapot.').message)).toBe('Teapot.');
    expect(plain(content('RATE_LIMITED', 429, {}, 'One export an hour.').message)).toBe('One export an hour.');
    expect(plain(content('INTERNAL', 500, {}, 'pq: syntax error').message)).not.toContain('pq');
    expect(plain(content('FORBIDDEN', 403, {}, 'row 7 owner mismatch').message)).not.toContain('row 7');
  });

  it('comes back to the same address after signing in', () => {
    const [signIn, create] = content('AUTH_REQUIRED', 401).actions;
    expect(signIn).toMatchObject({ kind: 'auth', href: '/login?redirect=%2Fprojects%2Fx%3Ftab%3D1' });
    expect(create).toMatchObject({ href: '/login?mode=signup&redirect=%2Fprojects%2Fx%3Ftab%3D1' });
  });

  it('never returns to the sign-in page itself', () => {
    expect(signInHref('/login')).toBe('/login');
    expect(signInHref('/login?mode=signup', true)).toBe('/login?mode=signup');
    expect(signInHref('/logins')).toBe('/login?redirect=%2Flogins');
  });

  it('sends Home to the landing page when signed out', () => {
    expect(content('NOT_FOUND', 404, { signedIn: false }).actions[0]).toMatchObject({ href: '/' });
    expect(content('NOT_FOUND', 404).actions[0]).toMatchObject({ href: '/arena/challenges' });
  });

  it('names the case that opens a sealed one', () => {
    const c = errorContent({
      error: {
        code: 'CASE_LOCKED',
        status: 403,
        details: { unlocks_after: { num: 7, slug: 'the-pipeline-is-on-fire', title: 'The Pipeline Is On Fire' } },
      },
      signedIn: true,
      here: '/arena/archive/zero-trust-zero-downtime',
      sealed: { num: 8, title: 'Zero Trust, Zero Downtime' },
    });
    expect(c.monitor).toBe('BRANCH 08 · SEALED');
    expect(plain(c.sub)).toBe('Case 08 · Zero Trust, Zero Downtime isn’t open to you yet.');
    expect(plain(c.message)).toContain('Solve Case 07 · The Pipeline Is On Fire first.');
    expect(c.actions[0]).toMatchObject({ label: 'OPEN CASE 07', href: '/arena/archive/the-pipeline-is-on-fire' });
  });

  it('still works when a sealed answer carries no details', () => {
    const c = content('CASE_LOCKED', 403);
    expect(labels(c)).toEqual(['OPEN THE CURRENT CASE', 'BACK TO THE ARCHIVE']);
  });
});

describe('errorInfo', () => {
  it('keeps an ApiError as it is', () => {
    const error = new ApiError({ code: 'FORBIDDEN', status: 403, requestId: '7f3a21c9' });
    expect(errorInfo(error)).toBe(error);
  });

  it('treats anything else as a crash, with the digest as its reference', () => {
    expect(errorInfo(Object.assign(new Error('boom'), { digest: '12345' }))).toEqual({
      code: 'INTERNAL',
      status: 500,
      requestId: '12345',
    });
    expect(errorInfo('boom')).toMatchObject({ code: 'INTERNAL', status: 500 });
    expect(errorInfo(null)).toMatchObject({ code: 'INTERNAL' });
  });
});

describe('OAUTH_TIMEOUT', () => {
  const timeout = (provider?: string) =>
    errorContent({ error: { code: 'OAUTH_TIMEOUT', status: 400 }, signedIn: false, here: '/error', provider });

  it('maps the API code to the timeout state', () => {
    expect(errorState('OAUTH_TIMEOUT')).toBe('timeout');
    expect(timeout().state).toBe('timeout');
  });

  it('names Google or GitHub and offers that provider first', () => {
    const google = timeout('google');
    expect(google.title).toBe('SIGN-IN TIMED OUT');
    expect(google.sub.join(' ')).toContain('Google');
    expect(google.actions[0]).toMatchObject({ label: 'TRY SIGN-IN AGAIN', go: 'CONTINUE WITH GOOGLE' });
    expect(timeout('github').actions[0]).toMatchObject({ go: 'CONTINUE WITH GITHUB' });
    expect(labels(google)).toEqual(['TRY SIGN-IN AGAIN', 'USE EMAIL INSTEAD', expect.any(String)]);
  });

  it('falls back to the plain sign-in page for an unknown provider', () => {
    const unknown = timeout('facebook');
    expect(unknown.actions[0]).toMatchObject({ go: 'SIGN IN' });
    expect(unknown.sub.join(' ')).toContain('Your sign-in');
    expect(oauthProvider('github')).toBe('github');
    expect(oauthProvider('toString')).toBeUndefined();
    expect(oauthProvider(null)).toBeUndefined();
  });

  it('gives Arcie a line for trying again', () => {
    expect(timeout('google').arcie?.after?.label).toBe('TRIED AGAIN');
  });
});
