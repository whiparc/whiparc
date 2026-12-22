// Which error screen an API code gets, and what that screen says. The words,
// buttons and Arcie's lines come from the "Errors - whole platform" page of the
// Arena design canvas.

import { ApiError } from '../../lib/apiFetch';
import { buildOAuthLoginUrl } from '../../lib/oauthRedirect';

export type ErrorStateKey =
  | 'server'
  | 'signin'
  | 'expired'
  | 'forbidden'
  | 'sealed'
  | 'notfound'
  | 'rate'
  | 'offline'
  | 'timeout';

const STATE_BY_CODE: Record<string, ErrorStateKey> = {
  INTERNAL: 'server',
  AUTH_REQUIRED: 'signin',
  SESSION_EXPIRED: 'expired',
  FORBIDDEN: 'forbidden',
  CASE_LOCKED: 'sealed',
  NOT_FOUND: 'notfound',
  CASE_NOT_FOUND: 'notfound',
  RATE_LIMITED: 'rate',
  UNAVAILABLE: 'offline',
  NETWORK: 'offline',
  OAUTH_TIMEOUT: 'timeout',
};

/** Anything not listed is shown as a server fault. */
export function errorState(code: string): ErrorStateKey {
  return Object.hasOwn(STATE_BY_CODE, code) ? STATE_BY_CODE[code] : 'server';
}

/**
 * A form or action the server refused. These get no full screen: the message
 * stays on the form.
 */
export function isFormError({ code, status }: { code: string; status: number }): boolean {
  if (['BAD_REQUEST', 'CONFLICT', 'INVALID'].includes(code)) return true;
  // A more specific code on the same statuses is still the form's to show.
  return !Object.hasOwn(STATE_BY_CODE, code) && [400, 409, 422].includes(status);
}

export interface ErrorInfo {
  code: string;
  status: number;
  serverMessage?: string;
  requestId?: string;
  details?: Record<string, unknown>;
}

/**
 * What to show for something a page threw. Anything that is not an ApiError is
 * a crash; for one raised on the server, Next's digest is the reference that
 * finds it in the logs.
 */
export function errorInfo(thrown: unknown): ErrorInfo {
  if (thrown instanceof ApiError) return thrown;
  const digest = (thrown as { digest?: unknown } | null | undefined)?.digest;
  return { code: 'INTERNAL', status: 500, requestId: typeof digest === 'string' ? digest : undefined };
}

export interface UnlockCase {
  num: number;
  slug: string;
  title: string;
}

/** `details.unlocks_after` of a CASE_LOCKED answer. */
export function unlocksAfter(details: ErrorInfo['details']): UnlockCase | undefined {
  const value = details?.unlocks_after as Partial<UnlockCase> | undefined;
  if (!value || typeof value.num !== 'number' || typeof value.slug !== 'string') return undefined;
  return { num: value.num, slug: value.slug, title: typeof value.title === 'string' ? value.title : '' };
}

/** A line of text; the `b` parts are drawn bright. */
export type Rich = Array<string | { b: string }>;

export type ErrorAction =
  | { kind: 'retry' | 'back'; label: string }
  /** `go` is the text on the solid button, when it is not the row's own. */
  | { kind: 'link'; label: string; href: string; note?: string; go?: string }
  /** A link that drops the saved sign-in first. */
  | { kind: 'auth'; label: string; href: string; note?: string };

export interface ErrorContent {
  state: ErrorStateKey;
  title: string;
  /** The heading tag on the branch monitor. */
  monitor: string;
  sub: Rich;
  tone: 'err' | 'note';
  message: Rich;
  transmission: string;
  /** `face` and `after` are only for a state whose action sends him off to do something. */
  arcie: { label: string; line: string; face?: 'curious' | 'half'; after?: { label: string; line: string } };
  actions: ErrorAction[];
}

export interface ErrorContext {
  error: ErrorInfo;
  signedIn: boolean;
  /** The signed-in address, for "No access". */
  email?: string;
  /** The address that failed, path and query. */
  here: string;
  /** The sealed case itself, which CASE_LOCKED does not carry. */
  sealed?: { num: number; title: string };
  /** The provider of an OAUTH_TIMEOUT, from the address. */
  provider?: string;
}

const pad = (num: number) => String(num).padStart(2, '0');

/** Where the Home button goes: signed out, the Arena would only ask to sign in. */
export function homeHref(signedIn: boolean): string {
  return signedIn ? '/arena/challenges' : '/';
}

/** The sign-in or sign-up page, coming back to `here` afterwards. */
export function signInHref(here: string, signUp = false): string {
  const query = new URLSearchParams();
  if (signUp) query.set('mode', 'signup');
  // Never send the visitor back to the sign-in page itself.
  if (here && !/^\/login(?=$|[/?])/.test(here)) query.set('redirect', here);
  const text = query.toString();
  return text ? `/login?${text}` : '/login';
}

const RETRY: ErrorAction = { kind: 'retry', label: 'TRY AGAIN' };
const BACK: ErrorAction = { kind: 'back', label: 'GO BACK' };

/** Providers a timed-out sign-in can name. */
export const OAUTH_PROVIDERS = { google: 'Google', github: 'GitHub' } as const;
export type OAuthProvider = keyof typeof OAUTH_PROVIDERS;

export function oauthProvider(value: string | null | undefined): OAuthProvider | undefined {
  return value && Object.hasOwn(OAUTH_PROVIDERS, value) ? (value as OAuthProvider) : undefined;
}

export function errorContent({ error, signedIn, email, here, sealed, provider }: ErrorContext): ErrorContent {
  const state = errorState(error.code);
  const home: ErrorAction = { kind: 'link', label: 'HOME', href: homeHref(signedIn) };

  switch (state) {
    case 'signin':
      return {
        state,
        title: 'SIGN IN TO CONTINUE',
        monitor: 'OPERATOR · UNKNOWN',
        sub: ['This page needs you signed in.'],
        tone: 'note',
        message: ['Sign in or create a free account, and we’ll bring you straight back here.'],
        transmission: "Previews are free. Everything else needs a name on the door. Sign in and I'll bring you right back.",
        arcie: { label: 'SIGN IN', line: "Sign in and it all opens. I'll hold the door. Well, the card." },
        actions: [
          { kind: 'auth', label: 'SIGN IN', href: signInHref(here) },
          { kind: 'auth', label: 'CREATE ACCOUNT', href: signInHref(here, true), note: 'NEW TO WHIPARC?' },
          BACK,
        ],
      };
    case 'expired':
      return {
        state,
        title: 'SESSION ENDED',
        monitor: 'OPERATOR · TIMED OUT',
        sub: ['You were signed out.'],
        tone: 'note',
        message: ['Sign in again to pick up where you left off.'],
        transmission:
          "Your session timed out while you weren't looking. Happens to the best of us. Sign in again and we carry on.",
        arcie: { label: 'SESSION ENDED', line: "You were signed out. Time does that. Sign in and we're back." },
        actions: [{ kind: 'auth', label: 'SIGN IN AGAIN', href: signInHref(here) }, BACK],
      };
    case 'forbidden':
      return {
        state,
        title: 'NO ACCESS',
        monitor: 'BRANCH · NOT YOURS',
        sub: email
          ? ['You’re signed in as ', { b: email }, ', but this belongs to another account or team.']
          : ['This belongs to another account or team.'],
        tone: 'err',
        message: [
          'You don’t have access to this page. Ask its owner to invite you, or switch to the account that has access.',
        ],
        transmission:
          "This branch belongs to someone else. I could peek, but then we'd both be in trouble. Ask the owner, or switch accounts.",
        arcie: { label: 'NO ACCESS', line: "Not yours. I read the name on the door. It isn't you." },
        actions: [home, { kind: 'auth', label: 'SWITCH ACCOUNT', href: signInHref(here) }, BACK],
      };
    case 'sealed': {
      const unlock = unlocksAfter(error.details);
      const open = unlock ? `Case ${pad(unlock.num)}` : 'the current case';
      return {
        state,
        title: 'CASE SEALED',
        monitor: sealed ? `BRANCH ${pad(sealed.num)} · SEALED` : 'BRANCH · SEALED',
        sub: sealed
          ? [`Case ${pad(sealed.num)} · `, { b: sealed.title }, ' isn’t open to you yet.']
          : ['This case isn’t open to you yet.'],
        tone: 'note',
        message: unlock
          ? [
              'Solve ',
              { b: unlock.title ? `${open} · ${unlock.title}` : open },
              ' first. Each case opens when you solve the one before it.',
            ]
          : ['Each case opens when you solve the one before it.'],
        transmission: `${sealed ? `Case ${pad(sealed.num)}` : 'This case'} is sealed. Cases open in order, and you skipped one. Bold. Wrong, but bold. Finish ${open} and this branch opens.`,
        arcie: { label: 'SEALED', line: `Sealed. Solve ${open} first. I don't make the rules. I just enjoy them.` },
        actions: [
          unlock
            ? { kind: 'link', label: `OPEN ${open.toUpperCase()}`, href: `/arena/archive/${encodeURIComponent(unlock.slug)}` }
            : { kind: 'link', label: 'OPEN THE CURRENT CASE', href: '/arena/archive' },
          { kind: 'link', label: 'BACK TO THE ARCHIVE', href: '/arena/archive' },
        ],
      };
    }
    case 'notfound': {
      const isCase = error.code === 'CASE_NOT_FOUND';
      const path = here.split('?')[0];
      const what = isCase ? 'a case' : 'anything';
      return {
        state,
        title: 'NOTHING HERE',
        monitor: 'BRANCH ?? · NOT ON RECORD',
        sub: path ? [`We couldn’t find ${what} at `, { b: path }, '.'] : [`We couldn’t find ${what} at this address.`],
        tone: 'err',
        message: ['It may have been deleted or moved, or the link is wrong.'],
        transmission:
          'I searched every branch for that address. Nothing. Either it was deleted, or the link took a wrong turn.',
        arcie: { label: 'NOT FOUND', line: 'Nothing here. I checked twice. Even behind the couch.' },
        actions: isCase
          ? [
              { kind: 'link', label: 'BROWSE CHALLENGES', href: '/arena/challenges' },
              { kind: 'link', label: 'THE ARCHIVE', href: '/arena/archive' },
            ]
          : [home, BACK],
      };
    }
    case 'timeout': {
      // The provider's consent page waited 10 minutes. Nothing on the account
      // changed, and starting the sign-in again takes seconds.
      const key = oauthProvider(provider);
      const name = key ? OAUTH_PROVIDERS[key] : 'Your sign-in';
      const first: ErrorAction = key
        ? {
            kind: 'link',
            label: 'TRY SIGN-IN AGAIN',
            go: `CONTINUE WITH ${name.toUpperCase()}`,
            href: buildOAuthLoginUrl(key),
          }
        : { kind: 'link', label: 'TRY SIGN-IN AGAIN', go: 'SIGN IN', href: signInHref('') };
      return {
        state,
        title: 'SIGN-IN TIMED OUT',
        monitor: 'HANDSHAKE · TIMED OUT',
        sub: [`${name} waited 10 minutes for you.`],
        tone: 'note',
        message: [
          `Nothing changed on your account. Start the sign-in again. If you’re still signed in to ${key ? name : 'your provider'}, it takes a few seconds.`,
        ],
        transmission: `You went to ${key ? name : 'your provider'} to sign in and the window waited ten minutes for you. Then it closed, as windows do. Nothing on your account changed. Start again and it takes seconds.`,
        arcie: {
          label: 'SIGN-IN TIMED OUT',
          line: `${key ? name : 'Your provider'} waited ten minutes, then gave up on you. Rude, but fair. Start again, it takes seconds.`,
          face: 'half',
          after: { label: 'TRIED AGAIN', line: "Off you go. Quicker this time. I'll be right here." },
        },
        actions: [first, { kind: 'link', label: 'USE EMAIL INSTEAD', href: signInHref('') }, BACK],
      };
    }
    case 'rate':
      return {
        state,
        title: 'SLOW DOWN',
        monitor: 'REQUESTS · JAMMED',
        sub: ['Too many requests in a short time.'],
        tone: 'note',
        message: [error.serverMessage || 'Please wait a few minutes before trying again.'],
        transmission: 'Easy there. You pressed that more times than I blink. The server needs a breather. So do I.',
        arcie: { label: 'TOO FAST', line: 'Whoa. Too many at once. Count to sixty with me.' },
        actions: [RETRY, BACK],
      };
    case 'offline':
      return {
        state,
        title: 'NO SIGNAL',
        monitor: 'LINK · NO SIGNAL',
        sub: ['We couldn’t reach Whiparc.'],
        tone: 'err',
        message: ['Check your connection. If it’s fine, Whiparc may be down for a moment.'],
        transmission:
          "No signal from the server. Wiggle your Wi-Fi, or give us a minute. I'd wiggle my antenna, but it won't help.",
        arcie: { label: 'NO SIGNAL', line: 'No signal. Not even static. Check your connection?' },
        actions: [RETRY, BACK],
      };
    case 'server': {
      // A code the web does not know shows what the server said about it.
      const unknown = error.code !== 'INTERNAL';
      return {
        state,
        title: 'SIGNAL LOST',
        monitor: 'MAIN LINE · SIGNAL LOST',
        sub: ['Something broke on our side, not yours.'],
        tone: 'err',
        message: [(unknown && error.serverMessage) || 'We couldn’t load this page. Try again in a moment.'],
        transmission:
          "Our signal dropped. Not your fault. Probably not mine either, but I'm a TV, so I'm used to the blame. Try again in a moment.",
        arcie: { label: 'SIGNAL LOST', line: "That one's on us. Give it a second and try again." },
        actions: unknown ? [RETRY, BACK] : [RETRY, BACK, home],
      };
    }
  }
}
