// AI Arcie in the browser (apps/api/arcie*.go). The written line shows at once;
// this reports what happened and holds the line the server sends back, if any.
// Signed out, turned off, or without a model server, it does nothing at all.

import { create } from 'zustand';
import { API_URL, arena } from './arenaClient';
import { useArcieStore } from './arcieStore';
import type { ArmsName, FaceName } from './arciePoses';

export type ArcieScreen = 'challenges' | 'archive' | 'case' | 'console' | 'profile';
export type ArcieKind = 'open' | 'validate_failed' | 'validate_passed' | 'run_failed' | 'run_passed' | 'idle';

/** At most one request in this long; the server has its own limit on lines. */
export const ARCIE_BATCH_MS = 10_000;

const SCREEN_MOMENTS: Record<string, ArcieKind> = {
  valFail: 'validate_failed',
  valFailAgain: 'validate_failed',
  valFailMany: 'validate_failed',
  valPass: 'validate_passed',
  fixed: 'validate_passed',
  checks: 'run_failed',
  passed: 'run_passed',
};

/** What a screen's moment means to the director: arriving, a result, or nothing. */
export function arcieKind(moment: string, arriving: boolean): ArcieKind | null {
  return SCREEN_MOMENTS[moment] ?? (arriving ? 'open' : null);
}

export interface ArcieSettings {
  ai_on: boolean;
  voice_on: boolean;
  ai_available: boolean;
  voice_available: boolean;
}

/** Where a line belongs: the screen and the turn of its Arcie that asked. */
export interface Asked {
  screen: ArcieScreen;
  kind: ArcieKind;
  turn: number;
}

export interface LiveLine extends Asked {
  line: string;
  arms: ArmsName;
  face: FaceName;
}

interface Live {
  token: string | null;
  settings: ArcieSettings | null;
  line: LiveLine | null;
}

export const useArcieLive = create<Live>(() => ({ token: null, settings: null, line: null }));

let socket: WebSocket | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let sentAt = 0;
let queue: Array<{ kind: ArcieKind }> = [];
let asked: (Asked & { caseSlug?: string }) | null = null;
// The last ask of each kind. A line takes seconds to write and speak, and he may
// have gone idle by the time it arrives.
let waiting: Partial<Record<ArcieKind, Asked>> = {};

function disconnect() {
  clearTimeout(timer);
  timer = undefined;
  socket?.close();
  socket = null;
  queue = [];
  asked = null;
  waiting = {};
  sentAt = 0;
}

/** Reads the player's settings once per session. */
export async function loadArcie(token: string | null): Promise<void> {
  if (useArcieLive.getState().token === token) return;
  disconnect();
  useArcieLive.setState({ token, settings: null, line: null });
  if (!token) return;
  const res = await arena<ArcieSettings>('/api/arcie/settings', { token });
  if (res.ok && useArcieLive.getState().token === token) apply(res.data);
}

function apply(settings: ArcieSettings) {
  useArcieLive.setState({ settings });
  useArcieStore.setState({ soundOn: settings.voice_on });
  if (!settings.ai_on) {
    disconnect();
    useArcieLive.setState({ line: null });
  }
}

export async function saveArcie(change: Partial<Pick<ArcieSettings, 'ai_on' | 'voice_on'>>): Promise<boolean> {
  const { token } = useArcieLive.getState();
  if (!token) return false;
  const res = await arena<ArcieSettings>('/api/arcie/settings', { token, method: 'PATCH', body: change });
  if (res.ok) apply(res.data);
  return res.ok;
}

function receive(data: string) {
  const msg = JSON.parse(data) as { kind: ArcieKind; line: string; arms: ArmsName; face: FaceName; audio?: string };
  // A line nobody on this screen asked for is dropped; the screen drops one
  // whose moment has passed.
  const ask = waiting[msg.kind];
  if (!ask) return;
  const { screen, kind, turn } = ask;
  useArcieLive.setState({ line: { screen, kind, turn, line: msg.line, arms: msg.arms, face: msg.face } });
  if (msg.audio && useArcieStore.getState().soundOn) {
    // Browsers refuse to play before the first click; the bubble still shows.
    void new Audio(`${API_URL}/api/arcie/audio/${encodeURIComponent(msg.audio)}`).play().catch(() => {});
  }
}

function flush() {
  clearTimeout(timer);
  timer = undefined;
  const { token } = useArcieLive.getState();
  if (!token || !asked || !queue.length || socket?.readyState !== WebSocket.OPEN) return;
  const events = queue.slice(-20);
  queue = [];
  sentAt = Date.now();
  void arena('/api/arcie/events', {
    token,
    method: 'POST',
    body: { screen: asked.screen, ...(asked.caseSlug ? { case: asked.caseSlug } : {}), events },
  });
}

/** Reports a moment on a screen. */
export function tellArcie(screen: ArcieScreen, kind: ArcieKind, turn: number, caseSlug?: string): void {
  const { token, settings } = useArcieLive.getState();
  if (!token || !settings?.ai_on || !settings.ai_available) return;
  if (asked && (asked.screen !== screen || asked.caseSlug !== caseSlug)) {
    queue = [];
    waiting = {};
  }
  asked = { screen, kind, turn, caseSlug };
  waiting[kind] = { screen, kind, turn };
  queue.push({ kind });
  if (!socket || socket.readyState > WebSocket.OPEN) {
    const url = `${API_URL.replace(/^http/, 'ws')}/api/ws/me?token=${encodeURIComponent(token)}`;
    socket = new WebSocket(url);
    // The line only reaches a socket that is already open, so the report waits for it.
    socket.onopen = flush;
    socket.onmessage = (m) => receive(String(m.data));
  }
  const wait = sentAt + ARCIE_BATCH_MS - Date.now();
  if (wait <= 0) flush();
  else timer ??= setTimeout(flush, wait);
}
