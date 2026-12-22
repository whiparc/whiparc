import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ErrorScreen } from '../components/error/ErrorScreen';
import { oauthProvider } from '../components/error/errorStates';

export const metadata: Metadata = {
  title: 'Sign-in timed out - Whiparc',
  robots: { index: false },
};

type Query = Promise<{ [key: string]: string | string[] | undefined }>;

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/**
 * Where the API sends the browser when a sign-in cannot continue, as
 * /error?code=OAUTH_TIMEOUT&provider=google (apps/api/oauth.go). The only code it
 * sends so far is OAUTH_TIMEOUT; any other address is not a page.
 */
export default async function ErrorPage({ searchParams }: { searchParams: Query }) {
  const query = await searchParams;
  if (first(query.code) !== 'OAUTH_TIMEOUT') notFound();
  return <ErrorScreen error={{ code: 'OAUTH_TIMEOUT', status: 400 }} provider={oauthProvider(first(query.provider))} />;
}
