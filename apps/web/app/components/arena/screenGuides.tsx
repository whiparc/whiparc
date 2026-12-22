'use client';

import { useEffect, useMemo, useState } from 'react';
import { useAuthStore } from '../../store/useAuthStore';
import { useVerificationStore } from '../../store/useVerificationStore';
import type { AccountView } from './accountLogic';
import {
  CASES,
  caseNumber,
  solvedCount,
  type ArenaCase,
} from './arenaData';
import { ScreenArcie } from './ScreenArcie';
import {
  ACCOUNT_SCRIPT,
  BILLING_SCRIPT,
  CLI_SCRIPT,
  HANDLE_CHANGE_MOMENTS,
  HANDLE_SCRIPT,
  PLANS_SCRIPT,
  SIGN_IN_SCRIPT,
  SIGN_UP_SCRIPT,
  archiveScript,
  withCardIdle,
  caseScript,
  challengesScript,
  profileScript,
  workspaceScript,
  type Script,
} from './screenScripts';

// One Arcie per screen: the script filled with that screen's data, and the
// moment its state calls for.

/** The one case his case-specific lines were written about. */
const ON_FIRE = 'the-pipeline-is-on-fire';
/** How long on an unsolved console before he offers a hint. */
const STUCK_AFTER_MS = 5 * 60 * 1000;

/** Whether a number got better since this player last saw this screen. */
function useImproved(name: string, value: number, better: (now: number, before: number) => boolean): boolean {
  const userId = useAuthStore((s) => s.user?.id ?? '');
  const key = `whiparc-arcie:${userId}:${name}`;
  const [improved] = useState(() => {
    if (typeof window === 'undefined') return false;
    const before = window.localStorage.getItem(key);
    return before !== null && better(value, Number(before));
  });
  useEffect(() => {
    window.localStorage.setItem(key, String(value));
  }, [key, value]);
  return improved;
}

export function ChallengesArcie({ empty, solved, resetsIn }: { empty: boolean; solved: number; resetsIn: string }) {
  const script = useMemo(
    () => challengesScript({ total: CASES.length, solved, resetsIn }),
    [solved, resetsIn],
  );
  const justClosed = useImproved('closed', solved, (now, before) => now > before);
  const strip = useStripMoment();
  const moment = strip ?? (empty ? 'empty' : justClosed ? 'closed' : 'arrive');
  return <ScreenArcie spot="challenges" script={script} moment={moment} walkFrom="left" />;
}

/** What the verify strip calls for, or null when there is nothing to say. */
function useStripMoment(): string | null {
  const user = useAuthStore((s) => s.user);
  const { sending, sentNotice, errorNotice } = useVerificationStore();
  const unverified = !!user && !user.email_verified;
  // Only someone who saw the strip is told it has gone.
  const [sawStrip, setSawStrip] = useState(unverified);
  if (unverified && !sawStrip) setSawStrip(true);
  if (!unverified) return sawStrip ? 'verified' : null;
  if (sending) return 'resending';
  if (errorNotice) return 'sendFailed';
  if (sentNotice) return 'linkSent';
  return 'unverified';
}

/** `unlock` is set while the case-unlocked moment plays: the case that opened, and the phase. */
export function ArchiveArcie({
  cases,
  unlock,
  settled,
}: {
  cases: ArenaCase[];
  unlock?: { phase: 'closing' | 'unsealing' | 'ready'; opened: ArenaCase };
  /** The case a finished unlock opened, so his idle lines are about it. */
  settled?: ArenaCase;
}) {
  const solved = solvedCount(cases);
  const open = cases.find((c) => c.status === 'current');
  const opened = unlock?.opened;
  const stillOpen = (opened ?? settled) && !(opened ?? settled)?.solved ? (opened ?? settled) : undefined;
  const script = useMemo(
    () =>
      archiveScript({
        total: CASES.length,
        solved,
        next: open ? { num: caseNumber(open.num), onFire: open.slug === ON_FIRE } : undefined,
        unlock: opened ? { openedNum: caseNumber(opened.num), openedTitle: opened.title } : undefined,
        opened: stillOpen ? { num: caseNumber(stillOpen.num) } : undefined,
      }),
    [solved, open, opened, stillOpen],
  );
  return <ScreenArcie spot="archive" script={script} moment={unlock?.phase ?? (open ? 'arrive' : 'all')} walkFrom="right" />;
}

export function CaseArcie({ arenaCase, preview = false }: { arenaCase: ArenaCase; preview?: boolean }) {
  const script = useMemo(
    () =>
      caseScript({
        num: caseNumber(arenaCase.num),
        title: arenaCase.title,
        onFire: arenaCase.slug === ON_FIRE,
        hasConsole: true,
        preview,
      }),
    [arenaCase, preview],
  );
  return <ScreenArcie spot="case" script={script} moment={preview ? 'preview' : 'arrive'} caseSlug={arenaCase.slug} />;
}

/**
 * `moment` is what the console is showing (a key of workspaceScript), or
 * undefined to fall back to the sandbox-ready line, or the stuck hint after
 * five minutes without a closed case.
 */
export function ConsoleArcie({
  passed,
  total,
  failing,
  moment,
  closed,
  caseSlug,
}: {
  caseSlug?: string;
  passed: number;
  total: number;
  failing?: string;
  moment?: string;
  closed: boolean;
}) {
  const base = useMemo(() => workspaceScript({ passed, total, failing }), [passed, total, failing]);
  // The hosted-time and CLI cards each have one idle line of their own.
  const script = useMemo(() => withCardIdle(base, moment), [base, moment]);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    if (closed) return;
    const timer = setTimeout(() => setStuck(true), STUCK_AFTER_MS);
    return () => clearTimeout(timer);
  }, [closed]);

  return <ScreenArcie spot="console" script={script} moment={moment ?? (stuck ? 'stuck' : 'ready')} caseSlug={caseSlug} />;
}

/** `handle` is a handle-form moment (pick, bad, taken, saved) while that card is open. */
export function ProfileArcie({
  handle,
  rank,
  percentile,
  streakDays,
  badges,
  dailyBonus,
  dailyDone,
}: {
  handle?: string;
  /** 0 while the player is unranked. */
  rank: number;
  percentile: string;
  streakDays: number;
  badges: number;
  dailyBonus?: number;
  dailyDone?: boolean;
}) {
  const script = useMemo(
    () => {
      const base = profileScript({ rank, percentile, streakDays, badges, dailyBonus, dailyDone });
      return { ...base, moments: { ...base.moments, ...HANDLE_SCRIPT.moments, ...HANDLE_CHANGE_MOMENTS } };
    },
    [rank, percentile, streakDays, badges, dailyBonus, dailyDone],
  );
  const rankedUp = useImproved('rank', rank, (now, before) => now < before);
  // Changing a handle from the profile has its own two lines.
  const handleKey = handle === 'pick' ? 'change' : handle === 'saved' ? 'updated' : handle;
  return <ScreenArcie spot="profile" script={script} moment={handleKey ?? (rankedUp ? 'rankup' : 'arrive')} />;
}

/** On the pick-your-handle page: `moment` is pick, bad, taken or saved. */
export function HandleArcie({ moment }: { moment: string }) {
  return <ScreenArcie spot="challenges" script={HANDLE_SCRIPT} moment={moment} walkFrom="left" />;
}

/** On the Plans page: his corner changes tone for a Pro player. */
export function PlansArcie({ pro }: { pro: boolean }) {
  return <ScreenArcie spot="profile" script={PLANS_SCRIPT} moment={pro ? 'pro' : 'main'} />;
}

/** On the CLI install page: `moment` is a key of CLI_SCRIPT. He stands in the bottom-right lane. */
export function CliArcie({ moment }: { moment: string }) {
  return <ScreenArcie spot="profile" script={CLI_SCRIPT} moment={moment} />;
}

/**
 * On checkout, Manage billing and the waitlist: `moment` is a key of BILLING_SCRIPT.
 * He says nothing extra while the provider is confirming a payment.
 */
export function BillingArcie({ moment }: { moment: string }) {
  const script = useMemo(
    () => ({ ...BILLING_SCRIPT, tour: [moment], idle: moment === 'processing' ? [] : BILLING_SCRIPT.idle }),
    [moment],
  );
  return <ScreenArcie spot="profile" script={script} moment={moment} />;
}

export function AccountArcie({ view, deleting }: { view: AccountView; deleting: boolean }) {
  const moment = deleting ? 'delete' : view === 'profile' || view === 'data' ? view : 'open';
  return <ScreenArcie spot={deleting ? 'account-delete' : 'account'} script={ACCOUNT_SCRIPT} moment={moment} />;
}

/** On the sign-in and sign-up card. */
export function AccessArcie({ signUp, moment }: { signUp: boolean; moment: string }) {
  return (
    <ScreenArcie
      key={signUp ? 'sign-up' : 'sign-in'}
      spot="hold"
      script={signUp ? SIGN_UP_SCRIPT : SIGN_IN_SCRIPT}
      moment={moment}
    />
  );
}

/**
 * On the password, verify-email and invite cards. A click on him says the line
 * for what the page is showing now.
 */
export function HoldArcie({ script, moment }: { script: Script; moment: string }) {
  const current = useMemo(() => ({ ...script, tour: [moment] }), [script, moment]);
  return <ScreenArcie spot="hold" script={current} moment={moment} />;
}
