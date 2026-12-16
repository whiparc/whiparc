import Link from 'next/link';
import type { ReactNode } from 'react';
import { Spinner } from './ArenaAccess';

// The pieces of the action list on the password, verify-email and invite
// pages, from their boards in the Arena design canvas. They go inside
// AccessTerminal and use access.css, like the sign-in card.

function ListHead() {
  return (
    <div className="ac-head" aria-hidden="true">
      ACTION LIST <span className="ac-slashes">{'////'}</span>
    </div>
  );
}

/** "ACTION LIST", the big terminal title and the line under it. */
export function AccessHeading({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <ListHead />
      <h1 className="ac-title">
        <span className="ac-ul">{title.charAt(0)}</span>
        {title.slice(1)}
      </h1>
      <p className="ac-sub">{children}</p>
    </>
  );
}

export function AccessMessage({ tone, children }: { tone: 'err' | 'ok'; children: ReactNode }) {
  return (
    <div className={`ac-msg ac-${tone}`} role={tone === 'err' ? 'alert' : 'status'}>
      <span className="ac-msg-k" aria-hidden="true">
        {tone === 'err' ? '!' : '✓'}
      </span>
      <div>
        <span className="ac-msg-l">{tone === 'err' ? 'ERR //' : 'OK //'}</span>
        <p>{children}</p>
      </div>
    </div>
  );
}

/** The spinner shown while the page waits on the server. */
export function AccessWaiting({ title, text }: { title: string; text: string }) {
  return (
    <>
      <ListHead />
      <div className="ac-center" role="status">
        <span className="ac-ring">
          <Spinner size={44} stroke={2} />
        </span>
        <span className="ac-c-t">
          {title}
          <span className="ac-blink" aria-hidden="true">
            ▌
          </span>
        </span>
        <p className="ac-c-s">{text}</p>
      </div>
    </>
  );
}

/** The highlighted row of the list, with its form or button under it. */
export function AccessSelected({ n, label, children }: { n: number; label: string; children: ReactNode }) {
  return (
    <li className="ac-sel">
      <div className="ac-item">
        <span>
          <span className="ac-mk" aria-hidden="true">
            ▸
          </span>
          {n}.{label}
        </span>
      </div>
      {children}
    </li>
  );
}

/** The solid button under the highlighted row: a button, a submit or a link. */
export function AccessGo({
  label,
  href,
  onClick,
  type = 'button',
  busy = false,
}: {
  label: string;
  href?: string;
  onClick?: () => void;
  type?: 'button' | 'submit';
  busy?: boolean;
}) {
  const content = (
    <>
      <span aria-hidden="true">▶</span> {label}
    </>
  );
  if (href) {
    return (
      <Link className="ac-go" href={href}>
        {content}
      </Link>
    );
  }
  return (
    <button type={type} className="ac-go" onClick={onClick} disabled={busy} aria-label={busy ? 'Working' : undefined}>
      {busy ? <Spinner size={16} stroke={3} /> : content}
    </button>
  );
}

/** A highlighted row that is just one button or link. */
export function AccessAction({
  n = 1,
  label,
  href,
  onClick,
  busy,
}: {
  n?: number;
  label: string;
  href?: string;
  onClick?: () => void;
  busy?: boolean;
}) {
  return (
    <AccessSelected n={n} label={label}>
      <div className="ac-form" role="group" aria-label={label}>
        <AccessGo label={label} href={href} onClick={onClick} busy={busy} />
      </div>
    </AccessSelected>
  );
}

/** A plain row of the list that goes somewhere else. */
export function AccessLinkItem({ n, label, href }: { n: number; label: string; href: string }) {
  return (
    <li>
      <Link className="ac-item" href={href}>
        <span style={{ display: 'block' }}>
          {n}.{label}
        </span>
        <span aria-hidden="true">›</span>
      </Link>
    </li>
  );
}
