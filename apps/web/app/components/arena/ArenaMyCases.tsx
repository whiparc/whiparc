'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuthStore } from '../../store/useAuthStore';
import { ArcieSays } from './ArcieSays';
import { ArenaFrame } from './ArenaFrame';
import { ArenaNav } from './ArenaNav';
import { useArenaMe } from './arenaApi';
import { CommunityTabs, CreditChip } from './CommunityParts';
import { readMyCasesQuery } from './communityLogic';
import {
  COMMUNITY_HANDLE,
  MY_CASES,
  PUBLISHED_STATS,
  REVIEW_QUEUE,
  SUBMISSION_LABEL,
  type Submission,
  type SubmissionStatus,
} from './arenaSample';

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

function Detail({ item, handle }: { item: Submission; handle: string }) {
  return (
    <>
      <div className="ar-com-row">
        <StatusTag status={item.status} />
        <span className="ar-mono" style={{ fontSize: 10, color: '#A3826E' }}>
          {item.kind}
        </span>
      </div>
      <h2>{item.title}</h2>
      <ol className="ar-com-tl">
        {item.timeline.map((t) => (
          <li key={t.label} data-todo={t.todo ? '' : undefined}>
            <span className="ar-mono ar-com-tl-a">{t.label}</span>
            <span className="ar-com-tl-b">{t.detail}</span>
          </li>
        ))}
      </ol>
      {item.note && <p className="ar-note">{item.note}</p>}
      {item.reviewerNote && (
        <div className="ar-com-priv ar-com-red">
          <div>
            <div className="ar-kick" style={{ color: '#F87171' }}>
              FROM THE REVIEWER
            </div>
            <p className="ar-note">{item.reviewerNote}</p>
          </div>
        </div>
      )}
      {item.status === 'draft' && (
        <div className="ar-com-actions">
          <Link href="/arena/community/submit" className="ar-bp">
            Continue editing
          </Link>
          <button type="button" className="ar-bs">
            Delete draft
          </button>
        </div>
      )}
      {item.status === 'review' && (
        <div className="ar-com-actions">
          <button type="button" className="ar-bs">
            Withdraw
          </button>
        </div>
      )}
      {item.status === 'changes' && (
        <div className="ar-com-actions">
          <Link href="/arena/community/submit" className="ar-bp">
            Edit and resend
          </Link>
        </div>
      )}
      {item.status === 'published' && (
        <>
          <div className="ar-com-stats">
            {PUBLISHED_STATS.map((s) => (
              <div key={s.label} className="ar-card">
                <b className="ar-mono">{s.value}</b>
                <span className="ar-lab">{s.label}</span>
              </div>
            ))}
          </div>
          <div className="ar-com-row">
            <CreditChip author={handle} />
            <Link href={`/arena/community/${item.slug}`} className="ar-bs">
              View the case
            </Link>
          </div>
          <div className="ar-com-published-says">
            <ArcieSays
              label="PUBLISHED"
              line="Look at you, a published author. I’ll be insufferable about it on your behalf."
              face="happy"
              arms="wave"
              width={56}
            />
          </div>
        </>
      )}
    </>
  );
}

function Queue() {
  return (
    <div className="ar-card ar-com-queue">
      <div className="ar-com-list-head">
        <span className="ar-lab">REVIEW QUEUE · {REVIEW_QUEUE.length}</span>
        <span className="ar-tag ar-t-kind">ARENA STAFF ONLY · PROPOSAL</span>
      </div>
      {REVIEW_QUEUE.map((item, i) => (
        <div key={item.id} className="ar-com-q" data-open={i === 0 ? '' : undefined}>
          <div className="ar-com-q-head">
            <div className="ar-com-item-text">
              <span className="ar-com-strong">{item.title}</span>
              <span className="ar-mono ar-com-when">{item.meta}</span>
            </div>
            <span className="ar-tag ar-t-pass">CHECKS TEST OK</span>
          </div>
          {i === 0 && (
            <>
              <div className="ar-com-row" style={{ gap: 8, marginTop: 12 }}>
                <button type="button" className="ar-bs">
                  Play it
                </button>
                <button type="button" className="ar-bs">
                  Open checks
                </button>
                <button type="button" className="ar-bs">
                  Run checks again
                </button>
              </div>
              <label style={{ display: 'block', marginTop: 12 }}>
                <span className="ar-mono ar-com-label">NOTE TO THE AUTHOR</span>
                <textarea className="ar-com-input" placeholder="What to change, or why it’s accepted" />
              </label>
              <div className="ar-com-row" style={{ gap: 8, marginTop: 10 }}>
                <button type="button" className="ar-ba">
                  Accept
                </button>
                <button type="button" className="ar-bs ar-com-no">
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
  const token = useAuthStore((s) => s.token);
  const { me, loaded, load } = useArenaMe();
  useEffect(() => {
    if (token && !loaded) void load(token);
  }, [token, loaded, load]);

  const [query] = useState(() => readMyCasesQuery(typeof window === 'undefined' ? '' : window.location.search));
  const [view, setView] = useState(query.view);
  const [picked, setPicked] = useState(query.picked);
  // Phones show the list or one case, never both.
  const [open, setOpen] = useState(query.open);
  const item = MY_CASES.find((c) => c.id === picked)!;
  const handle = me?.handle ?? COMMUNITY_HANDLE;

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
        <div className="ar-subtabs ar-com-switch">
          <button type="button" aria-pressed={view === 'mine'} onClick={() => setView('mine')}>
            My cases
          </button>
          <button type="button" aria-pressed={view === 'queue'} onClick={() => setView('queue')}>
            Review queue · staff
          </button>
        </div>
        {view === 'queue' ? (
          <Queue />
        ) : (
          <div className="ar-com-mine" data-open={open ? '' : undefined}>
            <div className="ar-com-list">
              <div className="ar-card" style={{ overflow: 'hidden' }}>
                <div className="ar-lab" style={{ padding: '12px 16px' }}>
                  MY CASES · {MY_CASES.length}
                </div>
                {MY_CASES.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className="ar-com-item"
                    aria-pressed={c.id === picked}
                    onClick={() => {
                      setPicked(c.id);
                      setOpen(true);
                    }}
                  >
                    <span className="ar-com-item-text">
                      <span className="ar-com-strong">{c.title}</span>
                      <span className="ar-mono ar-com-when">{c.when}</span>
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
              <Detail item={item} handle={handle} />
            </div>
          </div>
        )}
      </div>
    </ArenaFrame>
  );
}
