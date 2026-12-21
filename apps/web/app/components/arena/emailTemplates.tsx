// The Arena's emails as they would arrive, for preview only: nothing here sends
// anything. Copy, send times, the sender and the postal address are
// placeholders until those are decided.

import type { ReactNode } from 'react';
import Link from 'next/link';
import { ArcieStill } from './ArcieSays';
import type { FaceName } from './arciePoses';
import { EMAIL, EMAIL_KINDS, EMAIL_STREAK, EMAIL_WEEK, type EmailKind } from './arenaSample';
import { FlameIcon } from './icons';

export const SETTINGS_PATH = '/arena/challenges?account=notify';

export interface EmailTemplate {
  id: string;
  /** "01 · STREAK REMINDER" */
  caption: string;
  /** When it is sent. */
  note: string;
  subject: string;
  preview: string;
  body: ReactNode;
}

function Quote({ face, label, children }: { face: FaceName; label: string; children: ReactNode }) {
  return (
    <div className="ar-mail-arc">
      <ArcieStill face={face} width={56} />
      <div className="ar-mail-q">
        <b>ARCIE · {label}</b>
        {children}
      </div>
    </div>
  );
}

function Mail({ children, footer }: { children: ReactNode; footer: ReactNode }) {
  return (
    <div className="ar-mail">
      <div className="ar-mail-top">
        <span className="ar-mail-wm">
          whip<span>arc</span>
        </span>
        <span className="ar-kick">ARENA</span>
      </div>
      <div className="ar-mail-in">{children}</div>
      <div className="ar-mail-foot">
        {footer}
        Whiparc · {EMAIL.postalAddress}
      </div>
    </div>
  );
}

/** A game email, which can be turned off on its own. */
function GameMail({ kind, children }: { kind: EmailKind; children: ReactNode }) {
  const name = EMAIL_KINDS.find((k) => k.id === kind)!.name;
  return (
    <Mail
      footer={
        <>
          You get this because <b>{name}</b> emails are on for {EMAIL.handle}.
          <br />
          <Link href={`/arena/unsubscribe?kind=${kind}`}>Turn off {name} emails</Link> ·{' '}
          <Link href={SETTINGS_PATH}>Email settings</Link> ·{' '}
          <Link href="/arena/unsubscribe?state=all">Unsubscribe from all game emails</Link>
          <br />
        </>
      }
    >
      {children}
    </Mail>
  );
}

/** An account email, which cannot be turned off. */
function AccountMail({ children }: { children: ReactNode }) {
  return (
    <Mail
      footer={
        <>
          This is an account email. It’s sent only when something happens to your account, so it can’t be turned off.
          <br />
        </>
      }
    >
      {children}
    </Mail>
  );
}

export const GAME_EMAILS: EmailTemplate[] = [
  {
    id: 'streak-reminder',
    caption: '01 · STREAK REMINDER',
    note: 'Evening, only on days with no passing Run yet. At most one a day. Not sent on a 1-day streak.',
    subject: `Your ${EMAIL_STREAK}-day streak ends at [LOCAL TIME] tonight`,
    preview: 'One passing Run keeps it going.',
    body: (
      <GameMail kind="streak-reminder">
        <div className="ar-kick">* STREAK · {EMAIL_STREAK} DAYS *</div>
        <div className="ar-mail-streak">
          <FlameIcon size={46} />
          <span>{EMAIL_STREAK}</span>
        </div>
        <h2>Keep it alive today</h2>
        <p>
          You haven’t played today. Any passing Run before midnight UTC ([LOCAL TIME] your time) keeps your streak.
          Validate on its own doesn’t count.
        </p>
        <Quote face="half" label="REMINDER">
          Twelve days. It would be a shame if something happened to it. Something like you not playing.
        </Quote>
        <Link href="/arena/challenges" className="ar-mail-cta">
          Play a case
        </Link>
      </GameMail>
    ),
  },
  {
    id: 'streak-lost',
    caption: '02 · STREAK LOST',
    note: 'Once, the morning after a streak of [MIN DAYS] days or more ends.',
    subject: `Your ${EMAIL_STREAK}-day streak ended`,
    preview: 'Your best streak and your points stay.',
    body: (
      <GameMail kind="streak-lost">
        <div className="ar-kick">* STREAK ENDED *</div>
        <h2>{EMAIL_STREAK} days, then a day off</h2>
        <p>
          No passing Run yesterday, so your streak went back to 0. Your best streak, {EMAIL_STREAK} days, stays on your
          profile, and so does every point.
        </p>
        <Quote face="closed" label="CONDOLENCES">
          I lit a small candle for it. The candle also went out. Start a new one today.
        </Quote>
        <Link href="/arena/challenges" className="ar-mail-cta">
          Start a new streak
        </Link>
      </GameMail>
    ),
  },
  {
    id: 'case-unlocked',
    caption: '03 · CASE UNLOCKED',
    note: 'When a case unseals. Two unlocks the same day go in one email.',
    subject: 'Case File 08 is open: Zero Trust, Zero Downtime',
    preview: 'Closing Case File 07 unsealed it.',
    body: (
      <GameMail kind="case-unlocked">
        <div className="ar-kick">* CASE FILE NO. 08 UNSEALED *</div>
        <h2>Zero Trust, Zero Downtime</h2>
        <p>You closed The Pipeline Is On Fire, so the next case is open. Security · Hard · 500 points.</p>
        <Quote face="wink" label="UNSEALED">
          Case File 08 is open. Trust me on this one. Actually, don’t. That’s the point of the case.
        </Quote>
        <Link href="/arena/archive" className="ar-mail-cta">
          Open Case File 08
        </Link>
      </GameMail>
    ),
  },
  {
    id: 'weekly-summary',
    caption: '04 · WEEKLY SUMMARY',
    note: 'Monday morning, only after a week with at least one Run.',
    subject: 'Your week in the Arena: +600 points, rank #161',
    preview: `Two cases closed, streak at ${EMAIL_STREAK} days.`,
    body: (
      <GameMail kind="weekly-summary">
        <div className="ar-kick">* WEEK OF [DATE] *</div>
        <h2>Solid week, {EMAIL.handle}</h2>
        <div className="ar-mail-stat">
          {EMAIL_WEEK.stats.map((s) => (
            <div key={s.label}>
              <b>{s.value}</b>
              <span>{s.label}</span>
            </div>
          ))}
        </div>
        {EMAIL_WEEK.lines.map((line) => (
          <div key={line.title} className="ar-mail-li">
            {line.title}
            <span>{line.points}</span>
          </div>
        ))}
        <div className="ar-mail-rule" />
        <Quote face="wide" label="WEEKLY">
          Not legendary, but solid. Legendary is apparently scheduled for next week.
        </Quote>
        <Link href="/arena/profile" className="ar-mail-cta">
          See your profile
        </Link>
      </GameMail>
    ),
  },
];

export const ACCOUNT_EMAILS: EmailTemplate[] = [
  {
    id: 'confirm-email',
    caption: '05 · CONFIRM YOUR EMAIL',
    note: 'Today’s verify email, restyled. Same link, same expiry.',
    subject: 'Confirm your email for Whiparc',
    preview: 'One click and you’re in.',
    body: (
      <AccountMail>
        <div className="ar-kick">* CONFIRM YOUR EMAIL *</div>
        <h2>Is this you?</h2>
        <p>Confirm {EMAIL.to} to finish setting up your account. The link works for [HOURS] hours.</p>
        <span className="ar-mail-cta">Confirm email</span>
        <p className="ar-mail-small">Didn’t sign up? Ignore this and nothing happens.</p>
      </AccountMail>
    ),
  },
  {
    id: 'reset-password',
    caption: '06 · RESET PASSWORD',
    note: 'Today’s reset email, restyled. Also used for Set a password.',
    subject: 'Reset your Whiparc password',
    preview: 'The link works for [MINUTES] minutes.',
    body: (
      <AccountMail>
        <div className="ar-kick">* PASSWORD RESET *</div>
        <h2>Choose a new password</h2>
        <p>
          Someone asked to reset the password for {EMAIL.to}. If that was you, choose a new one. The link works for
          [MINUTES] minutes.
        </p>
        <span className="ar-mail-cta">Choose a new password</span>
        <p className="ar-mail-small">Didn’t ask? Your password stays as it is.</p>
      </AccountMail>
    ),
  },
  {
    id: 'new-email',
    caption: '07 · CONFIRM NEW EMAIL',
    note: 'Sent to the new address. The old address gets a short notice in the same style.',
    subject: 'Confirm your new email address',
    preview: 'Your email changes only after you confirm.',
    body: (
      <AccountMail>
        <div className="ar-kick">* NEW EMAIL ADDRESS *</div>
        <h2>Confirm the switch</h2>
        <p>
          You asked to sign in with this address from now on. Confirm it and we’ll move your account over. We’ve also told
          your old address.
        </p>
        <span className="ar-mail-cta">Confirm new address</span>
      </AccountMail>
    ),
  },
  {
    id: 'new-sign-in',
    caption: '08 · NEW SIGN-IN · PROPOSAL',
    note: 'New. Needs the signed-in devices backend. Sent when a device signs in for the first time.',
    subject: 'New sign-in: Safari on iPhone, [CITY]',
    preview: 'If this was you, there’s nothing to do.',
    body: (
      <AccountMail>
        <div className="ar-kick">
          * NEW SIGN-IN <span className="ar-mail-prop">PROPOSAL</span> *
        </div>
        <h2>Was this you?</h2>
        <p>
          Your account was just signed in on <b>Safari on iPhone</b>, near [CITY], at [TIME].
        </p>
        <p>If it wasn’t you, sign that device out and change your password.</p>
        <Link href="/arena/challenges?account=sessions" className="ar-mail-cta">
          Review signed-in devices
        </Link>
      </AccountMail>
    ),
  },
];
