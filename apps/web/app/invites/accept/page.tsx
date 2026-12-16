'use client';

import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuthStore } from '../../store/useAuthStore';
import { AccessStatusScreen, AccessTerminal } from '../../components/arena/ArenaAccess';
import { AccessAction, AccessHeading, AccessLinkItem, AccessMessage, AccessWaiting } from '../../components/arena/AccessCard';
import { HoldArcie } from '../../components/arena/screenGuides';
import { INVITE_SCRIPT } from '../../components/arena/screenScripts';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8080';

// Mirrors apps/api/teams.go's handleInvitePreview (GET /api/invites/{token}/preview).
interface InvitePreview {
  team_name: string;
  invited_by_name: string;
  email: string;
  role: string;
  status: string;
  expired: boolean;
}

// Product-memory 08.5 item E1. The page an invite email points to.
//
// Three situations, all driven by the invite's own preview (public — the
// recipient may not have an account yet):
//   - signed out: say what's on offer and send them to create an account or
//     sign in, with the invited email prefilled and ?redirect back here;
//   - signed in as a different email than the invite: say so, and offer to
//     sign out (this page then falls into the signed-out case) instead of
//     firing an accept that can only 403;
//   - signed in as the invited email: accept, exactly once.
function AcceptInviteContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const token = searchParams.get('token');
  const { user, hasHydrated, token: authToken, logout, setSessionFromToken } = useAuthStore();

  const [preview, setPreview] = useState<InvitePreview | 'loading' | 'notfound'>('loading');
  const [status, setStatus] = useState<'idle' | 'accepting' | 'success' | 'error'>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const [joinedTeamId, setJoinedTeamId] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_URL}/api/invites/${encodeURIComponent(token)}/preview`);
        if (cancelled) return;
        setPreview(res.ok ? await res.json() : 'notfound');
      } catch {
        if (!cancelled) setPreview('notfound');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const invite = typeof preview === 'object' ? preview : null;
  const emailMatches = !!(invite && user && invite.email.toLowerCase() === user.email.toLowerCase());

  // One accept request per token. The POST isn't abortable in any useful
  // sense (the server has already acted by the time a cleanup could run), so
  // a re-run of this effect — React StrictMode in dev, or `user` being
  // replaced by the fetchMe() that follows every sign-in — used to fire a
  // second POST whose "no longer valid" reply overwrote the first one's
  // success on screen.
  const acceptedFor = useRef<string | null>(null);

  useEffect(() => {
    if (!token || !authToken || !emailMatches || acceptedFor.current === token) return;
    acceptedFor.current = token;

    (async () => {
      setStatus('accepting');
      try {
        const res = await fetch(`${API_URL}/api/invites/${encodeURIComponent(token)}/accept`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${authToken}` },
        });
        if (!res.ok) {
          const detail = (await res.text().catch(() => '')).trim();
          throw new Error(detail || `Request failed with status ${res.status}`);
        }
        const data: { team_id: string; token?: string } = await res.json();
        // Accepting can flip email_verified (the invite proves the mailbox),
        // which rides in the JWT — swap to the freshly signed one.
        if (data.token) setSessionFromToken(data.token);
        // Land the person on the team they just joined: the dashboard's team
        // switcher and /team both read this key.
        try {
          localStorage.setItem('whiparc-current-team', data.team_id);
        } catch {
          // storage unavailable — they'll just land on their default team
        }
        setJoinedTeamId(data.team_id);
        setStatus('success');
      } catch (err) {
        setStatus('error');
        setMessage(err instanceof Error ? err.message : 'Failed to accept invite.');
      }
    })();
  }, [token, authToken, emailMatches, setSessionFromToken]);

  // Every state is the same terminal; only the list and his line change.
  const terminal = (moment: string, children: ReactNode) => (
    <AccessTerminal
      transmission="Someone wants you on their team. Rare. I’d take it."
      guide={<HoldArcie script={INVITE_SCRIPT} moment={moment} />}
    >
      {children}
    </AccessTerminal>
  );

  if (!token) {
    return terminal(
      'noLink',
      <>
        <AccessHeading title="MISSING INVITE LINK">Missing invite link. This page needs the link from an invite email.</AccessHeading>
        <ol className="ac-list">
          <AccessAction label="ARENA" href="/arena/challenges" />
        </ol>
      </>,
    );
  }

  if (!hasHydrated || preview === 'loading') {
    return terminal('loading', <AccessWaiting title="LOADING INVITE" text="Loading invite..." />);
  }

  if (preview === 'notfound' || !invite) {
    return terminal(
      'notFound',
      <>
        <AccessHeading title="INVITE NOT FOUND">Invite not found</AccessHeading>
        <AccessMessage tone="err">This invite link isn&apos;t valid. Ask the team admin to send a new one.</AccessMessage>
        <ol className="ac-list">
          <AccessAction label="ARENA" href="/arena/challenges" />
        </ol>
      </>,
    );
  }

  const redirect = `/invites/accept?token=${encodeURIComponent(token)}`;
  const authQuery = `email=${encodeURIComponent(invite.email)}&redirect=${encodeURIComponent(redirect)}`;
  const offer = (
    <AccessHeading title={`JOIN ${invite.team_name.toUpperCase()}`}>
      Join {invite.team_name}. <b>{invite.invited_by_name}</b> invited <b>{invite.email}</b> to join as <b>{invite.role.toLowerCase()}</b>.
    </AccessHeading>
  );

  // Not signed in.
  if (!user || !authToken) {
    if (invite.status !== 'PENDING' || invite.expired) {
      const used = invite.status === 'ACCEPTED';
      return terminal(
        used ? 'used' : 'expired',
        <>
          <AccessHeading title="INVITE UNAVAILABLE">
            Invite unavailable.{' '}
            {used
              ? 'This invite has already been used. Sign in to find the team.'
              : 'This invite has expired. Ask the team admin to send a new one.'}
          </AccessHeading>
          <ol className="ac-list">
            <AccessAction label="SIGN IN" href={`/login?${authQuery}`} />
          </ol>
        </>,
      );
    }
    return terminal(
      'arrive',
      <>
        {offer}
        <ol className="ac-list">
          <AccessAction label="CREATE ACCOUNT" href={`/login?mode=signup&${authQuery}`} />
          <AccessLinkItem n={2} label="I ALREADY HAVE AN ACCOUNT" href={`/login?${authQuery}`} />
        </ol>
      </>,
    );
  }

  // Signed in as someone else.
  if (!emailMatches) {
    return terminal(
      'other',
      <>
        {offer}
        <AccessMessage tone="err">
          You&apos;re signed in as <b>{user.email}</b>, but this invite is for a different address.
        </AccessMessage>
        <ol className="ac-list">
          <AccessAction label="SIGN OUT AND CONTINUE" onClick={() => logout()} />
          <AccessLinkItem n={2} label="ARENA" href="/arena/challenges" />
        </ol>
      </>,
    );
  }

  // Signed in as the invitee.
  if (status === 'success') {
    return terminal(
      'joined',
      <>
        <AccessHeading title={`JOINED ${invite.team_name.toUpperCase()}`}>
          You&apos;ve joined {invite.team_name}. Your email is verified and you now have access to the team.
        </AccessHeading>
        <ol className="ac-list">
          <AccessAction label="GO TO TEAM" onClick={() => router.push(joinedTeamId ? '/team' : '/arena/challenges')} />
          <AccessLinkItem n={2} label="ARENA" href="/arena/challenges" />
        </ol>
      </>,
    );
  }

  if (status === 'error') {
    return terminal(
      'failed',
      <>
        <AccessHeading title="COULDN'T ACCEPT INVITE">Couldn&apos;t accept invite</AccessHeading>
        <AccessMessage tone="err">{message}</AccessMessage>
        <ol className="ac-list">
          <AccessAction label="ARENA" href="/arena/challenges" />
        </ol>
      </>,
    );
  }

  return terminal('joining', <AccessWaiting title="JOINING THE TEAM" text="Joining the team..." />);
}

export default function AcceptInvitePage() {
  return (
    <Suspense fallback={<AccessStatusScreen state="loading" />}>
      <AcceptInviteContent />
    </Suspense>
  );
}
