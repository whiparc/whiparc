'use client';

import { barlowFont, jetBrainsMonoFont, spaceGroteskFont } from '../../fonts';
import { EMAIL } from './arenaSample';
import { ACCOUNT_EMAILS, GAME_EMAILS, type EmailTemplate } from './emailTemplates';
import './arena.css';
import './arenaScreens.css';
import './emails.css';

function Preview({ email }: { email: EmailTemplate }) {
  return (
    <article aria-label={email.caption}>
      <div className="ar-mono ar-gal-cap">{email.caption}</div>
      <p className="ar-gal-note">{email.note}</p>
      <div className="ar-mclient">
        <div className="ar-mhead">
          <div className="ar-mhead-s">{email.subject}</div>
          <div className="ar-mono ar-mhead-f">
            From {EMAIL.from} · to {EMAIL.to}
          </div>
          <div className="ar-mhead-p">{email.preview}</div>
        </div>
        <div className="ar-mwrap">{email.body}</div>
      </div>
    </article>
  );
}

/** Every Arena email as it would arrive. A preview: nothing is sent from here. */
export function ArenaEmails() {
  return (
    <main className={`ar-root ar-gal-page ${spaceGroteskFont.variable} ${barlowFont.variable} ${jetBrainsMonoFont.variable}`}>
      <div className="ar-gal-wrap">
        <h1>Arena emails</h1>
        <p className="ar-mono ar-gal-sub">
          GAME EMAILS CAN BE TURNED OFF ONE BY ONE · ACCOUNT EMAILS CAN’T · COPY, TIMES AND SENDER ARE PLACEHOLDERS
        </p>
        <h2 className="ar-mono">* GAME EMAILS *</h2>
        <div className="ar-gal">
          {GAME_EMAILS.map((email) => (
            <Preview key={email.id} email={email} />
          ))}
        </div>
        <h2 className="ar-mono ar-gal-second">* ACCOUNT EMAILS, RESTYLED *</h2>
        <div className="ar-gal">
          {ACCOUNT_EMAILS.map((email) => (
            <Preview key={email.id} email={email} />
          ))}
        </div>
      </div>
    </main>
  );
}
