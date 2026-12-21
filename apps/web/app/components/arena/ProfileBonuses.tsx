'use client';

import Link from 'next/link';
import { BONUS, DAILY_CASE, STREAK, type PointsEntry, type PointsKind } from './arenaSample';
import { daysToGo, signed, streakLine } from './bonusLogic';
import { caseNumber, type ArenaCase } from './arenaData';
import { FlameIcon, Line } from './icons';
import './arenaScreens.css';

const GIFT = 'M3 8h18v4H3zM5 12v9h14v-9M12 8v13M12 8c-2-4-6-4-6-1s6 1 6 1zm0 0c2-4 6-4 6-1s-6 1-6 1z';

/** Shown when a passing Run on the daily case pays the bonus. */
export function BonusToast({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="ar-toast-layer" role="status">
      <div className="ar-toast ar-rise">
        <Line d={GIFT} size={18} color="#F59E0B" />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="ar-kick" style={{ marginBottom: 3 }}>
            +{BONUS.daily} DAILY CASE BONUS
          </div>
          <div style={{ fontSize: 12, lineHeight: 1.5, color: '#C98A64' }}>You closed today&apos;s daily case, {title}.</div>
        </div>
        <button type="button" onClick={onClose} aria-label="Dismiss" style={{ background: 'none', border: 0, cursor: 'pointer', padding: 4 }}>
          <Line d="M18 6L6 18M6 6l12 12" size={14} color="#A3826E" />
        </button>
      </div>
    </div>
  );
}

export function DailyCaseCard({ daily, done }: { daily: ArenaCase; done: boolean }) {
  return (
    <section
      className="ar-amber-card"
      aria-label="Daily case"
      data-arcie-say="daily"
      style={{ flex: '1 1 300px', minWidth: 0, padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: 10 }}
    >
      <div className="ar-row" style={{ justifyContent: 'space-between', gap: 8 }}>
        <span className="ar-kick">DAILY CASE</span>
        <span className={`ar-tag ${done ? 'ar-t-pass' : 'ar-t-wait'}`}>{done ? `DONE TODAY · +${BONUS.daily} BONUS` : 'OPEN TODAY'}</span>
      </div>
      <span className="ar-mono" style={{ fontSize: 10.5, color: '#A3826E' }}>
        CASE FILE NO. {caseNumber(daily.num)} · {DAILY_CASE.category} · {DAILY_CASE.difficulty}
      </span>
      <h3 style={{ fontSize: 17, color: '#FFD4B0' }}>{daily.title}</h3>
      <div className="ar-row" style={{ gap: 14, flexWrap: 'wrap' }}>
        <span className="ar-mono" style={{ fontSize: 11, color: '#FFD4B0' }}>
          {DAILY_CASE.casePoints} PTS FOR THE CASE
        </span>
        <span className="ar-mono" style={{ fontSize: 11, fontWeight: 700, color: '#F59E0B' }}>
          +{BONUS.daily} DAILY BONUS
        </span>
      </div>
      <p className="ar-note" style={{ margin: 0 }}>
        Already closed it? A passing Run on the daily case still earns the daily bonus, once a day.
      </p>
      <div className="ar-row" style={{ justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginTop: 'auto' }}>
        <Link href={`/arena/archive/${daily.slug}`} className={done ? 'ar-bs' : 'ar-ba'}>
          {done ? 'Replay the case' : 'Open the daily case'}
        </Link>
        <span className="ar-mono" style={{ fontSize: 10.5, color: '#A3826E' }}>
          NEW CASE IN {DAILY_CASE.resetsIn}
        </span>
      </div>
    </section>
  );
}

export function StreakCard({ days }: { days: number }) {
  const line = streakLine(days);
  return (
    <section
      className="ar-amber-card"
      aria-label="Streak"
      data-arcie-say="streak"
      style={{ flex: '1 1 300px', minWidth: 0, padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: 10 }}
    >
      <div className="ar-row" style={{ justifyContent: 'space-between', gap: 8 }}>
        <span className="ar-kick">STREAK</span>
        <span className="ar-mono" style={{ fontSize: 10.5, color: '#A3826E' }}>
          BEST {STREAK.best} DAYS
        </span>
      </div>
      <div className="ar-row" style={{ gap: 12, alignItems: 'baseline' }}>
        <FlameIcon size={26} />
        <span className="ar-mono" style={{ fontSize: 38, fontWeight: 700, color: '#FFD4B0', lineHeight: 1 }}>
          {days}
        </span>
        <span className="ar-mono" style={{ fontSize: 12, color: '#A3826E' }}>
          DAYS
        </span>
      </div>
      <ol className="ar-row" style={{ gap: 8, listStyle: 'none', margin: 0, padding: 0 }} aria-label="This week">
        {STREAK.week.map((counted, i) => {
          const today = i === STREAK.week.length - 1;
          return (
            <li key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5 }}>
              <span
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 7,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: today ? '#F59E0B' : counted ? '#FF6A3D' : '#1E1F24',
                  boxShadow: today && counted ? '0 0 12px rgba(245,158,11,.5)' : undefined,
                }}
              >
                {counted && <FlameIcon size={14} color="#0A0906" />}
              </span>
              <span className="ar-mono" style={{ fontSize: 9, color: '#A3826E' }}>
                {STREAK.weekLabels[i]}
                <span className="ar-sr-only">{today ? ' (today)' : ''}</span>
              </span>
            </li>
          );
        })}
      </ol>
      {line && (
        <div className="ar-row" style={{ gap: 10, padding: '9px 12px', border: '1px dashed rgba(245,158,11,.45)', borderRadius: 8 }}>
          <Line d={GIFT} size={16} color="#F59E0B" />
          <span style={{ fontSize: 12, color: '#FFD4B0' }}>
            {line.milestone} days: <b className="ar-mono" style={{ color: '#F59E0B' }}>+{line.bonus}</b> streak bonus · {daysToGo(line.toGo)}
          </span>
        </div>
      )}
      <p className="ar-note" style={{ margin: 0 }}>
        Any passing Run keeps the streak. Today ends at {STREAK.endsAt} your time (midnight UTC).
      </p>
    </section>
  );
}

const KIND_TAG: Record<PointsKind, { className: string; text: string }> = {
  daily: { className: 'ar-t-wait', text: 'DAILY' },
  solve: { className: 'ar-t-kind', text: 'SOLVE' },
  streak: { className: 'ar-t-pass', text: 'STREAK' },
};

export function PointsLog({ entries }: { entries: PointsEntry[] }) {
  return (
    <div className="ar-amber-card" style={{ overflow: 'hidden' }}>
      <div className="ar-row" style={{ justifyContent: 'space-between', padding: '10px 16px', background: 'rgba(255,106,61,.08)' }}>
        <span className="ar-lab">POINTS LOG</span>
        <span className="ar-lab">SEASON S1</span>
      </div>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {entries.map((e) => (
          <li key={`${e.when}-${e.text}`} className="ar-row" style={{ gap: 12, padding: '10px 16px', borderTop: '1px dashed rgba(255,106,61,.15)' }}>
            <span className="ar-mono" style={{ width: 60, fontSize: 11, color: '#A3826E' }}>
              {e.when}
            </span>
            <span style={{ flex: 1, minWidth: 0, fontSize: 12.5, color: '#FFD4B0' }}>{e.text}</span>
            <span className={`ar-tag ${KIND_TAG[e.kind].className}`} style={{ width: 62, textAlign: 'center' }}>
              {KIND_TAG[e.kind].text}
            </span>
            <span className="ar-mono" style={{ width: 52, textAlign: 'right', fontSize: 12, fontWeight: 700, color: '#F59E0B' }}>
              {signed(e.points)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
