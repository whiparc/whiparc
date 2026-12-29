'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { HOSTED, LOCAL_PLAY } from './arenaSample';
import { METER_COLOR, meterFill, meterLabel, meterLevel } from './hostedLogic';
import { CheckIcon, Line } from './icons';
import './arenaScreens.css';

const CLOUD = 'M7 18a4 4 0 010-8 5 5 0 019.6-1.4A4.5 4.5 0 0117 18H7z';

/** The meter beside Run: hosted minutes left on the free plan. */
export function HostedMeter({ minutesLeft }: { minutesLeft: number }) {
  const level = meterLevel(minutesLeft);
  const color = METER_COLOR[level];
  return (
    <div
      className="ar-row"
      style={{ gap: 8 }}
      role="meter"
      aria-label="Hosted time left"
      aria-valuemin={0}
      aria-valuemax={HOSTED.capMinutes}
      aria-valuenow={Math.max(0, minutesLeft)}
      aria-valuetext={meterLabel(minutesLeft).toLowerCase()}
      data-testid="hosted-meter"
    >
      <Line d={CLOUD} size={14} color={color} />
      <span className="ar-lab ar-not-phone">HOSTED TIME</span>
      <span aria-hidden="true" style={{ width: 90, height: 5, borderRadius: 3, background: '#2A2117', overflow: 'hidden', flexShrink: 0 }}>
        <span style={{ display: 'block', height: '100%', width: `${meterFill(minutesLeft) * 100}%`, background: color }} />
      </span>
      <span className="ar-mono" style={{ fontSize: 10.5, fontWeight: 700, color, whiteSpace: 'nowrap' }}>
        {meterLabel(minutesLeft)}
      </span>
    </div>
  );
}

/** The toast that shows once, ten minutes before the allowance runs out. */
export function HostedToast({ onClose }: { onClose: () => void }) {
  return (
    <div className="ar-toast-layer" role="status">
      <div className="ar-toast ar-rise">
        <Line d={CLOUD} size={18} color="#F59E0B" />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="ar-kick" style={{ marginBottom: 3 }}>
            {HOSTED.warnAtMinutes} MINUTES OF HOSTED TIME LEFT
          </div>
          <div style={{ fontSize: 12, lineHeight: 1.5, color: '#C98A64' }}>
            Your current Run will finish. After that, keep going on your machine.
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label="Dismiss" style={{ background: 'none', border: 0, cursor: 'pointer', padding: 4 }}>
          <Line d="M18 6L6 18M6 6l12 12" size={14} color="#A3826E" />
        </button>
      </div>
    </div>
  );
}

export function useDialog(onClose?: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    const first = el?.querySelector<HTMLElement>('[data-autofocus]') ?? el;
    first?.focus();
    if (!onClose) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return ref;
}

/** Run answered 402: the free hosted time is spent. Two ways to carry on. */
export function HostedLimitModal({ onCli, onClose }: { onCli: () => void; onClose: () => void }) {
  const ref = useDialog(onClose);
  return (
    <div className="ar-ov">
      <div
        ref={ref}
        className="ar-modal ar-rise"
        role="dialog"
        aria-modal="true"
        aria-labelledby="hl-title"
        tabIndex={-1}
        style={{ maxWidth: 640, padding: 'clamp(20px,3vw,30px)', outline: 'none' }}
      >
        <span className="ar-kick" style={{ display: 'block', marginBottom: 10 }}>
          * HOSTED TIME USED UP · RUN NOT STARTED *
        </span>
        <h2 id="hl-title" style={{ fontSize: 24, color: '#FFD4B0' }}>
          Your free hosted time is spent
        </h2>
        <div className="ar-row" style={{ gap: 10, margin: '14px 0 8px' }}>
          <span aria-hidden="true" style={{ flex: 1, height: 6, borderRadius: 3, background: '#EF4444' }} />
          <span className="ar-mono" style={{ fontSize: 10.5, fontWeight: 700, color: '#F87171', whiteSpace: 'nowrap' }}>
            {HOSTED.capMinutes} / {HOSTED.capMinutes} MIN
          </span>
        </div>
        <p style={{ fontSize: 13, lineHeight: 1.6, color: '#C98A64', margin: '0 0 18px' }}>
          The free plan runs Case Files 01 and 02 in our sandbox, about 2 hours of live sandbox in all. Your canvas is saved and
          Validate still works. To keep running cases, pick one:
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
          <div className="ar-amber-card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <span className="ar-tag ar-t-pass" style={{ width: 'fit-content' }}>FREE · NO TIME LIMIT</span>
            <h3 style={{ fontSize: 15, color: '#FFD4B0' }}>Play on your machine</h3>
            <p className="ar-note" style={{ margin: 0, flex: 1 }}>
              The Whiparc CLI runs the sandbox in Docker on your computer. Your free cases, as long as you like.
            </p>
            <button type="button" className="ar-bp" data-autofocus onClick={onCli}>
              Set up the CLI
            </button>
          </div>
          <div className="ar-amber-card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <span className="ar-tag ar-t-wait" style={{ width: 'fit-content' }}>PRO · [PRICE] A MONTH</span>
            <h3 style={{ fontSize: 15, color: '#FFD4B0' }}>Keep playing in the browser</h3>
            <p className="ar-note" style={{ margin: 0, flex: 1 }}>
              Every case hosted, with [HOURS] of sandbox time a month. Nothing to install.
            </p>
            <Link href="/arena/plans?from=hosted" className="ar-bs">
              See plans
            </Link>
          </div>
        </div>
        <p className="ar-note" style={{ margin: '16px 0 0', fontSize: 11 }}>
          Hosted time only counts while a sandbox is live. An idle sandbox stops after 15 minutes.
        </p>
        <button type="button" className="ar-bs" onClick={onClose} style={{ marginTop: 14, minHeight: 34 }}>
          Close
        </button>
      </div>
    </div>
  );
}

function CopyCmd({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="ar-cmd">
      <span>
        <span className="ar-cmd-p">$ </span>
        {command}
      </span>
      <button
        type="button"
        className="ar-bs"
        style={{ minHeight: 26, padding: '0 10px', fontSize: 10.5 }}
        onClick={() => {
          void navigator.clipboard?.writeText(command).then(() => setCopied(true), () => undefined);
        }}
        aria-label={`Copy ${command}`}
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

/** The three-step local CLI connect screen. `connected` ticks the steps. */
export function CliModal({
  caseNum,
  connected,
  onBack,
  onDone,
}: {
  caseNum: string;
  connected: boolean;
  onBack: () => void;
  onDone: () => void;
}) {
  const ref = useDialog(connected ? onDone : onBack);
  const steps = [
    {
      title: 'Install the Whiparc CLI',
      body: (
        <>
          <p className="ar-note" style={{ margin: '0 0 8px' }}>
            Installers for Windows, macOS and Linux. Docker needs to be running.
          </p>
          <Link href="/arena/cli" className="ar-bs" style={{ minHeight: 32 }}>
            Download the CLI
          </Link>
        </>
      ),
    },
    { title: 'Sign in from your terminal', body: <CopyCmd command={LOCAL_PLAY.login} /> },
    { title: 'Start this case on your machine', body: <CopyCmd command={LOCAL_PLAY.command(caseNum)} /> },
  ];
  return (
    <div className="ar-ov">
      <div
        ref={ref}
        className="ar-modal ar-rise"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cli-title"
        tabIndex={-1}
        style={{ maxWidth: 600, padding: 'clamp(20px,3vw,30px)', outline: 'none' }}
      >
        <span className="ar-kick" style={{ display: 'block', marginBottom: 10 }}>
          * PLAY ON YOUR MACHINE *
        </span>
        <h2 id="cli-title" style={{ fontSize: 24, color: '#FFD4B0' }}>
          Connect the Whiparc CLI
        </h2>
        <p style={{ fontSize: 13, lineHeight: 1.6, color: '#C98A64', margin: '10px 0 18px' }}>
          Three steps, once. After that this page picks up your machine on its own.
        </p>
        <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {steps.map((step, i) => (
            <li key={step.title} className="ar-row" style={{ gap: 14, alignItems: 'flex-start' }}>
              <span
                className="ar-mono"
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: '50%',
                  flexShrink: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 12,
                  fontWeight: 700,
                  background: connected ? '#FF6A3D' : 'transparent',
                  border: '1.5px solid #FF6A3D',
                  color: connected ? '#0A0906' : '#FF6A3D',
                }}
              >
                {connected ? <CheckIcon size={13} color="#0A0906" width={3} /> : i + 1}
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 600, color: '#FFD4B0', marginBottom: 6 }}>{step.title}</div>
                {step.body}
              </div>
            </li>
          ))}
        </ol>

        {connected ? (
          <div
            role="status"
            style={{ margin: '20px 0 0', padding: '12px 14px', border: '1px solid rgba(34,197,94,.5)', background: 'rgba(34,197,94,.07)', borderRadius: 8 }}
          >
            <div className="ar-mono" style={{ fontSize: 11, fontWeight: 700, color: '#22C55E', letterSpacing: '0.08em' }}>
              CONNECTED · {LOCAL_PLAY.machine.toUpperCase()}
            </div>
            <div className="ar-note" style={{ marginTop: 3 }}>
              Runs now happen on your machine and use no hosted time.
            </div>
          </div>
        ) : (
          <div
            role="status"
            className="ar-row"
            style={{ gap: 10, margin: '20px 0 0', padding: '12px 14px', border: '1px dashed rgba(245,158,11,.5)', borderRadius: 8 }}
          >
            <span className="ar-spin" aria-hidden="true" />
            <span className="ar-mono" style={{ fontSize: 11, fontWeight: 700, color: '#F59E0B', letterSpacing: '0.08em' }}>
              WAITING FOR YOUR MACHINE
            </span>
          </div>
        )}

        <div className="ar-row" style={{ gap: 12, marginTop: 20 }}>
          {connected ? (
            <button type="button" className="ar-ba" data-autofocus onClick={onDone}>
              Back to the console
            </button>
          ) : (
            <button type="button" className="ar-bs" data-autofocus onClick={onBack}>
              Back
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** The strip under the header while playing locally: running, or gone quiet. */
export function LocalStrip({ quiet, num }: { quiet: boolean; num: string }) {
  const color = quiet ? '#F59E0B' : '#22C55E';
  return (
    <div
      role="status"
      className="ar-row"
      style={{
        gap: 12,
        flexWrap: 'wrap',
        padding: '10px clamp(20px,3vw,40px)',
        background: quiet ? 'rgba(245,158,11,.07)' : 'rgba(34,197,94,.07)',
        borderBottom: `1px solid ${quiet ? 'rgba(245,158,11,.35)' : 'rgba(34,197,94,.35)'}`,
      }}
    >
      <span className="ar-mono" style={{ fontSize: 10.5, fontWeight: 700, color, letterSpacing: '0.08em' }}>
        {quiet ? `${LOCAL_PLAY.machine.toUpperCase()} WENT QUIET` : `PLAYING LOCALLY ON ${LOCAL_PLAY.machine.toUpperCase()}`}
      </span>
      <span className="ar-note">
        {quiet ? (
          <>
            Your design is saved. Run <b className="ar-mono" style={{ color: '#FFD4B0' }}>{LOCAL_PLAY.command(num)}</b> again to reconnect.
          </>
        ) : (
          'Runs use your machine, not hosted time.'
        )}
      </span>
    </div>
  );
}
