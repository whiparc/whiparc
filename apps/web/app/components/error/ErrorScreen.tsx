'use client';

// The one screen for every Whiparc error: Arena, workspace, dashboard and
// account alike. It also stands in for the root layout (global-error), so it
// uses plain links and window.location instead of the router.

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useAuthStore } from '../../store/useAuthStore';
import { AccessGo } from '../arena/AccessCard';
import { Glyphs, StatusRow } from '../arena/ArenaAccess';
import { ArenaFrame } from '../arena/ArenaFrame';
import { GUIDE_NAME } from '../arena/arenaData';
import { HoldArcie } from '../arena/screenGuides';
import { errorScript } from '../arena/screenScripts';
import { BranchMonitor } from './BranchMonitor';
import { errorContent, homeHref, type ErrorAction, type ErrorInfo, type Rich } from './errorStates';
import '../arena/access.css';
import './errorScreen.css';

const noSubscription = () => () => {};

/** The address that failed. The server does not know it, so it starts empty. */
function useHere(): string {
  return useSyncExternalStore(
    noSubscription,
    () => window.location.pathname + window.location.search,
    () => '',
  );
}

function Text({ parts }: { parts: Rich }) {
  return parts.map((part, i) => (typeof part === 'string' ? part : <b key={i}>{part.b}</b>));
}

export function ErrorScreen({
  error,
  onRetry,
  sealed,
  provider,
}: {
  error: ErrorInfo;
  /** Loads the failed part again. Without it, Try again reloads the page. */
  onRetry?: () => void;
  /** The case a CASE_LOCKED error is about. */
  sealed?: { num: number; title: string };
  /** The provider a timed-out sign-in was with. */
  provider?: string;
}) {
  const here = useHere();
  const { token, user, hasHydrated, logout } = useAuthStore();
  const signedIn = hasHydrated && !!token;
  const content = errorContent({ error, signedIn, email: signedIn ? user?.email : undefined, here, sealed, provider });
  const { label, line, face, after } = content.arcie;
  const script = useMemo(
    () => errorScript(label, line, { face, after }),
    [label, line, face, after?.label, after?.line], // eslint-disable-line react-hooks/exhaustive-deps -- `after` is rebuilt on every render; its two strings are what matter
  );
  // Set once the way back in is pressed, for the line he says then.
  const [tried, setTried] = useState(false);
  const ref = error.requestId || '—';

  // A sign-in the server no longer accepts is not kept.
  const expired = content.state === 'expired';
  useEffect(() => {
    if (expired) logout();
  }, [expired, logout]);

  const retry = () => (onRetry ? onRetry() : window.location.reload());
  const back = () => {
    if (window.history.length > 1) window.history.back();
    else window.location.assign(homeHref(signedIn));
  };

  /** The first action is the highlighted row, with the solid button. */
  const selected = (action: ErrorAction) => (
    <li className="ac-sel" key={action.label}>
      <div className="ac-item">
        <span>
          <span className="ac-mk" aria-hidden="true">
            ▸
          </span>
          1.{action.label}
        </span>
      </div>
      <div className="ac-form" role="group" aria-label={action.label}>
        {action.kind === 'link' || action.kind === 'auth' ? (
          <a
            className="ac-go"
            href={action.href}
            onClick={action.kind === 'auth' ? logout : action.kind === 'link' && action.go ? () => setTried(true) : undefined}
          >
            <span aria-hidden="true">▶</span> {(action.kind === 'link' && action.go) || action.label}
          </a>
        ) : (
          <AccessGo label={action.label} onClick={action.kind === 'retry' ? retry : back} />
        )}
      </div>
    </li>
  );

  const row = (action: ErrorAction, n: number) => {
    const inner = (
      <>
        <span style={{ display: 'block' }}>
          {'note' in action && action.note && <span className="ac-item-note">{action.note}</span>}
          {n}.{action.label}
        </span>
        <span aria-hidden="true">›</span>
      </>
    );
    return (
      <li key={action.label}>
        {action.kind === 'link' || action.kind === 'auth' ? (
          <a className="ac-item" href={action.href} onClick={action.kind === 'auth' ? logout : undefined}>
            {inner}
          </a>
        ) : (
          <button type="button" className="ac-item" onClick={action.kind === 'retry' ? retry : back}>
            {inner}
          </button>
        )}
      </li>
    );
  };

  const monitor = <BranchMonitor state={content.state} tag={content.monitor} />;

  return (
    <ArenaFrame unit="FAULT UNIT · FU-01" meta={`INCIDENT REF ${ref}`} monoBody>
      <div className="ac-content er-content">
        <div className="ar-row ac-topbar">
          <a href={homeHref(signedIn)} className="ar-wordmark">
            whip<span>arc</span>
          </a>
          <span className="ac-await">
            <span className="ac-blink" aria-hidden="true">
              ▌
            </span>{' '}
            BRANCH OFF PLAN
          </span>
        </div>

        <div className="ac-panel">
          <Glyphs />
          <div className="ac-modules">
            {monitor}
            <div className="ac-tx">
              <span className="ac-tx-head">
                {'// TRANSMISSION — HANDLER '}
                {GUIDE_NAME.toUpperCase()}
                {' //'}
              </span>
              <p>&ldquo;{content.transmission}&rdquo;</p>
            </div>
          </div>

          <div className="ac-actions">
            <HoldArcie script={script} moment={tried ? 'tried' : 'arrive'} />
            <div className="ac-head" aria-hidden="true">
              ACTION LIST <span className="ac-slashes">{'////'}</span>
            </div>
            <h1 className="ac-title">
              <span className="ac-ul">{content.title.charAt(0)}</span>
              {content.title.slice(1)}
            </h1>
            <div className="er-mini">{monitor}</div>
            <p className="ac-sub">
              <Text parts={content.sub} />
            </p>
            <div className={`ac-msg ac-${content.tone}`} role={content.tone === 'err' ? 'alert' : 'status'}>
              <span className="ac-msg-k" aria-hidden="true">
                {content.tone === 'err' ? '!' : 'i'}
              </span>
              <div>
                <span className="ac-msg-l">{content.tone === 'err' ? 'ERR //' : 'NOTE //'}</span>
                <p>
                  <Text parts={content.message} />
                </p>
              </div>
            </div>
            <dl className="er-code">
              <dt>CODE</dt>
              <dd>{error.code}</dd>
              <dt>STATUS</dt>
              <dd>{error.status || '—'}</dd>
              <dt className="er-ref-k">REF</dt>
              <dd className="er-ref">{ref}</dd>
            </dl>
            <ol className="ac-list">
              {content.actions.map((action, i) => (i === 0 ? selected(action) : row(action, i + 1)))}
            </ol>
          </div>
          <StatusRow />
        </div>
      </div>
    </ArenaFrame>
  );
}
