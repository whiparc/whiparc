import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from '../apiFetch';

const answer = (body: string, status: number, headers: Record<string, string> = {}) => {
  const fetchMock = vi.fn().mockResolvedValue(new Response(body, { status, headers }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

async function failure() {
  const result = await apiFetch('/api/x');
  if (result.ok) throw new Error('expected an error');
  return result.error;
}

afterEach(() => vi.unstubAllGlobals());

describe('apiFetch', () => {
  it('asks for JSON errors and sends the token', async () => {
    const fetchMock = answer('{"id":1}', 200);
    const result = await apiFetch('/api/x', { token: 't', headers: { 'Content-Type': 'application/json' } });
    expect(result).toEqual({ ok: true, data: { id: 1 } });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/api\/x$/);
    expect(init.headers.get('X-Whiparc-Errors')).toBe('json');
    expect(init.headers.get('Authorization')).toBe('Bearer t');
    expect(init.headers.get('Content-Type')).toBe('application/json');
  });

  it('accepts an empty answer', async () => {
    answer('', 200);
    expect(await apiFetch('/api/x')).toEqual({ ok: true, data: undefined });
  });

  it('reads a JSON error', async () => {
    answer(
      JSON.stringify({
        error: 'Locked.',
        code: 'CASE_LOCKED',
        status: 403,
        request_id: '7f3a21c9',
        details: { unlocks_after: { num: 7 } },
      }),
      403,
    );
    expect(await failure()).toMatchObject({
      code: 'CASE_LOCKED',
      status: 403,
      serverMessage: 'Locked.',
      requestId: '7f3a21c9',
      details: { unlocks_after: { num: 7 } },
    });
  });

  it('reads a plain-text error from an older API', async () => {
    answer('Too many exports.\n', 429, { 'X-Request-Id': 'abc' });
    expect(await failure()).toMatchObject({
      code: 'RATE_LIMITED',
      status: 429,
      serverMessage: 'Too many exports.',
      requestId: 'abc',
    });
  });

  it('does not repeat a proxy error page as the message', async () => {
    answer('<html><body>Bad gateway</body></html>', 502);
    const error = await failure();
    expect(error.code).toBe('UNAVAILABLE');
    expect(error.serverMessage).toBeUndefined();
  });

  it('reports a lost connection as NETWORK', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    expect(await failure()).toMatchObject({ code: 'NETWORK', status: 0 });
  });

  it('lets an aborted request throw', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('aborted', 'AbortError')));
    await expect(apiFetch('/api/x')).rejects.toThrow('aborted');
  });

  it('treats a success that is not JSON as a server fault', async () => {
    answer('<html></html>', 200);
    expect(await failure()).toMatchObject({ code: 'INTERNAL' });
  });
});
