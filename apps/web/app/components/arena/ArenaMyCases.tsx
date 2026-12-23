'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuthStore } from '../../store/useAuthStore';
import { ArenaFrame } from './ArenaFrame';
import { ArenaNav } from './ArenaNav';
import { useArenaMe } from './arenaApi';
import { CommunityTabs, CreditChip } from './CommunityParts';
import {
  decideSubmission,
  mySubmissions,
  reviewQueue,
  withdrawSubmission,
  type ApiSubmission,
} from './arenaCommunityApi';
import { SUBMISSION_LABEL, type SubmissionStatus } from './arenaSample';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toUpperCase();

const TAG_CLASS: Record<SubmissionStatus, string> = {
  draft: 'ar-com-draft',
  review: 'ar-com-review-tag',
  changes: 'ar-com-changes',
  accepted: 'ar-com-accepted',
  published: 'ar-com-published',
};

function StatusTag({ status }: { status: SubmissionStatus }) {
  return <span className={`ar-tag ${TAG_CLASS[status]}`}>{SUBMISSION_LABEL[status]}</span>;
}

function Detail({ item, handle, onWithdraw }: { item: ApiSubmission; handle: string; onWithdraw: () => void }) {
  return (
    <>
      <div className="ar-com-row">
        <StatusTag status={item.status} />
        <span className="ar-mono" style={{ fontSize: 10, color: '#A3826E' }}>
          {item.difficulty} · {item.category}
        </span>
      </div>
      <h2>{item.title}</h2>
      <p className="ar-note">
        Last changed {day(item.updated_at)}
        {item.sent_at ? ` · sent for review ${day(item.sent_at)}` : ''}
      </p>
      {item.reviewer_note && (
        <div className="ar-com-priv ar-com-red">
          <div>
            <div className="ar-kick" style={{ color: '#F87171' }}>
              FROM THE REVIEWER
            </div>
            <p className="ar-note">{item.reviewer_note}</p>
          </div>
        </div>
      )}
      {(item.status === 'draft' || item.status === 'changes') && (
        <div className="ar-com-actions">
          <Link href={`/arena/community/submit?id=${item.id}`} className="ar-bp">
            {item.status === 'draft' ? 'Continue editing' : 'Edit and resend'}
          </Link>
        </div>
      )}
      {item.status === 'review' && (
        <div className="ar-com-actions">
          <button type="button" className="ar-bs" onClick={onWithdraw}>
            Withdraw
          </button>
        </div>
      )}
      {item.status === 'published' && item.slug && (
        <div className="ar-com-row">
          <CreditChip author={handle} />
          <Link href={`/arena/community/${item.slug}`} className="ar-bs">
            View the case
          </Link>
        </div>
      )}
    </>
  );
}

type Decision = 'accept' | 'changes' | 'publish';

function Queue({ queue, onDecide }: { queue: ApiSubmission[]; onDecide: (id: string, action: Decision, note: string) => void }) {
  // The note belongs to the case that is open, the first in the queue.
  const [note, setNote] = useState('');
  return (
    <div className="ar-card ar-com-queue">
      <div className="ar-com-list-head">
        <span className="ar-lab">REVIEW QUEUE · {queue.length}</span>
        <span className="ar-tag ar-t-kind">ARENA STAFF ONLY</span>
      </div>
      {queue.map((item, i) => (
        <div key={item.id} className="ar-com-q" data-open={i === 0 ? '' : undefined}>
          <div className="ar-com-q-head">
            <div className="ar-com-item-text">
              <span className="ar-com-strong">{item.title}</span>
              <span className="ar-mono ar-com-when">
                {item.author} · {item.difficulty} · {SUBMISSION_LABEL[item.status]}
              </span>
            </div>
            {item.test?.ok && <span className="ar-tag ar-t-pass">CHECKS TEST OK</span>}
          </div>
          {i === 0 && item.status === 'accepted' && (
            <div className="ar-com-row" style={{ gap: 8, marginTop: 12 }}>
              <button type="button" className="ar-ba" onClick={() => onDecide(item.id, 'publish', '')}>
                Publish
              </button>
            </div>
          )}
          {i === 0 && item.status === 'review' && (
            <>
              <label style={{ display: 'block', marginTop: 12 }}>
                <span className="ar-mono ar-com-label">NOTE TO THE AUTHOR</span>
                <textarea
                  className="ar-com-input"
                  placeholder="What to change, or why it’s accepted"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
              <div className="ar-com-row" style={{ gap: 8, marginTop: 10 }}>
                <button type="button" className="ar-ba" onClick={() => onDecide(item.id, 'accept', note)}>
                  Accept
                </button>
                <button type="button" className="ar-bs ar-com-no" disabled={!note.trim()} onClick={() => onDecide(item.id, 'changes', note)}>
                  Ask for changes
                </button>
              </div>
            </>
          )}
        </div>
      ))}
    </div>
  );
}

/** My cases and, for Arena staff, the review queue. */
export function ArenaMyCases() {
  const token = useAuthStore((s) => s.token) ?? '';
  const { me, load } = useArenaMe();
  const [mine, setMine] = useState<ApiSubmission[] | null>(null);
  const [queue, setQueue] = useState<ApiSubmission[]>([]);
  const [reviewer, setReviewer] = useState(false);
  const [view, setView] = useState<'mine' | 'queue'>('mine');
  const [picked, setPicked] = useState('');
  // Phones show the list or one case, never both.
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState('');

  const refresh = useCallback(async () => {
    const res = await mySubmissions(token);
    if (!res.ok) {
      setProblem(res.error.serverMessage || res.error.message);
      setMine([]);
      return;
    }
    setMine(res.data.submissions);
    setReviewer(res.data.reviewer);
    if (res.data.reviewer) {
      const q = await reviewQueue(token);
      if (q.ok) setQueue(q.data.submissions);
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    void load(token);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading from the server
    void refresh();
  }, [token, load, refresh]);

  async function act(done: Promise<{ ok: boolean; error?: { message: string } }>) {
    const res = await done;
    setProblem(res.ok ? '' : (res.error?.message ?? ''));
    await refresh();
  }

  const item = mine?.find((c) => c.id === picked) ?? mine?.[0];

  return (
    <ArenaFrame unit="DISPLAY UNIT · WD-05" shortUnit="WD-05 · COMMUNITY" meta="COMMUNITY · MY CASES">
      <ArenaNav active="challenges" variant="player" />
      <CommunityTabs active="mine" />
      <div className="ar-pad ar-com-head ar-com-head-mine">
        <div className="ar-kick">
          <span className="ar-not-phone">* COMMUNITY CASES · MY CASES *</span>
          <span className="ar-phone-only">* MY CASES *</span>
        </div>
        <h1>Your cases and where they stand</h1>
      </div>
      <div className="ar-pad ar-com-mine-wrap" style={{ paddingTop: 22, paddingBottom: 34 }}>
        {problem && (
          <p className="ar-note" role="alert">
            {problem}
          </p>
        )}
        {reviewer && (
          <div className="ar-subtabs ar-com-switch">
            <button type="button" aria-pressed={view === 'mine'} onClick={() => setView('mine')}>
              My cases
            </button>
            <button type="button" aria-pressed={view === 'queue'} onClick={() => setView('queue')}>
              Review queue · staff
            </button>
          </div>
        )}
        {view === 'queue' ? (
          <Queue queue={queue} onDecide={(id, action, note) => void act(decideSubmission(token, id, action, note))} />
        ) : !mine ? (
          <p className="ar-note" role="status">
            Loading your cases…
          </p>
        ) : !item ? (
          <div className="ar-card ar-com-ask">
            <p className="ar-note">You have not written a case yet.</p>
            <Link href="/arena/community/submit" className="ar-bp">
              Write one
            </Link>
          </div>
        ) : (
          <div className="ar-com-mine" data-open={open ? '' : undefined}>
            <div className="ar-com-list">
              <div className="ar-card" style={{ overflow: 'hidden' }}>
                <div className="ar-lab" style={{ padding: '12px 16px' }}>
                  MY CASES · {mine.length}
                </div>
                {mine.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className="ar-com-item"
                    aria-pressed={c.id === item.id}
                    onClick={() => {
                      setPicked(c.id);
                      setOpen(true);
                    }}
                  >
                    <span className="ar-com-item-text">
                      <span className="ar-com-strong">{c.title}</span>
                      <span className="ar-mono ar-com-when">{day(c.updated_at)}</span>
                    </span>
                    <StatusTag status={c.status} />
                  </button>
                ))}
              </div>
            </div>
            <div className="ar-card ar-com-detail">
              <button type="button" className="ar-bs ar-com-back" onClick={() => setOpen(false)}>
                My cases
              </button>
              <Detail item={item} handle={me?.handle ?? 'you'} onWithdraw={() => void act(withdrawSubmission(token, item.id))} />
            </div>
          </div>
        )}
      </div>
    </ArenaFrame>
  );
}
