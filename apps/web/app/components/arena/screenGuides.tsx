'use client';

import { useEffect, useMemo, useState } from 'react';
import { useAuthStore } from '../../store/useAuthStore';
import { useVerificationStore } from '../../store/useVerificationStore';
import type { AccountView } from './accountLogic';
import {
  BADGES,
  CASES,
  CASE_WORKSPACES,
  PLAYER,
  PROBLEM_OF_THE_DAY,
  caseNumber,
  passedCount,
  solvedCount,
  type ArenaCase,
} from './arenaData';
import { ScreenArcie } from './ScreenArcie';
import {
  ACCOUNT_SCRIPT,
  SIGN_IN_SCRIPT,
  SIGN_UP_SCRIPT,
  archiveScript,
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

export function ChallengesArcie({ empty }: { empty: boolean }) {
  const solved = solvedCount();
  const script = useMemo(
    () => challengesScript({ total: CASES.length, solved, resetsIn: PROBLEM_OF_THE_DAY.resetsIn }),
    [solved],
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

export function ArchiveArcie() {
  const solved = solvedCount();
  const open = CASES.find((c) => !c.solved);
  const script = useMemo(
    () =>
      archiveScript({
        total: CASES.length,
        solved,
        next: open ? { num: caseNumber(open.num), onFire: open.slug === ON_FIRE } : undefined,
      }),
    [solved, open],
  );
  return <ScreenArcie spot="archive" script={script} moment={open ? 'arrive' : 'all'} walkFrom="right" />;
}

export function CaseArcie({ arenaCase, preview = false }: { arenaCase: ArenaCase; preview?: boolean }) {
  const script = useMemo(
    () =>
      caseScript({
        num: caseNumber(arenaCase.num),
        title: arenaCase.title,
        onFire: arenaCase.slug === ON_FIRE,
        hasConsole: !!CASE_WORKSPACES[arenaCase.num],
        preview,
      }),
    [arenaCase, preview],
  );
  return <ScreenArcie spot="case" script={script} moment={preview ? 'preview' : 'arrive'} />;
}

export function ConsoleArcie({ caseNum, showingChecks }: { caseNum: number; showingChecks: boolean }) {
  const ws = CASE_WORKSPACES[caseNum];
  const passed = passedCount(ws.output);
  const total = ws.output.length;
  const script = useMemo(
    () => workspaceScript({ passed, total, failing: ws.resources.find((r) => r.state === 'fail')?.label }),
    [ws, passed, total],
  );
  const solved = passed === total;
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    if (solved) return;
    const timer = setTimeout(() => setStuck(true), STUCK_AFTER_MS);
    return () => clearTimeout(timer);
  }, [solved]);

  const moment = solved ? 'passed' : showingChecks ? 'checks' : stuck ? 'stuck' : 'ready';
  return <ScreenArcie spot="console" script={script} moment={moment} />;
}

export function ProfileArcie() {
  const script = useMemo(
    () =>
      profileScript({
        rank: PLAYER.rank,
        percentile: PLAYER.percentile,
        streakDays: PLAYER.streakDays,
        badges: BADGES.length,
      }),
    [],
  );
  const rankedUp = useImproved('rank', PLAYER.rank, (now, before) => now < before);
  return <ScreenArcie spot="profile" script={script} moment={rankedUp ? 'rankup' : 'arrive'} />;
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
