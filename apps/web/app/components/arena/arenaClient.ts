// Typed calls to the Arena API (apps/api/arena_*.go). Every screen that shows
// Arena data reads it through here.

import { apiFetch, type ApiResult } from '../../lib/apiFetch';

export const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8080';

/** One call. `body` is sent as JSON; a 204 answers with `data` undefined. */
export function arena<T>(
  path: string,
  { token, method = 'GET', body }: { token?: string | null; method?: string; body?: unknown } = {},
): Promise<ApiResult<T>> {
  return apiFetch<T>(path, {
    token: token ?? undefined,
    method,
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
}

/* ------------------------------------------------------------------ cases */

export interface ApiCase {
  slug: string;
  num: number;
  title: string;
  category: string;
  difficulty: string;
  points: number;
  hosted_free: boolean;
  pass_rate?: number;
  status?: 'solved' | 'current' | 'locked';
}

export interface CaseList {
  cases: ApiCase[];
  daily?: { slug: string; bonus: number; resets_at: string };
}

export const getCases = () => arena<CaseList>('/api/arena/cases');

/* ---------------------------------------------------------------- console */

export type NodeKind = 'aws_vpc' | 'aws_subnet' | 'aws_security_group' | 'aws_instance.web_server' | 'aws_s3_bucket';

export interface CanvasNode {
  id: string;
  position: { x: number; y: number };
  data: { label: string; parameters: Record<string, unknown> };
}

export interface CanvasEdge {
  id: string;
  source: string;
  target: string;
}

export interface Canvas {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
}

export type CheckKind = 'graph' | 'policy' | 'live';

export interface CheckInfo {
  id: string;
  label: string;
  kind: CheckKind;
}

export interface CheckOutcome extends CheckInfo {
  status: 'pass' | 'fail' | 'pending';
  detail?: string;
}

export interface CheckReport {
  mode: 'validate' | 'run';
  canvas_version: number;
  passed: number;
  total: number;
  results: CheckOutcome[];
}

export type HintLevelId = 'nudge' | 'pointer' | 'walkthrough';

export interface HintState {
  costs: number[];
  taken: Array<{ level: HintLevelId; text: string; cost: number }>;
}

export interface ConsoleData {
  attempt: {
    id: string;
    status: string;
    canvas: Canvas;
    canvas_version: number;
    validates: number;
    runs: number;
  };
  case: ApiCase & {
    scenario: string;
    criteria: unknown[];
    incident_log: Array<{ text: string; error?: boolean }>;
  };
  closed: boolean;
  rules: { locked_nodes: string[] | null; allowed_node_types: string[] | null };
  checks: CheckInfo[];
  last_result: CheckReport | null;
  hints: HintState;
  terraform: string;
  terraform_error?: string;
}

const attemptPath = (id: string, tail = '') => `/api/arena/attempts/${encodeURIComponent(id)}${tail}`;

export const startAttempt = (token: string, slug: string) =>
  arena<ConsoleData>(`/api/arena/cases/${encodeURIComponent(slug)}/attempts`, { token, method: 'POST' });

export const getAttempt = (token: string, id: string) => arena<ConsoleData>(attemptPath(id), { token });

export const saveCanvas = (token: string, id: string, canvas: Canvas, version: number) =>
  arena<{ canvas_version: number; terraform: string; terraform_error?: string }>(attemptPath(id, '/canvas'), {
    token,
    method: 'PUT',
    body: { canvas, version },
  });

export const validateAttempt = (token: string, id: string, version: number) =>
  arena<{ result: CheckReport; validates: number }>(attemptPath(id, '/validate'), {
    token,
    method: 'POST',
    body: { version },
  });

export const runAttempt = (token: string, id: string, version: number) =>
  arena<{ run_id: string }>(attemptPath(id, '/run'), { token, method: 'POST', body: { version } });

export const resetAttempt = (token: string, id: string) =>
  arena<ConsoleData>(attemptPath(id, '/reset'), { token, method: 'POST' });

export const takeHint = (token: string, id: string, level: HintLevelId) =>
  arena<HintState>(attemptPath(id, '/hints'), { token, method: 'POST', body: { level } });

/* ------------------------------------------------------------------- runs */

export interface RunResult {
  status: 'passed' | 'failed' | 'error';
  passed?: number;
  total?: number;
  message?: string;
  seconds?: number;
  points_gained?: number;
  awards?: Array<{ kind: string; points: number }>;
  season_points?: { before: number; after: number };
  rank?: { before: number | null; after: number | null };
  streak?: number;
  unlocked?: { slug: string; num: number; title: string };
}

export type RunEvent =
  | { seq: number; type: 'stage'; data: { stage: string; detail: string } }
  | { seq: number; type: 'log'; data: { lines: string[] } }
  | { seq: number; type: 'check'; data: CheckOutcome }
  | { seq: number; type: 'result'; data: RunResult };

/**
 * Follows a run's events until the result. A dropped socket is reopened from the
 * last event seen; where sockets do not get through, the same events are read
 * with plain GETs. Returns a function that stops following.
 */
export function followRun(token: string, runId: string, onEvent: (e: RunEvent) => void): () => void {
  let after = 0;
  let stopped = false;
  let socket: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;

  const take = (e: RunEvent) => {
    if (stopped || e.seq <= after) return;
    after = e.seq;
    onEvent(e);
    if (e.type === 'result') stop();
  };

  function stop() {
    stopped = true;
    clearTimeout(timer);
    socket?.close();
  }

  async function poll() {
    const res = await arena<{ events: RunEvent[] }>(`/api/arena/runs/${encodeURIComponent(runId)}?after=${after}`, { token });
    if (res.ok) res.data.events?.forEach(take);
    if (!stopped) timer = setTimeout(poll, 2000);
  }

  function open() {
    const url = `${API_URL.replace(/^http/, 'ws')}/api/ws/runs/${encodeURIComponent(runId)}?after=${after}&token=${encodeURIComponent(token)}`;
    socket = new WebSocket(url);
    socket.onopen = () => socket?.send(JSON.stringify({ logs: true }));
    socket.onmessage = (m) => {
      failures = 0;
      take(JSON.parse(String(m.data)) as RunEvent);
    };
    socket.onclose = () => {
      if (stopped) return;
      failures += 1;
      if (failures > 2) void poll();
      else timer = setTimeout(open, 1000);
    };
  }

  open();
  return stop;
}
