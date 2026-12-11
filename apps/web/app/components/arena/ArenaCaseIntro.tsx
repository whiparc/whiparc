import Link from 'next/link';
import { ArenaFrame } from './ArenaFrame';
import { GuideTransmission } from './GuideTransmission';
import { CASE_INTROS, CASE_WORKSPACES, CASES, caseNumber, type ArenaCase } from './arenaData';
import { ArrowLeftIcon } from './icons';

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

function ConsoleFooter({ href }: { href?: string }) {
  const buttonStyle = { fontSize: 13, padding: '13px 30px', letterSpacing: '0.04em', boxShadow: '0 6px 18px rgba(255,106,61,.3)' };
  return (
    <div
      className="ar-row"
      style={{ justifyContent: 'center', gap: 16, padding: 'clamp(14px,1.8vw,20px) 4px 4px', flexWrap: 'wrap' }}
    >
      <div className="ar-knob" style={{ width: 13, height: 13 }} aria-hidden="true" />
      <div className="ar-knob" style={{ width: 13, height: 13 }} aria-hidden="true" />
      {href ? (
        <Link href={href} className="ar-btn" style={buttonStyle}>
          ▶ ENTER THE CONSOLE
        </Link>
      ) : (
        // Cases without a console in the sample data keep the button inert.
        <span
          className="ar-btn"
          role="button"
          aria-disabled="true"
          title="The console opens once the challenge engine is ready"
          style={buttonStyle}
        >
          ▶ ENTER THE CONSOLE
        </span>
      )}
      <div className="ar-knob" style={{ width: 13, height: 13 }} aria-hidden="true" />
      <div className="ar-row" style={{ gap: 8, marginLeft: 4 }} aria-hidden="true">
        <span style={{ fontSize: 9, color: '#6B4A38', letterSpacing: '.08em' }}>SIGNAL</span>
        <div className="ar-dial" style={{ width: 34, height: 34 }}>
          <i />
        </div>
      </div>
    </div>
  );
}

export function ArenaCaseIntro({ arenaCase }: { arenaCase: ArenaCase }) {
  const intro = CASE_INTROS[arenaCase.num];
  const num = caseNumber(arenaCase.num);

  return (
    <ArenaFrame
      unit="DISPLAY UNIT · WD-04"
      meta={`CASE ${num} OF ${CASES.length}`}
      metaColor="#F59E0B"
      monoBody
      footer={<ConsoleFooter href={CASE_WORKSPACES[arenaCase.num] ? `/arena/archive/${arenaCase.slug}/console` : undefined} />}
    >
      <div className="ar-pad" style={{ paddingTop: 'clamp(14px,1.6vw,18px)' }}>
        <Link href="/arena/archive" className="ar-row" style={{ gap: 7, fontSize: 11, color: '#A3826E', width: 'fit-content' }}>
          <ArrowLeftIcon />
          <span>RETURN TO ARCHIVE</span>
        </Link>
      </div>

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
          {intro && <Tag>{`Cycle: ${intro.cycle}`}</Tag>}
          {intro && <Tag danger>{`Status: ${intro.status}`}</Tag>}
          <Tag>{`Difficulty: ${arenaCase.difficulty}`}</Tag>
        </div>

        {intro && <GuideTransmission message={intro.transmission} variant="panel" />}

        <div style={{ borderTop: '1px dashed rgba(255,106,61,.2)', paddingTop: 16 }}>
          <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.1em', color: '#A3826E', marginBottom: 8 }}>CASE BRIEF</div>
          <p style={{ fontSize: 12, lineHeight: 1.68, color: '#C98A64', margin: 0 }}>
            {intro?.brief ?? 'The brief for this case file arrives with the challenge engine.'}
          </p>
        </div>

        <div className="ar-row" style={{ justifyContent: 'center', marginTop: 22, fontSize: 10, color: '#6B4A38' }}>
          <span>▌ AWAITING HANDLER INPUT</span>
        </div>
      </div>
    </ArenaFrame>
  );
}
