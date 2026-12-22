import Link from 'next/link';
import type { ReactNode } from 'react';
import { ArenaFrame } from './ArenaFrame';
import { GUIDE_NAME } from './arenaData';
import './access.css';

// The Arena "access terminal" from the Login & Sign up page of the Arena
// design canvas: the login and sign-up screens and their status screens.
// Copy marked placeholder in the design (the transmission lines, module
// names, date and readout numbers) is placeholder here too.

function AccessFrame({ children }: { children: ReactNode }) {
  return (
    <ArenaFrame unit="ACCESS UNIT · AU-01" meta="SECURE CHANNEL · SESSION 0417" monoBody>
      <div className="ac-content">
        <div className="ar-row ac-topbar">
          <Link href="/" className="ar-wordmark">
            whip<span>arc</span>
          </Link>
          <span className="ac-await">
            <span className="ac-blink" aria-hidden="true">
              ▌
            </span>{' '}
            AWAITING OPERATOR
          </span>
        </div>
        {children}
      </div>
    </ArenaFrame>
  );
}

export function Glyphs() {
  return (
    <div className="ac-glyphs" aria-hidden="true">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="#FF6A3D">
        <path d="M0 0h6v6H0zM10 0h6v6h-6zM0 10h6v6H0zM10 10h6v6h-6z" />
      </svg>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="#FF6A3D">
        <path fillRule="evenodd" d="M0 5h11v11H0zM3 8v5h5V8z" />
        <path d="M5 0h11v11h-3V3H5z" />
      </svg>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="#FF6A3D">
        <path d="M16 0v16H0z" />
        <path d="M0 0h16v2H2v14H0z" />
      </svg>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="#FF6A3D">
        <path d="M0 0h5v5H0zM11 0h5v5h-5zM5.5 5.5h5v5h-5zM0 11h5v5H0zM11 11h5v5h-5z" />
      </svg>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="#FF6A3D">
        <path d="M0 0h16v4H4v12H0z" />
        <path d="M8 8h8v8H8z" />
      </svg>
    </div>
  );
}

const MODULES: Array<{ name: string; paths: ReactNode }> = [
  {
    name: 'THE ARCHIVE',
    paths: (
      <>
        <path d="M6 16h17l5 6h30v30a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z" />
        <path d="M6 28h52" />
        <path d="M12 16v-5h18l4 5" />
        <path d="M24 40h16" />
      </>
    ),
  },
  {
    name: 'CHALLENGES',
    paths: (
      <>
        <rect x="6" y="12" width="52" height="40" rx="3" />
        <path d="M6 20h52" />
        <path d="M16 30l8 6-8 6" />
        <path d="M30 43h13" />
      </>
    ),
  },
  {
    name: 'LEADERBOARD',
    paths: (
      <>
        <path d="M8 36h16v18H8zM24 24h16v30H24zM40 42h16v12H40z" />
        <path d="M32 6l2.6 5.2 5.7.8-4.1 4 1 5.7L32 19l-5.2 2.7 1-5.7-4.1-4 5.7-.8z" />
      </>
    ),
  },
  {
    name: 'SANDBOX',
    paths: (
      <>
        <path d="M32 6l24 13v26L32 58 8 45V19z" />
        <path d="M8 19l24 13 24-13" />
        <path d="M32 32v26" />
        <path d="M20 12.5l24 13" />
      </>
    ),
  },
];

function Modules({ transmission }: { transmission: string }) {
  return (
    <div className="ac-modules">
      <div className="ac-mod-head">MODULES // OPERATOR ACCESS REQUIRED</div>
      <ul className="ac-mod-grid" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {MODULES.map((m) => (
          <li key={m.name} className="ac-mod">
            <svg
              viewBox="0 0 64 64"
              fill="none"
              stroke="#FF6A3D"
              strokeWidth="1.7"
              strokeLinejoin="round"
              strokeLinecap="round"
              aria-hidden="true"
            >
              {m.paths}
            </svg>
            <span className="ac-mod-name">{m.name}</span>
            <span className="ac-mod-lock">▌LOCKED</span>
          </li>
        ))}
      </ul>
      <div className="ac-tx">
        <span className="ac-tx-head">
          {'// TRANSMISSION — HANDLER '}
          {GUIDE_NAME.toUpperCase()}
          {' //'}
        </span>
        <p>&ldquo;{transmission}&rdquo;</p>
      </div>
    </div>
  );
}

export function StatusRow() {
  return (
    <div className="ac-status">
      <div className="ac-nums">
        <span>11.12.2026</span>
        <span>0417.209 // 0018.640</span>
      </div>
      <div className="ac-markbox" aria-hidden="true">
        <svg width="26" height="26" viewBox="0 0 26 26" fill="none">
          <path d="M3 5L8 21L12 9" stroke="#FFD4B0" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M9 21L13 9L17 21" stroke="#FF6A3D" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M13 9L18 21L23 5" stroke="#FFD4B0" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span>whiparc</span>
      </div>
    </div>
  );
}

/**
 * The login / sign-up terminal: glyph rail, locked modules with the guide's
 * transmission, the action list (`children`) and the status row.
 */
export function AccessTerminal({
  transmission,
  guide,
  children,
}: {
  transmission: string;
  /** Arcie, holding the action list's top edge. */
  guide?: ReactNode;
  children: ReactNode;
}) {
  return (
    <AccessFrame>
      <div className="ac-panel">
        <Glyphs />
        <Modules transmission={transmission} />
        <div className="ac-actions">
          {guide}
          {children}
        </div>
        <StatusRow />
      </div>
    </AccessFrame>
  );
}

export function Spinner({ size, stroke }: { size: number; stroke: number }) {
  return (
    <svg className="ac-spin" width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity={size > 20 ? 0.25 : 0.3} strokeWidth={stroke} />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" />
    </svg>
  );
}

/**
 * Full-screen status inside the terminal panel. `loading` is the first load
 * of /login, `completing` the GitHub/Google hand-back, `failed` a hand-back
 * with no valid session.
 */
export function AccessStatusScreen(
  props: { state: 'loading' } | { state: 'completing' } | { state: 'failed'; message: string; onBack: () => void }
) {
  return (
    <AccessFrame>
      <div className="ac-panel ac-solo">
        {props.state === 'failed' ? (
          <div className="ac-center" role="alert">
            <span className="ac-fail-k" aria-hidden="true">
              !
            </span>
            <span className="ac-c-t" style={{ color: '#F87171' }}>
              SIGN-IN FAILED
            </span>
            <p className="ac-c-s">{props.message}</p>
            <button type="button" className="ac-ghost" onClick={props.onBack}>
              <span aria-hidden="true">◂&nbsp;</span>BACK TO SIGN IN
            </button>
          </div>
        ) : (
          <div className="ac-center" role="status" aria-label={props.state === 'loading' ? 'Loading' : undefined}>
            <span className="ac-ring">
              <Spinner size={44} stroke={2} />
            </span>
            {props.state === 'completing' && (
              <>
                <span className="ac-c-t">
                  COMPLETING SIGN-IN
                  <span className="ac-blink" aria-hidden="true">
                    ▌
                  </span>
                </span>
                <p className="ac-c-s">Completing sign-in...</p>
              </>
            )}
          </div>
        )}
      </div>
    </AccessFrame>
  );
}

export function GitHubMark() {
  return (
    <svg className="ac-ic" width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 .3a12 12 0 0 0-3.8 23.38c.6.12.83-.26.83-.57l-.02-2.04c-3.34.73-4.04-1.6-4.04-1.6-.55-1.4-1.34-1.77-1.34-1.77-1.08-.74.09-.73.09-.73 1.2.08 1.84 1.24 1.84 1.24 1.07 1.83 2.8 1.3 3.49 1 .1-.78.42-1.31.76-1.61-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.14-.3-.54-1.52.1-3.18 0 0 1-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.28-1.55 3.29-1.23 3.29-1.23.64 1.66.24 2.88.12 3.18a4.65 4.65 0 0 1 1.23 3.22c0 4.61-2.8 5.63-5.48 5.92.42.36.81 1.1.81 2.22l-.01 3.29c0 .32.21.7.82.58A12 12 0 0 0 12 .3" />
    </svg>
  );
}

/** Google's full-colour G, kept as Google's sign-in branding rules ask. */
export function GoogleMark() {
  return (
    <svg className="ac-ic" width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#FFC107"
        d="M43.6 20.1H42V20H24v8h11.3c-1.6 4.7-6.1 8-11.3 8-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z"
      />
      <path
        fill="#FF3D00"
        d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2c-2 1.5-4.6 2.4-7.2 2.4-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z"
      />
    </svg>
  );
}
