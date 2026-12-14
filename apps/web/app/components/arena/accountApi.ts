// The account endpoints the auth store does not wrap: sign-in methods and the
// password link. Everything else goes through useAuthStore.
import { buildOAuthLoginUrl } from '../../lib/oauthRedirect';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8080';

export type Provider = 'github' | 'google';

export interface Identity {
  provider: Provider;
  email: string;
}

export interface SignInMethods {
  hasPassword: boolean;
  identities: Identity[];
}

async function call(token: string, path: string, method: string, fallback: string): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { method, headers: { Authorization: `Bearer ${token}` } });
  } catch {
    throw new Error('Cannot connect to the server. Check your connection and try again.');
  }
  if (!res.ok) throw new Error((await res.text()).trim() || fallback);
  return res;
}

export async function fetchSignInMethods(token: string): Promise<SignInMethods> {
  const res = await call(token, '/api/auth/identities', 'GET', 'Could not load your sign-in methods.');
  return res.json();
}

export async function unlinkProvider(token: string, provider: Provider): Promise<void> {
  await call(token, `/api/auth/identities/${provider}`, 'DELETE', 'Could not disconnect that provider.');
}

/** The address that starts linking a provider: a single-use ticket, never the token. */
export async function providerLinkUrl(token: string, provider: Provider, returnTo: string): Promise<string> {
  const res = await call(token, '/api/auth/link-ticket', 'POST', 'Could not start connecting that provider.');
  const { ticket } = (await res.json()) as { ticket: string };
  return buildOAuthLoginUrl(provider, returnTo, ticket);
}

export async function requestPasswordLink(token: string): Promise<void> {
  await call(token, '/api/auth/password/request-reset', 'POST', 'Could not send the link. Please try again.');
}
