import Link from 'next/link';
import { ArenaFrame } from './ArenaFrame';
import { ArenaNav } from './ArenaNav';
import { GuideTransmission } from './GuideTransmission';
import { ProgressRing } from './ProgressRing';
import { ArchiveArcie } from './screenGuides';
import { ARCHIVE_TRANSMISSION, CASES, caseNumber, caseStatus, solvedCount, type CaseStatus } from './arenaData';
import { CheckIcon, LockIcon } from './icons';

const STATUS_STYLE: Record<
  CaseStatus,
  { rowBg: string; rowBorder: string; nodeBg: string; nodeBorder: string; label: string; title: string }
> = {
  solved: {
    rowBg: 'rgba(255,106,61,.05)',
    rowBorder: 'rgba(255,106,61,.25)',
    nodeBg: '#FF6A3D',
    nodeBorder: '#FF6A3D',
    label: '#FF6A3D',
    title: '#FFD4B0',
  },
  current: {
    rowBg: 'rgba(245,158,11,0.1)',
    rowBorder: 'rgba(245,158,11,0.45)',
    nodeBg: '#F59E0B',
    nodeBorder: '#F59E0B',
    label: '#F59E0B',
    title: '#FFD4B0',
  },
  locked: {
    rowBg: 'rgba(255,106,61,.03)',
    rowBorder: 'rgba(255,106,61,.12)',
    nodeBg: '#17100A',
    nodeBorder: 'rgba(255,106,61,.15)',
    label: '#6B4A38',
    title: '#6B4A38',
  },
};

export function ArenaArchive() {
  const solved = solvedCount();
  const percent = Math.round((solved / CASES.length) * 100);

  return (
    <ArenaFrame unit="DISPLAY UNIT · WD-02" guide={<ArchiveArcie />}>
      <ArenaNav active="archive" variant="compact" />

      <section className="ar-pad" style={{ paddingTop: 'clamp(28px,3.5vw,44px)', maxWidth: 680 }}>
        <div className="ar-row" style={{ gap: 8, fontSize: 10.5, fontWeight: 700, color: '#F59E0B', marginBottom: 10 }}>
          <span style={{ width: 7, height: 7, background: '#F59E0B', display: 'inline-block' }} />
          <span className="ar-mono" style={{ letterSpacing: '0.1em' }}>
            * CASE ARCHIVE · RESTRICTED ACCESS *
          </span>
        </div>
        <h1 style={{ fontSize: 'clamp(24px,3vw,30px)', color: '#FFD4B0', textShadow: '0 0 10px rgba(255,106,61,.3)' }}>
          The Archive
        </h1>
        <p style={{ fontSize: 13.5, lineHeight: 1.65, color: '#A3826E', margin: '12px 0 0' }}>
          Somewhere outside ordinary time, a branch of the system has drifted from how it was meant to run. Every drifted
          branch becomes a case file. Every case file needs a handler. You&apos;re the handler. Close fifteen cases, hold
          the timeline together.
        </p>
      </section>

      <div style={{ margin: '24px clamp(20px,3vw,40px) 0' }}>
        <GuideTransmission message={ARCHIVE_TRANSMISSION} withSlot />
      </div>

      <div
        className="ar-row ar-pad"
        data-arcie-say="progress"
        style={{ justifyContent: 'space-between', paddingTop: 28, paddingBottom: 4 }}
      >
        <span style={{ fontSize: 13, fontWeight: 700, color: '#FFD4B0' }}>
          {solved} of {CASES.length} cases closed
        </span>
        <ProgressRing done={solved} total={CASES.length} size={46} label={`${percent}%`} />
      </div>

      <ol
        className="ar-pad"
        style={{
          listStyle: 'none',
          margin: 0,
          paddingTop: 20,
          paddingBottom: 'clamp(32px,4vw,48px)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
        }}
      >
        {CASES.map((c, i) => {
          const status = caseStatus(c);
          const s = STATUS_STYLE[status];
          return (
            <li key={c.slug} style={{ width: '100%', maxWidth: 680, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              {i > 0 && <div aria-hidden="true" style={{ width: 2, height: 24, background: 'rgba(255,106,61,.2)' }} />}
              <div
                className="ar-row ar-case-row"
                data-arcie-say={status === 'current' ? 'next' : 'hover'}
                style={{
                  width: '100%',
                  maxWidth: 680,
                  background: s.rowBg,
                  border: `1px solid ${s.rowBorder}`,
                  borderRadius: 10,
                  padding: '14px 20px',
                }}
              >
                <div
                  style={{
                    width: 46,
                    height: 46,
                    borderRadius: 9,
                    background: s.nodeBg,
                    border: `2px solid ${s.nodeBorder}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                    marginRight: 16,
                  }}
                >
                  {status === 'solved' && <CheckIcon size={19} color="#0A0906" width={3} />}
                  {status === 'locked' && <LockIcon />}
                  {status === 'current' && (
                    <span className="ar-mono" style={{ fontSize: 16, fontWeight: 700, color: '#0A0906' }}>
                      {c.num}
                    </span>
                  )}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <span className="ar-mono" style={{ fontSize: 10, fontWeight: 700, color: s.label, letterSpacing: '0.08em' }}>
                    CASE FILE NO. {caseNumber(c.num)}
                  </span>
                  <div style={{ fontSize: 13.5, fontWeight: 600, color: s.title, marginTop: 2 }}>{c.title}</div>
                </div>
                {status === 'current' && (
                  <Link
                    href={`/arena/archive/${c.slug}`}
                    className="ar-btn ar-btn-amber"
                    style={{ fontSize: 12, padding: '9px 16px', borderRadius: 7, flexShrink: 0 }}
                  >
                    OPEN CASE →
                  </Link>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </ArenaFrame>
  );
}
