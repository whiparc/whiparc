// Pure rules behind the Arena account menu, kept apart from the components so
// they can be tested without a browser.

export type AccountView = 'home' | 'profile' | 'email' | 'signin' | 'password' | 'data' | 'notify' | 'sessions';

/**
 * The view an emailed link asks the menu to open (?account=), and the query
 * without it. Null when the address asks for none.
 */
export function readAccountLink(query: string): { view: AccountView; search: string } | null {
  const params = new URLSearchParams(query);
  const view = params.get('account');
  if (view !== 'notify' && view !== 'sessions') return null;
  params.delete('account');
  const rest = params.toString();
  return { view, search: rest ? `?${rest}` : '' };
}

/**
 * Where the plain "Sign in" links go. Without a `redirect`, a finished sign-in
 * lands on the old dashboard; the Arena's own sign-in resumes at Challenges.
 */
export const SIGN_IN_HREF = '/login?redirect=/arena/challenges';

/** The old dashboard: the way from the Arena into the existing workspace features. */
export const WORKSPACE_HREF = '/dashboard';

/** "Ada Lovelace" is AL; a single word gives its first two letters. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  const letters = words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[words.length - 1][0];
  return letters.toUpperCase();
}

/** The same comparison the API makes before it deletes an account. */
export function emailMatches(typed: string, email: string): boolean {
  return email !== '' && typed.trim().toLowerCase() === email.toLowerCase();
}

/** An account always keeps at least one way to sign in. */
export function canDisconnect(hasPassword: boolean, linkedCount: number): boolean {
  return hasPassword || linkedCount > 1;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

export function clockParts(now: Date): { hm: string; ss: string; date: string } {
  return {
    hm: `${pad2(now.getHours())}:${pad2(now.getMinutes())}`,
    ss: pad2(now.getSeconds()),
    date: `${pad2(now.getDate())}.${pad2(now.getMonth() + 1)}.${now.getFullYear()}`,
  };
}

interface Box {
  top: number;
  right: number;
  bottom: number;
}

/**
 * Where the menu sits on the screen glass: under the icon, its right edge 6px
 * past the icon's, never past the screen's own edge. `room` is the height left
 * under it.
 */
export function padPosition(icon: Box, screen: Box): { top: number; right: number; room: number } {
  const top = icon.bottom - screen.top + 8;
  return {
    top,
    right: Math.max(6, screen.right - icon.right - 6),
    room: screen.bottom - screen.top - top,
  };
}

export interface LinkNotice {
  /** The heading of the note box; null shows the text as an error line. */
  title: 'CONNECTED' | 'CANCELLED' | null;
  text: string;
}

const PROVIDER_NAMES = new Map([
  ['github', 'GitHub'],
  ['google', 'Google'],
]);

const LINK_ERRORS = new Map([
  ['already_linked', 'That account is already linked to a different Whiparc user.'],
  ['provider_linked', 'You already have a different account linked for that provider. Disconnect it first.'],
]);

/**
 * What the API put in the address after a Connect round-trip, and the query
 * without it. Null when the address carries no outcome.
 */
export function readLinkReturn(query: string): { notice: LinkNotice; search: string } | null {
  const params = new URLSearchParams(query);
  const name = PROVIDER_NAMES.get(params.get('linked') ?? '');
  const error = params.get('linkError');
  let notice: LinkNotice;
  if (error === 'cancelled') {
    notice = { title: 'CANCELLED', text: 'Nothing was connected.' };
  } else if (error !== null) {
    notice = { title: null, text: LINK_ERRORS.get(error) ?? 'Something went wrong while linking that provider. Please try again.' };
  } else if (name) {
    notice = { title: 'CONNECTED', text: `You can now sign in with ${name}.` };
  } else {
    return null;
  }
  params.delete('linked');
  params.delete('linkError');
  const rest = params.toString();
  return { notice, search: rest ? `?${rest}` : '' };
}
