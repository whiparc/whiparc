'use client';

import Link from 'next/link';
import { useState } from 'react';
import { daysToGo, signed } from './bonusLogic';
import { caseNumber } from './arenaData';
import type { ArenaMe } from './arenaApi';
import { FlameIcon, Line } from './icons';
import './arenaScreens.css';

const GIFT = 'M3 8h18v4H3zM5 12v9h14v-9M12 8v13M12 8c-2-4-6-4-6-1s6 1 6 1zm0 0c2-4 6-4 6-1s-6 1-6 1z';

export function DailyCaseCard({ daily }: { daily: NonNullable<ArenaMe['daily']> }) {
  const { done, bonus } = daily;
  const [now] = useState(() => Date.now());
  const hours = Math.max(1, Math.ceil((Date.parse(daily.resets_at) - now) / 3_600_000));
  return (
    <section
      className="ar-amber-card"
      aria-label="Daily case"
      data-arcie-say="daily"
      style={{ flex: '1 1 300px', minWidth: 0, padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: 10 }}
    >
      <div className="ar-row" style={{ justifyContent: 'space-between', gap: 8 }}>
        <span className="ar-kick">DAILY CASE</span>
        <span className={`ar-tag ${done ? 'ar-t-pass' : 'ar-t-wait'}`}>{done ? `DONE TODAY · +${bonus} BONUS` : 'OPEN TODAY'}</span>
      </div>
      <span className="ar-mono" style={{ fontSize: 10.5, color: '#A3826E' }}>
        CASE FILE NO. {caseNumber(daily.num)} · {daily.category} · {daily.difficulty}
      </span>
      <h3 style={{ fontSize: 17, color: '#FFD4B0' }}>{daily.title}</h3>
      <div className="ar-row" style={{ gap: 14, flexWrap: 'wrap' }}>
        <span className="ar-mono" style={{ fontSize: 11, color: '#FFD4B0' }}>
          {daily.points} PTS FOR THE CASE
        </span>
        <span className="ar-mono" style={{ fontSize: 11, fontWeight: 700, color: '#F59E0B' }}>
          +{bonus} DAILY BONUS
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
          NEW CASE IN UNDER {hours} H
        </span>
      </div>
    </section>
  );
}

export function StreakCard({ streak }: { streak: ArenaMe['streak'] }) {
  const days = streak.current;
  const todayIndex = (new Date().getUTCDay() + 6) % 7;
  const line = streak.next_milestone ? { milestone: streak.next_milestone, bonus: streak.bonus, toGo: streak.next_milestone - days } : null;
  const ends = new Date(streak.ends_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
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
          BEST {streak.best} DAYS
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
        {streak.week.map((counted, i) => {
          const today = i === todayIndex;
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
                {'MTWTFSS'[i]}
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
        Any passing Run keeps the streak. Today ends at {ends} your time (midnight UTC).
      </p>
    </section>
  );
}

export interface PointsEntry {
  at: string;
  kind: 'solve' | 'daily' | 'streak';
  points: number;
  case?: { slug: string; num: number; title: string };
}

const KIND_TAG: Record<PointsEntry['kind'], { className: string; text: string }> = {
  daily: { className: 'ar-t-wait', text: 'DAILY' },
  solve: { className: 'ar-t-kind', text: 'SOLVE' },
  streak: { className: 'ar-t-pass', text: 'STREAK' },
};

const WHAT = { daily: 'Daily case bonus', solve: 'Case closed', streak: 'Streak bonus' };

export function PointsLog({ entries, season }: { entries: PointsEntry[]; season: string }) {
  return (
    <div className="ar-amber-card" style={{ overflow: 'hidden' }}>
      <div className="ar-row" style={{ justifyContent: 'space-between', padding: '10px 16px', background: 'rgba(255,106,61,.08)' }}>
        <span className="ar-lab">POINTS LOG</span>
        <span className="ar-lab">SEASON {season.toUpperCase()}</span>
      </div>
      {entries.length === 0 && (
        <p className="ar-note" style={{ padding: '0 16px' }}>
          No points yet. Close a case and it shows here.
        </p>
      )}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {entries.map((e) => (
          <li key={`${e.at}-${e.kind}`} className="ar-row" style={{ gap: 12, padding: '10px 16px', borderTop: '1px dashed rgba(255,106,61,.15)' }}>
            <span className="ar-mono" style={{ width: 60, fontSize: 11, color: '#A3826E' }}>
              {new Date(e.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}
            </span>
            <span style={{ flex: 1, minWidth: 0, fontSize: 12.5, color: '#FFD4B0' }}>
              {e.case ? `${WHAT[e.kind]}: ${e.case.title}` : WHAT[e.kind]}
            </span>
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
