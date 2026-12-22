'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAuthStore } from '../../store/useAuthStore';
import { arena } from './arenaClient';
import EmailVerificationBanner from '../EmailVerificationBanner';
import { signInHref } from '../error/errorStates';
import { ArenaFrame, SignalDial } from './ArenaFrame';
import { GuideTransmission } from './GuideTransmission';
import { CASES, caseNumber, type ArenaCase, type CaseIntro } from './arenaData';
import { ArrowLeftIcon } from './icons';
import { CaseArcie } from './screenGuides';
import './casePreview.css';

function Tag({ children, danger = false }: { children: string; danger?: boolean }) {
  return (
    <span
      style={{
        fontSize: 9.5,
        fontWeight: 700,
        color: danger ? '#EF4444' : '#F59E0B',
        border: `1px solid ${danger ? 'rgba(239,68,68,.4)' : 'rgba(245,158,11,.4)'}`,
        padding: '4px 9px',
        borderRadius: 3,
        letterSpacing: '0.06em',
        textTransform: 'uppercase',
      }}
    >
      {children}
    </span>
  );
}

function ConsoleFooter({ href, label = 'ENTER THE CONSOLE' }: { href: string; label?: string }) {
  return (
    <div className="ar-row ar-bezel-bottom ar-console-footer">
      <div className="ar-knob" style={{ width: 13, height: 13 }} aria-hidden="true" />
      <div className="ar-knob" style={{ width: 13, height: 13 }} aria-hidden="true" />
      <Link href={href} className="ar-btn ar-console-btn" data-arcie-say="enter">
        ▶ {label}
      </Link>
      <div className="ar-knob" style={{ width: 13, height: 13 }} aria-hidden="true" />
      <div className="ar-row" style={{ gap: 10, marginLeft: 4 }} aria-hidden="true">
        <span className="ar-signal">SIGNAL</span>
        <SignalDial />
      </div>
    </div>
  );
}

// What sits under the blur in the preview. It is filler on purpose: the real
// brief is for signed-in players, and a blur would not hide it.
const REDACTED = [
  'This part of the case file is redacted. It says what broke overnight, which job is waiting on it and what the sandbox holds. Sign in to read it and to see what a green run looks like.',
  'The rest of the file is redacted too: the symptoms, the logs that stop at the same line and the people who have already blamed each other.',
];

function PreviewGate({ here }: { here: string }) {
  return (
    <div className="pv-lock">
      <div className="pv-blur" aria-hidden="true">
        <div className="pv-label">CASE BRIEF</div>
        {REDACTED.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
      <div className="pv-gate" role="region" aria-label="Sign in to read the full case file">
        <span className="pv-k">{'PREVIEW // FILE PARTLY REDACTED'}</span>
        <h2 className="pv-t">SIGN IN TO READ THE FULL CASE FILE</h2>
        <p className="pv-p">
          The brief, the console and your score are for signed-in players. It&rsquo;s free, and we&rsquo;ll bring you
          straight back to this case.
        </p>
        <div className="pv-row">
          <Link className="pv-go" href={signInHref(here)}>
            ▶ SIGN IN
          </Link>
          <Link className="pv-alt" href={signInHref(here, true)}>
            CREATE ACCOUNT
          </Link>
        </div>
      </div>
    </div>
  );
}

export function ArenaCaseIntro({ arenaCase, preview = false }: { arenaCase: ArenaCase; preview?: boolean }) {
  const here = `/arena/archive/${arenaCase.slug}`;
  const token = useAuthStore((s) => s.token);
  // The server sends a signed-out visitor the transmission only, never the brief.
  const [intro, setIntro] = useState<Partial<CaseIntro> | null>(null);
  useEffect(() => {
    void arena<{ intro?: Partial<CaseIntro> }>(`/api/arena/cases/${encodeURIComponent(arenaCase.slug)}`, { token: preview ? null : token }).then(
      (res) => setIntro(res.ok ? (res.data?.intro ?? null) : null),
    );
  }, [arenaCase.slug, token, preview]);
  const num = caseNumber(arenaCase.num);

  return (
    <ArenaFrame
      unit="DISPLAY UNIT · WD-04"
      meta={`CASE ${num} OF ${CASES.length}`}
      metaColor="#F59E0B"
      monoBody
      guide={<CaseArcie arenaCase={arenaCase} preview={preview} />}
      footer={
        preview ? (
          <ConsoleFooter href={signInHref(here)} label="SIGN IN TO ENTER THE CONSOLE" />
        ) : (
          <ConsoleFooter href={`${here}/console`} />
        )
      }
    >
      <div className="ar-pad" data-vb-gap style={{ paddingTop: 'clamp(14px,1.6vw,18px)' }}>
        <Link href="/arena/archive" className="ar-row" data-arcie-say="return" style={{ gap: 7, fontSize: 11, color: '#A3826E', width: 'fit-content' }}>
          <ArrowLeftIcon />
          <span>RETURN TO ARCHIVE</span>
        </Link>
      </div>
      <EmailVerificationBanner arena />

      <div
        style={{
          maxWidth: 680,
          margin: '0 auto',
          padding: 'clamp(24px,3vw,32px) clamp(20px,3vw,40px) clamp(28px,3.5vw,40px)',
        }}
      >
        <div
          className="ar-row ar-glow"
          style={{ justifyContent: 'center', gap: 10, fontSize: 11, fontWeight: 700, letterSpacing: '0.25em', marginBottom: 16, color: '#FF6A3D' }}
        >
          <span>*</span>
          <span>CASE FILE ARCHIVE</span>
          <span>*</span>
        </div>
        <div style={{ borderTop: '1px dashed rgba(255,106,61,.3)', marginBottom: 22 }} />

        <div style={{ textAlign: 'center', marginBottom: 24 }}>
          <div
            style={{
              fontSize: 11,
              fontWeight: 700,
              color: '#F59E0B',
              letterSpacing: '0.15em',
              marginBottom: 10,
              textShadow: '0 0 8px rgba(245,158,11,.4)',
            }}
          >
            CASE FILE NO. {num}
          </div>
          <h1
            className="ar-glow"
            style={{ fontWeight: 700, fontSize: 'clamp(22px,3vw,28px)', letterSpacing: '0.01em', color: '#FF6A3D', textTransform: 'uppercase' }}
          >
            {arenaCase.title}
          </h1>
        </div>

        <div className="ar-row" style={{ justifyContent: 'center', gap: 9, marginBottom: 24, flexWrap: 'wrap' }}>
          <Tag>{`Branch: ${intro?.branch ?? num}`}</Tag>
          {intro?.cycle && <Tag>{`Cycle: ${intro.cycle}`}</Tag>}
          {intro?.status && <Tag danger>{`Status: ${intro.status}`}</Tag>}
          <Tag>{`Difficulty: ${arenaCase.difficulty}`}</Tag>
        </div>

        {intro?.transmission && <GuideTransmission message={intro.transmission} variant="panel" />}

        {preview ? (
          <PreviewGate here={here} />
        ) : (
          <div data-arcie-say="reading" style={{ borderTop: '1px dashed rgba(255,106,61,.2)', paddingTop: 16 }}>
            <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.1em', color: '#A3826E', marginBottom: 8 }}>CASE BRIEF</div>
            <p style={{ fontSize: 12, lineHeight: 1.68, color: '#C98A64', margin: 0 }}>
              {intro?.brief ?? 'The brief for this case file arrives with the challenge engine.'}
            </p>
          </div>
        )}

        <div className="ar-row" style={{ justifyContent: 'center', marginTop: 22, fontSize: 10, color: '#6B4A38' }}>
          <span>{preview ? '▌ PREVIEW · SIGN IN FOR THE FULL FILE' : '▌ AWAITING HANDLER INPUT'}</span>
        </div>
      </div>
    </ArenaFrame>
  );
}
