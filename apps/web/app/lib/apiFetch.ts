// The fetch helper for new code that talks to the Whiparc API. It asks for
// errors as JSON (X-Whiparc-Errors: json) and hands every failure back as an
// ApiError, which ErrorScreen knows how to draw. Older callers keep using
// fetch and reading the plain-text body.
//
// The API must allow the header for cross-origin requests; an API without
// that support fails the preflight, which shows up here as NETWORK.

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8080';

export const ERROR_FORMAT_HEADER = 'X-Whiparc-Errors';

export interface ApiErrorInit {
  code: string;
  /** HTTP status; 0 when the server never answered. */
  status: number;
  /** The server's own sentence, when it sent one. */
  serverMessage?: string;
  requestId?: string;
  details?: Record<string, unknown>;
}

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly serverMessage?: string;
  readonly requestId?: string;
  readonly details?: Record<string, unknown>;

  constructor({ code, status, serverMessage, requestId, details }: ApiErrorInit) {
    super(serverMessage || (status ? `Request failed (${status})` : 'Could not reach the server'));
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.serverMessage = serverMessage;
    this.requestId = requestId;
    this.details = details;
  }
}

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiError };

/** The code for an error answer that does not carry one. */
export function codeForStatus(status: number): string {
  switch (status) {
    case 400:
      return 'BAD_REQUEST';
    case 401:
      return 'AUTH_REQUIRED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'NOT_FOUND';
    case 409:
      return 'CONFLICT';
    case 422:
      return 'INVALID';
    case 429:
      return 'RATE_LIMITED';
    // A proxy in front of a server that is restarting answers 502 or 504.
    case 502:
    case 503:
    case 504:
      return 'UNAVAILABLE';
    case 500:
      return 'INTERNAL';
    default:
      return `HTTP_${status}`;
  }
}

const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined);

async function readError(response: Response): Promise<ApiError> {
  const raw = (await response.text().catch(() => '')).trim();
  let body: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') body = parsed as Record<string, unknown>;
  } catch {
    // Not JSON: an older API, or a proxy's own error page.
  }
  const isPage = raw.startsWith('<');
  return new ApiError({
    code: text(body?.code) ?? codeForStatus(response.status),
    status: response.status,
    serverMessage: body ? text(body.error) : isPage ? undefined : text(raw),
    requestId: text(body?.request_id) ?? response.headers.get('X-Request-Id') ?? undefined,
    details: body?.details && typeof body.details === 'object' ? (body.details as Record<string, unknown>) : undefined,
  });
}

/**
 * Calls `path` on the API. A request the caller aborts still throws, so it is
 * never mistaken for a lost connection.
 */
export async function apiFetch<T>(
  path: string,
  { token, headers, ...init }: RequestInit & { token?: string | null } = {},
): Promise<ApiResult<T>> {
  const sent = new Headers(headers);
  sent.set(ERROR_FORMAT_HEADER, 'json');
  if (token) sent.set('Authorization', `Bearer ${token}`);

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, { ...init, headers: sent });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    return { ok: false, error: new ApiError({ code: 'NETWORK', status: 0 }) };
  }

  if (!response.ok) return { ok: false, error: await readError(response) };

  try {
    const raw = await response.text();
    return { ok: true, data: (raw ? JSON.parse(raw) : undefined) as T };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    return {
      ok: false,
      error: new ApiError({
        code: 'INTERNAL',
        status: response.status,
        requestId: response.headers.get('X-Request-Id') ?? undefined,
      }),
    };
  }
}
