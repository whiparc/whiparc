'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useAuthStore } from '../../store/useAuthStore';
import { useArenaMe } from './arenaApi';
import { arena, API_URL } from './arenaClient';
import { ArenaFrame } from './ArenaFrame';
import { ArenaNav } from './ArenaNav';
import { CLI_INSTALL, type CliOs } from './arenaSample';
import {
  cliCommands,
  cliMoment,
  codeParts,
  detectOs,
  nextPair,
  readOs,
  stepStates,
  type PairState,
} from './cliLogic';
import { CheckIcon, Line } from './icons';
import { CliArcie } from './screenGuides';
import './arenaScreens.css';

const COPY_PATH = 'M9 9h10v10H9zM5 15V5h10';
const DOWNLOAD_PATH = 'M12 4v11m0 0l-4-4m4 4l4-4M5 20h14';
const WARN_PATH = 'M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z';
const LAPTOP_PATH = 'M4 5h16v11H4zM2 20h20';

const OS_ORDER: Array<{ id: CliOs; label: string }> = [
  { id: 'mac', label: 'MACOS' },
  { id: 'win', label: 'WINDOWS' },
  { id: 'linux', label: 'LINUX' },
];

const TROUBLE: Array<{ title: string; body: ReactNode; say?: string }> = [
  {
    title: "Docker isn't running",
    body: 'The CLI says "Docker not found". Start Docker Desktop, or the docker service on Linux, then try again.',
    say: 'noDocker',
  },
  {
    title: 'Command not found',
    body: "Open a new terminal after installing. On Windows, sign out and back in if it still isn't found.",
  },
  {
    title: 'Behind a company proxy',
    body: (
      <>
        Set HTTPS_PROXY before whiparc arena login. More in the <Link href={CLI_INSTALL.docs} style={{ color: '#FFB08A' }}>CLI docs</Link>.
      </>
    ),
  },
  {
    title: 'Old version',
    body: `"unknown command" for arena means your CLI is too old: whiparc arena needs a release newer than ${CLI_INSTALL.lastWithoutArena}. Run the install command again to update.`,
  },
];

interface Machine {
  machine: string;
  os: string;
}

/** The first computer shown (?os= or the browser's own) and the code the terminal's link carries. */
function readStart(): { os: CliOs; code: string } {
  if (typeof window === 'undefined') return { os: 'mac', code: '' };
  const q = new URLSearchParams(window.location.search);
  return {
    os: readOs(q.get('os')) ?? detectOs(window.navigator.userAgent),
    code: q.get('code') ?? '',
  };
}

function Command({ command, label, onCopy }: { command: string; label: string; onCopy: (command: string) => void }) {
  return (
    <div className="ar-cmd">
      <span style={{ overflowWrap: 'anywhere' }}>
        <span className="ar-cmd-p">$ </span>
        {command}
      </span>
      <button
        type="button"
        className="ar-bs"
        aria-label={`Copy command: ${label}`}
        onClick={() => onCopy(command)}
        style={{ width: 30, height: 30, minHeight: 30, padding: 0, flexShrink: 0, borderRadius: '50%' }}
      >
        <Line d={COPY_PATH} size={14} color="#FFD4B0" />
      </button>
    </div>
  );
}

function Step({ n, state, title, children }: { n: number; state: 'todo' | 'done' | 'now'; title: string; children: ReactNode }) {
  return (
    <li className="ar-row" style={{ gap: 14, alignItems: 'flex-start', padding: '16px 0', borderTop: '1px dashed rgba(255,106,61,.18)' }}>
      <span
        className="ar-mono"
        data-step-state={state}
        style={{
          width: 28,
          height: 28,
          borderRadius: '50%',
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 12,
          fontWeight: 700,
          border: `2px solid ${state === 'todo' ? 'rgba(255,106,61,.45)' : '#FF6A3D'}`,
          background: state === 'done' ? '#FF6A3D' : 'transparent',
          color: state === 'done' ? '#0A0906' : '#FFD4B0',
          boxShadow: state === 'now' && n === 4 ? '0 0 12px rgba(255,106,61,.45)' : undefined,
        }}
      >
        {state === 'done' ? <CheckIcon size={13} color="#0A0906" width={3} /> : n}
        <span className="ar-sr-only">{state === 'done' ? ' (done)' : ''}</span>
      </span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <h2 style={{ fontSize: 15, fontWeight: 700, color: '#FFD4B0', margin: '3px 0 8px' }}>{title}</h2>
        {children}
      </div>
    </li>
  );
}

function PairBox({
  pair,
  signedIn,
  code,
  machine,
  handle,
  onCode,
  onRetry,
  onConfirm,
  onDeny,
}: {
  pair: PairState;
  signedIn: boolean;
  code: string;
  machine: Machine | null;
  handle: string;
  onCode: (code: string) => void;
  onRetry: () => void;
  onConfirm: () => void;
  onDeny: () => void;
}) {
  const [typed, setTyped] = useState('');
  if (!signedIn) {
    return (
      <div
        className="ar-amber-card ar-row"
        style={{ gap: 12, padding: '12px 14px', marginTop: 10, flexWrap: 'wrap', borderColor: 'rgba(245,158,11,.5)' }}
      >
        <Line d={WARN_PATH} size={16} color="#F59E0B" />
        <div style={{ flex: 1, minWidth: 180 }}>
          <div className="ar-mono" style={{ fontSize: 11, fontWeight: 700, color: '#F59E0B' }}>
            SIGN IN FIRST
          </div>
          <div className="ar-note">Your machine pairs with your Whiparc account, so this page needs to know who you are.</div>
        </div>
        <Link href={`/login?redirect=${encodeURIComponent(code ? `/arena/cli?code=${code}` : '/arena/cli')}`} className="ar-ba" style={{ minHeight: 34 }}>
          Sign in
        </Link>
      </div>
    );
  }
  if (pair === 'wait') {
    return (
      <div
        className="ar-row"
        style={{ gap: 10, padding: '12px 14px', border: '1px dashed rgba(245,158,11,.5)', borderRadius: 10, marginTop: 10, flexWrap: 'wrap' }}
      >
        <span className="ar-spin" aria-hidden="true" />
        <div role="status" style={{ flex: 1, minWidth: 180 }}>
          <div className="ar-mono ar-pulse" style={{ fontSize: 11, fontWeight: 700, color: '#F59E0B' }}>
            WAITING FOR YOUR TERMINAL
          </div>
          <div className="ar-note">When you run whiparc arena login, a code shows up here and in your terminal.</div>
        </div>
        <form
          className="ar-row"
          style={{ gap: 8, flexWrap: 'wrap' }}
          onSubmit={(e) => {
            e.preventDefault();
            if (typed.trim()) onCode(typed.trim().toUpperCase());
          }}
        >
          <input className="ar-field" aria-label="Pairing code" placeholder="XXXX-XXXX" value={typed} onChange={(e) => setTyped(e.target.value)} style={{ width: 130 }} />
          <button type="submit" className="ar-bs" style={{ minHeight: 34 }}>
            Check code
          </button>
        </form>
      </div>
    );
  }
  if (pair === 'code') {
    const { left, right } = codeParts(code);
    const box = (c: string, i: number) => (
      <span
        key={`${c}${i}`}
        className="ar-mono"
        aria-hidden="true"
        style={{
          flex: '0 1 30px',
          minWidth: 0,
          height: 40,
          border: '1px solid rgba(245,158,11,.6)',
          borderRadius: 6,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 20,
          fontWeight: 700,
          color: '#F59E0B',
          background: 'rgba(245,158,11,.06)',
        }}
      >
        {c}
      </span>
    );
    return (
      <div
        className="ar-rise"
        style={{
          marginTop: 10,
          padding: 16,
          border: '1px solid rgba(245,158,11,.6)',
          borderRadius: 12,
          background: 'rgba(245,158,11,.05)',
          boxShadow: '0 0 30px rgba(245,158,11,.12)',
        }}
      >
        <div className="ar-kick">* A MACHINE WANTS TO PAIR *</div>
        <div style={{ fontSize: 14, fontWeight: 700, color: '#FFD4B0', margin: '6px 0 10px' }}>Does your terminal show this code?</div>
        <div className="ar-row" style={{ gap: 6 }} role="img" aria-label={`Pairing code ${code}`}>
          {left.map(box)}
          <span className="ar-mono" aria-hidden="true" style={{ color: '#8A6450', fontSize: 20 }}>
            –
          </span>
          {right.map(box)}
        </div>
        <p className="ar-note" style={{ margin: '10px 0 12px' }}>
          Asked from {machine?.machine} · {machine?.os}. The code stops working {Math.round(CLI_INSTALL.pairing.expiresInS / 60)} minutes after it was made.
        </p>
        <div className="ar-row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className="ar-ba" onClick={onConfirm}>
            Yes, pair this machine
          </button>
          <button type="button" className="ar-bs" onClick={onDeny}>
            No, that&apos;s not me
          </button>
        </div>
      </div>
    );
  }
  if (pair === 'paired') {
    return (
      <div
        role="status"
        className="ar-row ar-rise"
        style={{ gap: 10, padding: '12px 14px', border: '1px solid rgba(34,197,94,.45)', borderRadius: 10, background: 'rgba(34,197,94,.07)', marginTop: 10 }}
      >
        <CheckIcon size={16} color="#22C55E" />
        <div style={{ flex: 1 }}>
          <div className="ar-mono" style={{ fontSize: 11, fontWeight: 700, color: '#22C55E' }}>
            PAIRED · {machine?.machine}
          </div>
          <div className="ar-note">Your terminal says &quot;Signed in as {handle}&quot;. You can close the code in the terminal.</div>
        </div>
      </div>
    );
  }
  const expired = pair === 'expired';
  return (
    <div
      role="status"
      className="ar-row"
      style={{ gap: 10, padding: '12px 14px', border: '1px solid rgba(239,68,68,.45)', borderRadius: 10, background: 'rgba(239,68,68,.06)', marginTop: 10, flexWrap: 'wrap' }}
    >
      <Line d={WARN_PATH} size={16} color="#F87171" />
      <div style={{ flex: 1, minWidth: 180 }}>
        <div className="ar-mono" style={{ fontSize: 11, fontWeight: 700, color: '#F87171' }}>
          {expired ? 'CODE EXPIRED' : 'NOT PAIRED'}
        </div>
        <div className="ar-note">
          {expired
            ? `Codes last ${Math.round(CLI_INSTALL.pairing.expiresInS / 60)} minutes. Run whiparc arena login again for a new one.`
            : "Nothing was connected. If you didn't run whiparc arena login yourself, change your password."}
        </div>
      </div>
      {!expired && (
        <button type="button" className="ar-bs" style={{ minHeight: 34 }} onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

/**
 * The CLI install page the hosted-time card's "Download the CLI" opens: the
 * four steps for the visitor's computer and the troubleshooting card. Opened
 * with the terminal's code (?code=), it is instead a screen with the pairing
 * card alone, so that approving takes one click.
 */
export function ArenaCli() {
  const token = useAuthStore((s) => s.token);
  const signedIn = !!token;
  const [start] = useState(readStart);
  const [os, setOs] = useState<CliOs>(start.os);
  const [pair, setPair] = useState<PairState>('wait');
  const [last, setLast] = useState<'os' | 'copied' | null>(null);
  const [code, setCode] = useState(start.code);
  const [machine, setMachine] = useState<Machine | null>(null);
  const handle = useArenaMe((s) => s.me?.handle) ?? 'your handle';
  const loadMe = useArenaMe((s) => s.load);
  useEffect(() => {
    if (token) void loadMe(token);
  }, [token, loadMe]);
  useEffect(() => {
    if (!token || !code) return;
    void arena<Machine>(`/api/arena/cli/device?code=${encodeURIComponent(code)}`, { token }).then((res) => {
      if (res.ok) setMachine(res.data);
      setPair(res.ok ? 'code' : 'expired');
      setLast(null);
    });
  }, [token, code]);
  // The newest stable CLI release, for the version shown and the package link.
  const [release, setRelease] = useState<{ version: string; htmlUrl: string } | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch(`${API_URL}/api/cli/releases`)
      .then((res) => (res.ok ? res.json() : []))
      .then((all: Array<{ version: string; htmlUrl: string; prerelease: boolean }>) => {
        if (!cancelled) setRelease(all.find((r) => !r.prerelease) ?? null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  const [copied, setCopied] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(toastTimer.current), []);

  // A code that nobody answers runs out, as the page says it will.
  useEffect(() => {
    if (pair !== 'code') return;
    const t = setTimeout(() => {
      setPair((p) => nextPair(p, 'expire'));
      setLast(null);
    }, CLI_INSTALL.pairing.expiresInS * 1000);
    return () => clearTimeout(t);
  }, [pair]);

  function copy(text: string) {
    void window.navigator.clipboard?.writeText(text).then(
      () => {
        setCopied(true);
        setLast('copied');
        clearTimeout(toastTimer.current);
        toastTimer.current = setTimeout(() => setCopied(false), CLI_INSTALL.toastMs);
      },
      () => undefined,
    );
  }

  function pairing(event: 'confirm' | 'deny') {
    setPair((p) => nextPair(p, event));
    setLast(null);
  }

  async function approve() {
    const res = await arena('/api/arena/cli/approve', { token, method: 'POST', body: { code } });
    if (res.ok) pairing('confirm');
    else setPair('expired');
  }

  function retry() {
    setCode('');
    setMachine(null);
    setPair('wait');
  }

  const copy1 = CLI_INSTALL.os[os];
  const commands = cliCommands(os);
  const states = stepStates(signedIn ? pair : 'wait');
  const pairBox = (
    <PairBox
      pair={pair}
      signedIn={signedIn}
      code={code}
      machine={machine}
      handle={handle}
      onCode={setCode}
      onRetry={retry}
      onConfirm={() => void approve()}
      onDeny={() => pairing('deny')}
    />
  );

  // The page whiparc arena login opens.
  if (start.code) {
    return (
      <ArenaFrame unit="DISPLAY UNIT · WD-06" shortUnit="WD-06 · CLI" meta="CLI · PAIR">
        <main
          style={{ minHeight: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20, boxSizing: 'border-box' }}
        >
          <div style={{ width: '100%', maxWidth: 520 }}>
            <h1 className="ar-sr-only">Pair this machine</h1>
            {pairBox}
          </div>
        </main>
      </ArenaFrame>
    );
  }

  return (
    <ArenaFrame unit="DISPLAY UNIT · WD-06" shortUnit="WD-06 · CLI" meta="CLI · INSTALL AND PAIR" guide={<CliArcie moment={cliMoment(last, signedIn ? pair : 'wait')} />}>
      <ArenaNav active="home" variant={signedIn ? 'compact' : 'landing'} />

      <div className="ar-pad" style={{ paddingTop: 'clamp(30px,3.5vw,44px)', paddingBottom: 48 }}>
        <div className="ar-row" style={{ justifyContent: 'space-between', alignItems: 'flex-end', gap: 16, flexWrap: 'wrap', marginBottom: 8 }}>
          <div style={{ maxWidth: 640 }}>
            <span className="ar-kick" style={{ display: 'block' }}>
              * WHIPARC CLI · PLAY ON YOUR MACHINE *
            </span>
            <h1 style={{ fontSize: 30, color: '#FFD4B0', marginTop: 10, textShadow: '0 0 10px rgba(255,106,61,.3)' }}>Install the Whiparc CLI</h1>
            <p style={{ fontSize: 13.5, lineHeight: 1.6, color: '#C98A64', margin: '10px 0 0' }}>
              Four steps, once. Then your cases run in Docker on your computer with no time limit. The free plan covers Case Files 01 and 02.
            </p>
          </div>
          <div>
            <div className="ar-seg" role="group" aria-label="Your computer">
              {OS_ORDER.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  className={os === o.id ? 'ar-on' : ''}
                  aria-pressed={os === o.id}
                  onClick={() => {
                    setOs(o.id);
                    setLast('os');
                    setCopied(false);
                  }}
                >
                  {o.label}
                </button>
              ))}
            </div>
            <p className="ar-note" style={{ margin: '8px 0 0' }}>
              We picked {CLI_INSTALL.os[start.os].name} from your browser. Not right? Pick yours.
            </p>
          </div>
        </div>

        <div className="ar-phone-only" role="note" style={{ margin: '14px 0 4px' }}>
          <div className="ar-amber-card ar-row" style={{ gap: 12, padding: '12px 14px', flexWrap: 'wrap' }}>
            <Line d={LAPTOP_PATH} size={18} color="#F59E0B" />
            <div style={{ flex: 1, minWidth: 160 }}>
              <div className="ar-mono" style={{ fontSize: 11, fontWeight: 700, color: '#F59E0B' }}>
                THE CLI RUNS ON A COMPUTER
              </div>
              <div className="ar-note">Open this page on your laptop, or send yourself the link.</div>
            </div>
            <button type="button" className="ar-bs" style={{ minHeight: 34 }} onClick={() => copy(window.location.href)}>
              Copy the link
            </button>
          </div>
        </div>

        <div className="ar-row" style={{ gap: 28, alignItems: 'flex-start', flexWrap: 'wrap', marginTop: 8 }}>
          <ol style={{ flex: '2 1 520px', minWidth: 0, maxWidth: 700, listStyle: 'none', margin: 0, padding: 0 }}>
            <Step n={1} state={states[0]} title="Install the Whiparc CLI">
              <p className="ar-note" style={{ margin: '0 0 10px' }}>
                {copy1.requires}
              </p>
              <Command command={copy1.command} label="install" onCopy={copy} />
              <div className="ar-row" style={{ gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
                <a href={os === 'linux' && release ? release.htmlUrl : copy1.altHref} className="ar-bs" style={{ minHeight: 36 }}>
                  <Line d={DOWNLOAD_PATH} size={14} color="#FFD4B0" />
                  {copy1.alt}
                </a>
              </div>
            </Step>
            <Step n={2} state={states[1]} title="Check it works">
              <Command command={commands.version} label="version" onCopy={copy} />
              <div className="ar-term" style={{ marginTop: 8 }}>
                <div>whiparc version {release?.version ?? '(number)'}</div>
              </div>
              <p className="ar-note" style={{ margin: '8px 0 0' }}>
                Says &quot;command not found&quot;? Close the terminal and open a new one, so it picks up the install.
              </p>
            </Step>
            <Step n={3} state={states[2]} title="Sign in and pair this machine">
              <Command command={commands.login} label="sign in" onCopy={copy} />
              <p className="ar-note" style={{ margin: '8px 0 0' }}>
                Your browser opens a page with a code. Check it matches the one in your terminal, then approve it.
              </p>
            </Step>
            <Step n={4} state={states[3]} title="Play a case">
              <Command command={commands.play} label="play a case" onCopy={copy} />
              <p className="ar-note" style={{ margin: '8px 0 0' }}>
                Starts the sandbox for Case File {CLI_INSTALL.exampleCase} in Docker and opens the console in your browser. Swap {CLI_INSTALL.exampleCase} for any
                case number. Runs on your machine use no hosted time.
              </p>
            </Step>
          </ol>

          <div style={{ flex: '1 1 280px', minWidth: 0, maxWidth: 340, paddingTop: 16 }}>
            <section className="ar-amber-card" style={{ padding: '18px 20px' }} aria-label="If something goes wrong">
              <div className="ar-kick">* IF SOMETHING GOES WRONG *</div>
              <div style={{ marginTop: 8 }}>
                {TROUBLE.map((t) => (
                  <div
                    key={t.title}
                    data-arcie-say={t.say}
                    style={{ padding: '10px 0', borderTop: '1px dashed rgba(255,106,61,.15)' }}
                  >
                    <h3 style={{ fontSize: 13, fontWeight: 700, color: '#FFD4B0' }}>{t.title}</h3>
                    <p className="ar-note" style={{ margin: '3px 0 0' }}>
                      {t.body}
                    </p>
                  </div>
                ))}
              </div>
            </section>
            <section className="ar-amber-card" style={{ padding: '18px 20px', marginTop: 16 }} aria-label="What the CLI does">
              <div className="ar-kick">* WHAT THE CLI DOES *</div>
              <p className="ar-note" style={{ margin: '8px 0 0' }}>
                It runs the case sandbox in Docker on your computer and talks to Whiparc only to sign you in, fetch the case and send check results. Your canvas
                still lives in the browser.
              </p>
              <div className="ar-row" style={{ gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                {release && <span className="ar-tag ar-t-mute">LATEST {release.version}</span>}
                <a href={CLI_INSTALL.repo} className="ar-tag ar-t-mute">OPEN SOURCE · MIT</a>
              </div>
            </section>
          </div>
        </div>
      </div>

      {copied && (
        <div className="ar-toast-layer">
          <div className="ar-toast ar-rise" role="status">
            <CheckIcon size={15} color="#22C55E" />
            <span className="ar-mono" style={{ fontSize: 11, fontWeight: 700, color: '#FFD4B0' }}>
              COPIED TO CLIPBOARD
            </span>
          </div>
        </div>
      )}
    </ArenaFrame>
  );
}
