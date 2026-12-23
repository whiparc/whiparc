'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { useAuthStore } from '../../store/useAuthStore';
import { useArenaMe } from './arenaApi';
import EmailVerificationBanner from '../EmailVerificationBanner';
import { ArenaAccount } from './ArenaAccount';
import { ArenaLink } from './ArenaAccountLinks';
import { SIGN_IN_HREF } from './accountLogic';
import { FlameIcon } from './icons';

export type ArenaSection = 'home' | 'archive' | 'challenges' | 'leaderboard';

const LINKS: Array<{ id: ArenaSection; label: string; href: string }> = [
  { id: 'home', label: 'Home', href: '/' },
  { id: 'archive', label: 'The Archive', href: '/arena/archive' },
  { id: 'challenges', label: 'Challenges', href: '/arena/challenges' },
  { id: 'leaderboard', label: 'Leaderboard', href: '/arena/leaderboard' },
];

/**
 * Top bar inside the screen. `landing` hides Home and, signed out, shows
 * "Sign in" and "Start free"; `player` shows the streak and points; `compact`
 * is the smaller bar used on The Archive and Profile. Signed in, every bar
 * ends in the profile icon that opens the account menu.
 */
export function ArenaNav({
  active,
  variant,
  stats,
}: {
  active: ArenaSection;
  variant: 'landing' | 'player' | 'compact';
  /** The streak and points in the `player` bar, when the screen already has them. */
  stats?: { streak: number; points: number };
}) {
  const token = useAuthStore((s) => s.token);
  const me = useArenaMe((s) => s.me);
  const load = useArenaMe((s) => s.load);
  const needsMe = variant === 'player' && !stats && !!token;
  useEffect(() => {
    if (needsMe && token) void load(token);
  }, [needsMe, token, load]);
  const streak = stats?.streak ?? me?.streak.current ?? 0;
  const points = stats?.points ?? me?.points.season ?? 0;
  const compact = variant === 'compact';
  const links = variant === 'landing' ? LINKS.filter((l) => l.id !== 'home') : LINKS;

  const bar = (
    <nav
      aria-label="Arena"
      className="ar-row ar-nav ar-pad"
      style={{
        justifyContent: 'space-between',
        paddingTop: compact ? 'clamp(12px,1.4vw,16px)' : 'clamp(14px,1.6vw,20px)',
        paddingBottom: compact ? 'clamp(12px,1.4vw,16px)' : 'clamp(14px,1.6vw,20px)',
        borderBottom: '1px solid rgba(255,106,61,.2)',
      }}
    >
      <div className="ar-row ar-nav-main" style={{ gap: compact ? 36 : 40 }}>
        <Link href="/" className="ar-wordmark" style={compact ? { fontSize: 16 } : undefined}>
          whip<span>arc</span>
        </Link>
        <div className="ar-row ar-nav-links" style={{ gap: compact ? 18 : 22 }}>
          {links.map((l) => {
            // Home is where signed-out visitors start, so only the other
            // links go through sign-in.
            const NavLink = l.id === 'home' ? Link : ArenaLink;
            return (
              <NavLink
                key={l.id}
                href={l.href}
                className="ar-navlink"
                aria-current={l.id === active ? 'page' : undefined}
                style={compact ? { fontSize: 10 } : undefined}
              >
                {l.label}
              </NavLink>
            );
          })}
        </div>
      </div>

      <div className="ar-row ar-nav-right" style={{ gap: 18 }}>
        {variant === 'player' && (
          <>
            <div className="ar-row ar-mono" style={{ gap: 6, fontSize: 11, fontWeight: 600, color: '#F59E0B' }}>
              <FlameIcon size={13} />
              <span>
                {streak}
                <span className="ar-not-phone"> DAY STREAK</span>
              </span>
            </div>
            <span className="ar-mono ar-not-phone" style={{ fontSize: 11, color: '#A3826E' }}>
              {points.toLocaleString('en-US')} PTS
            </span>
          </>
        )}
        <ArenaAccount
          signedOut={
            variant === 'landing' ? (
              <div className="ar-row" style={{ gap: 16 }}>
                <Link href={SIGN_IN_HREF} className="ar-signin ar-mono">
                  SIGN IN
                </Link>
                <ArenaLink href="/arena/challenges" className="ar-btn" style={{ fontSize: 12, padding: '8px 16px', borderRadius: 6 }}>
                  Start free
                </ArenaLink>
              </div>
            ) : undefined
          }
        />
      </div>
    </nav>
  );

  // The landing page is at "/", outside the Arena screens that show the strip.
  if (variant === 'landing') return bar;
  return (
    <>
      {bar}
      <EmailVerificationBanner arena />
    </>
  );
}
