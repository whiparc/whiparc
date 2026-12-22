'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { ArcieStill } from './ArcieSays';
import { HINTS, HINT_LEVELS } from './arenaSample';
import { casePays, hintsLeft, nextHint, replyTo, type HintState, type Reply } from './hintLogic';
import './arcieHints.css';

const PHONE = '(max-width: 699px)';

function usePhone(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const list = window.matchMedia(PHONE);
      list.addEventListener('change', changed);
      return () => list.removeEventListener('change', changed);
    },
    () => window.matchMedia(PHONE).matches,
    () => false,
  );
}

function Message({ label, text }: { label: string; text: string }) {
  return (
    <div className="ar-hint-msg ar-rise">
      <ArcieStill face="talk" width={46} />
      <div className="ar-hint-bubble">
        <b className="ar-mono">ARCIE · {label}</b>
        {text}
      </div>
    </div>
  );
}

/**
 * "Ask Arcie" beside the console: three hints in order, each paid for out of
 * the case's points, and a question box that refuses to give the answer. A
 * third column on wide screens and a sheet over the screen on phones.
 */
export function ArcieHints({
  points,
  taken,
  state,
  onTake,
  onClose,
}: {
  points: number;
  taken: number;
  state: HintState;
  onTake: () => void;
  onClose: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [draft, setDraft] = useState('');
  const [asked, setAsked] = useState<{ question: string; reply: Reply } | null>(null);
  const [offline, setOffline] = useState(state === 'offline');
  const phone = usePhone();
  // The sheet sits over the whole screen, so it is drawn there and not in the page.
  const [screen, setScreen] = useState<HTMLElement | null>(null);
  const anchor = useCallback((node: HTMLSpanElement | null) => setScreen(node?.closest<HTMLElement>('.ar-screen') ?? null), []);
  const scroller = useRef<HTMLDivElement>(null);

  const next = nextHint(taken);
  const open = state === 'normal' || state === 'offline';

  // Whatever Arcie just said is at the bottom of the list.
  const said = `${taken} ${confirming} ${asked?.question ?? ''}`;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const box = scroller.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [said]);

  function ask(e: FormEvent) {
    e.preventDefault();
    const question = draft.trim();
    if (!question) return;
    const reply = replyTo(question, taken);
    setAsked({ question, reply });
    setConfirming(reply.confirm);
    setDraft('');
  }

  function accept() {
    setConfirming(false);
    setAsked(null);
    // With the provider down nothing is shown and nothing is taken.
    if (state === 'offline') {
      setOffline(true);
      return;
    }
    onTake();
  }

  const panel = (
    <aside className="ar-hints" aria-label="Arcie hints">
      <div className="ar-hints-head">
        <ArcieStill face="smile" width={38} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="ar-kick">ASK ARCIE</div>
          <div className="ar-mono ar-hints-count">
            {hintsLeft(state)}
            {state === 'free' ? '' : ' TODAY'} · USED HERE: {taken}
          </div>
        </div>
        <span className="ar-mono ar-hints-badge">{HINTS.providerBadge}</span>
      </div>

      <div className="ar-hints-scroll" ref={scroller}>
        <ol className="ar-hints-ladder">
          {HINT_LEVELS.map((level, i) => {
            const done = i < taken;
            const offered = !done && i === taken && open;
            const status = done ? 'done' : offered ? 'next' : 'lock';
            return (
              <li key={level.id} data-status={status}>
                <span className="ar-mono ar-hints-n">{i + 1}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="ar-hints-line">
                    <span className="ar-mono ar-hints-name">{level.name}</span>
                    <span className="ar-mono ar-hints-cost">−{level.cost} PTS</span>
                  </div>
                  <div className="ar-hints-desc">{level.description}</div>
                </div>
                {done && <span className="ar-tag ar-t-pass">TAKEN</span>}
                {offered && (
                  <button type="button" className="ar-ba ar-hints-get" onClick={() => setConfirming(true)}>
                    Get it
                  </button>
                )}
                {status === 'lock' && (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6B4A38" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label="Locked">
                    <path d="M5 11h14v10H5zM8 11V7a4 4 0 018 0v4" />
                  </svg>
                )}
              </li>
            );
          })}
        </ol>

        <div aria-live="polite">
          {HINT_LEVELS.slice(0, taken).map((level) => (
            <Message key={level.id} label={level.name} text={level.text} />
          ))}
          {state === 'out' && <Message label="OUT OF HINTS" text={HINTS.outOfHints} />}
          {state === 'free' && <Message label="PRO ONLY" text={HINTS.proOnly} />}
          {offline && <Message label="OFFLINE" text={HINTS.offline} />}
          {asked && (
            <>
              <div className="ar-hint-msg ar-hint-mine">
                <div className="ar-hint-bubble">
                  <b className="ar-mono">YOU</b>
                  {asked.question}
                </div>
              </div>
              <Message label={asked.reply.label} text={asked.reply.text} />
            </>
          )}
        </div>

        {confirming && next && (
          <div className="ar-hints-confirm ar-rise" role="group" aria-label="Spend points on a hint">
            <div style={{ fontSize: 12.5, color: '#FFD4B0', lineHeight: 1.5 }}>
              Spend{' '}
              <b className="ar-mono" style={{ color: '#F59E0B' }}>
                {next.cost}
              </b>{' '}
              points of this case on a {next.name.toLowerCase()}?
            </div>
            <div className="ar-note" style={{ marginTop: 2 }}>
              The case then pays {points} minus the hints you took. The points come off when you see the hint.
            </div>
            <div className="ar-hints-choices">
              <button type="button" className="ar-ba" onClick={accept}>
                Yes, show it
              </button>
              <button type="button" className="ar-bs" onClick={() => setConfirming(false)}>
                Not yet
              </button>
            </div>
          </div>
        )}
      </div>

      {open && next && (
        <>
          <form className="ar-hints-ask" onSubmit={ask}>
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Ask about this case, e.g. just tell me the answer"
              aria-label="Ask Arcie about this case"
            />
            <button type="submit" className="ar-bs">
              Ask
            </button>
          </form>
          <div className="ar-note ar-hints-note">
            A question uses your next hint: {next.name.toLowerCase()}, −{next.cost} pts. Asking for the answer costs
            nothing, because you won’t get it.
          </div>
        </>
      )}
      {!next && <div className="ar-note ar-hints-last">That was the last hint on this case. The rest is you.</div>}

      <div className="ar-mono ar-hints-foot">
        <span>
          CASE PAYS <b>{casePays(points, taken)}</b>
        </span>
      </div>
    </aside>
  );

  const upgrade = state === 'free' && (
    <Link href="/arena/plans" className="ar-ba ar-hints-upgrade">
      Upgrade to Pro
    </Link>
  );

  if (phone) {
    return (
      <>
        <span ref={anchor} hidden />
        {screen &&
          createPortal(
            <div className="ar-hints-sheet">
              <button type="button" className="ar-hints-grab" aria-label="Close hints" onClick={onClose}>
                <span aria-hidden="true" />
              </button>
              {panel}
              {upgrade}
            </div>,
            screen,
          )}
      </>
    );
  }

  return (
    <div className="ar-hints-col">
      {panel}
      {upgrade}
    </div>
  );
}
