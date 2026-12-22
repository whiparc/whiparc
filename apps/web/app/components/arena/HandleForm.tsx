'use client';

import Link from 'next/link';
import { useEffect, useId, useState, type FormEvent } from 'react';
import type { ApiError } from '../../lib/apiFetch';
import { useAuthStore } from '../../store/useAuthStore';
import { patchArenaMe, useArenaMe, type ArenaMe } from './arenaApi';
import { HANDLE_MAX, blockerNote, handleRules, type RuleState } from './handleLogic';
import { CheckIcon, Line } from './icons';
import './arenaScreens.css';

const RULE_COLOR: Record<RuleState, string> = { todo: '#8A6450', ok: '#22C55E', bad: '#F87171' };

/** What the server said when a save failed, shown as it came. */
function serverSentence(error: ApiError): string {
  if (error.serverMessage) return error.serverMessage;
  if (error.code === 'NETWORK') return 'Could not reach the server. Check your connection and try again.';
  return 'Something went wrong saving your handle. Please try again.';
}

export type HandleMoment = 'pick' | 'bad' | 'taken' | 'saved';

/**
 * The handle form of the "Pick your handle" screens, first visit and change
 * from the profile. The three rules tick as you type; the save is decided by
 * the server (PATCH /api/arena/me), and its message is shown word for word.
 */
export function HandleForm({
  mode,
  me,
  rankLabel,
  pointsLabel,
  onMoment,
  onSaved,
  onCancel,
  skipHref = '/arena/archive',
  onSkip,
}: {
  mode: 'pick' | 'change';
  me: ArenaMe | null;
  rankLabel: string;
  pointsLabel: string;
  onMoment?: (m: HandleMoment) => void;
  onSaved?: (me: ArenaMe) => void;
  /** Change mode: the Cancel button. */
  onCancel?: () => void;
  skipHref?: string;
  /** Pick mode: "Not now". */
  onSkip?: () => void;
}) {
  const token = useAuthStore((s) => s.token);
  const setMe = useArenaMe((s) => s.set);
  const inputId = useId();
  const errorId = useId();

  const change = mode === 'change';
  const [value, setValue] = useState(change ? (me?.handle ?? '') : '');
  const [onBoard, setOnBoard] = useState(me?.on_leaderboard ?? true);
  const [error, setError] = useState<{ message: string; code: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<ArenaMe | null>(null);

  const rules = handleRules(value);
  const anyBad = rules.some((r) => r.state === 'bad');

  useEffect(() => {
    if (saved) onMoment?.('saved');
    else if (error?.code === 'HANDLE_TAKEN') onMoment?.('taken');
    else if (error || anyBad) onMoment?.('bad');
    else onMoment?.('pick');
  }, [saved, error, anyBad, onMoment]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving || !token) return;
    if (value.length === 0) {
      setError({ code: 'HANDLE_INVALID', message: 'A handle is 3 to 20 characters: letters, digits and underscores, starting with a letter.' });
      return;
    }
    setSaving(true);
    setError(null);
    const body: { handle?: string; on_leaderboard?: boolean } = {};
    if (!change || value !== me?.handle) body.handle = value;
    if (!change || onBoard !== me?.on_leaderboard) body.on_leaderboard = onBoard;
    const res = await patchArenaMe(token, body);
    setSaving(false);
    if (!res.ok) {
      setError({ code: res.error.code, message: serverSentence(res.error) });
      return;
    }
    setMe(res.me);
    setSaved(res.me);
    onSaved?.(res.me);
  }

  if (saved) {
    return (
      <div className="ar-amber-card ar-rise" style={{ padding: change ? '26px 28px' : '30px 32px', maxWidth: change ? 640 : 560 }}>
        <span className="ar-kick" style={{ display: 'block', marginBottom: 12 }}>
          {change ? '* HANDLE CHANGED *' : '* HANDLE SAVED *'}
        </span>
        <h1 style={{ fontSize: 30, color: '#FFD4B0', overflowWrap: 'anywhere' }}>{saved.handle}</h1>
        <p style={{ fontSize: 13.5, lineHeight: 1.6, color: '#C98A64', margin: '12px 0 16px' }}>
          {change ? (
            <>
              Your handle is now <b style={{ color: '#FFD4B0' }}>{saved.handle}</b> everywhere: profile, leaderboard and results.
            </>
          ) : (
            <>
              Welcome to the Archive, <b style={{ color: '#FFD4B0' }}>{saved.handle}</b>. This is the name on the leaderboard from now on.
            </>
          )}
        </p>
        {!change && saved.on_leaderboard && (
          <div className="ar-row" style={{ gap: 8, marginBottom: 18 }}>
            <CheckIcon size={14} color="#22C55E" />
            <span className="ar-mono" style={{ fontSize: 10.5, fontWeight: 700, color: '#22C55E', letterSpacing: '0.08em' }}>
              ON THE LEADERBOARD
            </span>
          </div>
        )}
        <div className="ar-row" style={{ gap: 12, flexWrap: 'wrap' }}>
          {change ? (
            <>
              <button type="button" className="ar-ba" onClick={onCancel}>
                Back to profile
              </button>
              <button
                type="button"
                className="ar-bs"
                onClick={() => {
                  setSaved(null);
                  setValue(saved.handle ?? '');
                }}
              >
                Change it again
              </button>
            </>
          ) : (
            <Link href="/arena/archive" className="ar-ba">
              Open the Archive
            </Link>
          )}
        </div>
      </div>
    );
  }

  const note = blockerNote(me?.leaderboard_blockers, onBoard);

  return (
    <form
      className="ar-amber-card"
      onSubmit={submit}
      noValidate
      style={{ padding: change ? '26px 28px' : '30px 32px', maxWidth: change ? 640 : 560, width: '100%' }}
      aria-label={change ? 'Change your handle' : 'Pick your handle'}
    >
      <span className="ar-kick" style={{ display: 'block', marginBottom: 12 }}>
        {change ? '* PLAYER SETTINGS · PUBLIC HANDLE *' : '* FIRST VISIT · PUBLIC HANDLE *'}
      </span>
      <h1 style={{ fontSize: change ? 24 : 30, color: '#FFD4B0' }}>{change ? 'Change your handle' : 'Pick your handle'}</h1>
      <p style={{ fontSize: 13.5, lineHeight: 1.6, color: '#C98A64', margin: '12px 0 18px' }}>
        {change
          ? 'Your new handle shows everywhere at once. Your old one becomes free for anyone else to take.'
          : 'This is the only name other players see, on the leaderboard and in results. Your account name stays private.'}
      </p>

      <label htmlFor={inputId} className="ar-lab" style={{ display: 'block', marginBottom: 7 }}>
        HANDLE
      </label>
      <input
        id={inputId}
        className={`ar-field ${error ? 'ar-bad' : ''}`}
        value={value}
        maxLength={HANDLE_MAX}
        placeholder="e.g. shift_lead"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        onChange={(e) => {
          setValue(e.target.value);
          if (error) setError(null);
        }}
      />
      {error && (
        <div id={errorId} role="alert" className="ar-row" style={{ gap: 8, margin: '9px 0 0', alignItems: 'flex-start' }}>
          <Line d="M18 6L6 18M6 6l12 12" size={14} color="#F87171" width={2.5} />
          <span style={{ fontSize: 12, lineHeight: 1.5, color: '#F87171' }}>{error.message}</span>
        </div>
      )}

      <ul style={{ listStyle: 'none', margin: '14px 0 0', padding: 0 }} aria-label="Handle rules">
        {rules.map((r) => (
          <li key={r.id} className="ar-rule">
            <Line
              d={r.state === 'ok' ? 'M20 6L9 17l-5-5' : r.state === 'bad' ? 'M18 6L6 18M6 6l12 12' : 'M12 12h.01'}
              size={14}
              color={RULE_COLOR[r.state]}
              width={r.state === 'todo' ? 3 : 2.5}
            />
            <span>
              {r.label}
              <span className="ar-sr-only">{r.state === 'ok' ? ' (met)' : r.state === 'bad' ? ' (not met)' : ''}</span>
            </span>
          </li>
        ))}
      </ul>

      <div style={{ margin: '18px 0 0' }}>
        <span className="ar-lab" style={{ display: 'block', marginBottom: 7 }}>
          HOW OTHERS SEE YOU
        </span>
        <div
          className="ar-row ar-mono"
          style={{
            gap: 14,
            padding: '10px 14px',
            border: '1px dashed rgba(255,106,61,.3)',
            borderRadius: 8,
            fontSize: 12,
          }}
        >
          <span style={{ width: 34, color: '#A3826E' }}>{rankLabel}</span>
          <span style={{ flex: 1, minWidth: 0, fontWeight: 600, color: value ? '#FFD4B0' : '#6B4A38', overflowWrap: 'anywhere' }}>
            {value || 'your_handle'}
          </span>
          <span style={{ color: '#F59E0B', fontWeight: 700 }}>{pointsLabel}</span>
        </div>
      </div>

      <label className="ar-row" style={{ gap: 10, margin: '18px 0 0', fontSize: 12.5, color: '#FFD4B0', cursor: 'pointer' }}>
        <input
          type="checkbox"
          checked={onBoard}
          onChange={(e) => setOnBoard(e.target.checked)}
          style={{ width: 16, height: 16, accentColor: '#FF6A3D' }}
        />
        Show me on the public leaderboard
      </label>
      {note && (
        <p className="ar-note" style={{ margin: '8px 0 0' }}>
          {note}
        </p>
      )}

      <div className="ar-row" style={{ gap: 12, margin: '22px 0 0', flexWrap: 'wrap' }}>
        <button type="submit" className="ar-bp" disabled={saving} aria-disabled={saving}>
          {saving ? 'Saving' : change ? 'Save handle' : 'Save handle'}
        </button>
        {change ? (
          <button type="button" className="ar-bs" onClick={onCancel}>
            Cancel
          </button>
        ) : (
          <Link href={skipHref} className="ar-bs" onClick={onSkip}>
            Not now
          </Link>
        )}
      </div>
      <p className="ar-note" style={{ margin: '14px 0 0' }}>
        {change ? 'You can change it 10 times every 15 minutes.' : 'You can change it later from your profile.'}
      </p>
    </form>
  );
}
