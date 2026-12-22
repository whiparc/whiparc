'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAuthStore } from '../../store/useAuthStore';
import { ArenaFrame } from './ArenaFrame';
import { ArenaNav } from './ArenaNav';
import { HandleForm, type HandleMoment } from './HandleForm';
import { BonusToast, DailyCaseCard, PointsLog, StreakCard } from './ProfileBonuses';
import { ProgressRing } from './ProgressRing';
import { useArenaMe } from './arenaApi';
import {
  ACTIVITY_COLORS,
  ACTIVITY_LEVELS,
  BADGES,
  CASES,
  PLAYER,
  PLAYER_STATS,
} from './arenaData';
import {
  BONUS_LEADERS,
  DAILY_CASE,
  DAILY_DONE_STREAK,
  DAILY_TODAY_ENTRIES,
  POINTS_LOG,
  STREAK,
  TODAY_GAIN,
  type BonusLeader,
  CLI_BOARD_A,
  CLI_BOARD_B,
} from './arenaSample';
import { useCliOption } from './CliMark';
import { formatPoints } from './bonusLogic';
import { FlameIcon } from './icons';
import { ProfileArcie } from './screenGuides';
import './arenaScreens.css';

function initialsOf(name: string | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return PLAYER.initials;
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

function Flame({ alive }: { alive: boolean }) {
  return <FlameIcon size={12} color={alive ? '#F59E0B' : '#6B4A38'} />;
}

function LeaderLine({ row, name, gain }: { row: BonusLeader; name: string; gain?: number }) {
  const you = gain !== undefined;
  return (
    <div className="ar-row ar-table-row" style={{ padding: '11px 18px', background: you ? 'rgba(255,106,61,0.08)' : undefined }}>
      <span className="ar-mono" style={{ width: 50, fontSize: 11.5, color: '#A3826E' }}>
        {row.rank}
      </span>
      <span style={{ flex: 1, minWidth: 0, fontSize: 12.5, fontWeight: 600, color: '#FFD4B0', overflowWrap: 'anywhere' }}>{name}</span>
      <span className="ar-mono ar-row" style={{ width: 90, gap: 5, fontSize: 11.5, color: '#C98A64' }}>
        <Flame alive={row.alive} />
        {row.streak}
      </span>
      <span className="ar-mono ar-hide-narrow" style={{ width: 70, fontSize: 11.5, color: '#C98A64' }}>
        {row.solved}
      </span>
      <span
        className="ar-mono ar-row"
        style={{ width: 170, justifyContent: 'flex-end', fontSize: 11.5, fontWeight: 700, color: '#F59E0B' }}
      >
        {formatPoints(row.points)}
        {gain ? (
          <span className="ar-tag ar-t-wait" style={{ marginLeft: 8 }}>
            +{gain} TODAY
          </span>
        ) : null}
      </span>
    </div>
  );
}

/** ?daily=done on the URL shows the daily bonus earned state (sample, see arenaSample.ts). */
function readDailyDone(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('daily') === 'done';
}

export function ArenaProfile() {
  const cli = useCliOption();
  const token = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);
  const { me, loaded, load } = useArenaMe();
  const [editing, setEditing] = useState(false);
  const [handleMoment, setHandleMoment] = useState<HandleMoment | undefined>(undefined);
  const [dailyDone] = useState(readDailyDone);
  const [toast, setToast] = useState(dailyDone);
  const [scope, setScope] = useState<'season' | 'all'>('season');

  useEffect(() => {
    if (token && !loaded) void load(token);
  }, [token, loaded, load]);

  const daily = CASES[DAILY_CASE.caseNum - 1];
  const handle = me?.handle ?? null;
  const streakDays = dailyDone ? DAILY_DONE_STREAK : STREAK.current;
  const entries = [
    ...(dailyDone ? [...DAILY_TODAY_ENTRIES].reverse() : []),
    ...[...POINTS_LOG].reverse(),
  ];

  return (
    <ArenaFrame
      unit="HANDLER UNIT · WD-06"
      guide={<ProfileArcie handle={editing ? handleMoment : undefined} dailyDone={dailyDone} />}
    >
      <ArenaNav active="leaderboard" variant="compact" />

      <div className="ar-row ar-pad" style={{ paddingTop: 'clamp(24px,3vw,36px)', paddingBottom: 20 }}>
        <div
          className="ar-mono"
          style={{
            width: 64,
            height: 64,
            borderRadius: 12,
            background: '#FF6A3D',
            color: '#0A0906',
            fontSize: 22,
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginRight: 18,
            flexShrink: 0,
          }}
        >
          {initialsOf(user?.name)}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="ar-row" style={{ gap: 10, marginBottom: 4, flexWrap: 'wrap' }}>
            {/* The public handle, never the account name. */}
            <h1 style={{ fontSize: 19, color: handle ? '#FFD4B0' : '#A3826E', overflowWrap: 'anywhere' }}>
              {handle ?? (loaded ? 'No handle yet' : '…')}
            </h1>
            <span
              className="ar-mono"
              style={{
                fontSize: 9,
                fontWeight: 700,
                color: '#F59E0B',
                background: 'rgba(245,158,11,0.12)',
                padding: '3px 9px',
                borderRadius: 4,
                textTransform: 'uppercase',
              }}
            >
              {PLAYER.title}
            </span>
            {loaded && me && !editing && (
              <button
                type="button"
                className="ar-bs"
                style={{ minHeight: 26, padding: '0 10px', fontSize: 10.5 }}
                onClick={() => setEditing(true)}
                disabled={handle === null}
                aria-disabled={handle === null}
                title={handle === null ? 'Pick a handle first' : undefined}
              >
                Change handle
              </button>
            )}
            {loaded && me && handle === null && (
              <Link href="/arena/handle" className="ar-ba" style={{ minHeight: 26, padding: '0 10px', fontSize: 10.5 }}>
                Pick a handle
              </Link>
            )}
          </div>
          {/* How CLI solves count is not decided: ?cli=a (default) or ?cli=b. */}
          <span className="ar-mono" style={{ fontSize: 10.5, color: '#A3826E' }}>
            {cli === 'b' ? CLI_BOARD_B.profileLines.join('  |  ') : CLI_BOARD_A.profileLine}
          </span>
        </div>
        <div data-arcie-say="streak">
          <ProgressRing done={streakDays} total={30} size={60} stroke={8} fontSize={11} label={`${streakDays}d`} />
        </div>
      </div>

      {editing && me && (
        <section className="ar-pad" style={{ paddingBottom: 28 }} aria-label="Player settings">
          <h2 className="ar-section-title">* PLAYER SETTINGS *</h2>
          <HandleForm
            mode="change"
            me={me}
            rankLabel={`#${PLAYER.rank}`}
            pointsLabel={`${formatPoints(PLAYER.totalPoints)} PTS`}
            onMoment={setHandleMoment}
            onCancel={() => setEditing(false)}
          />
        </section>
      )}

      <div className="ar-pad ar-row" style={{ gap: 16, alignItems: 'stretch', flexWrap: 'wrap', paddingBottom: 24 }}>
        <DailyCaseCard daily={daily} done={dailyDone} />
        <StreakCard days={streakDays} />
      </div>

      <section className="ar-pad" style={{ paddingBottom: 28 }}>
        <h2 className="ar-section-title">* RECENT POINTS *</h2>
        <PointsLog entries={entries} />
      </section>

      <div className="ar-pad ar-stat-grid" style={{ paddingBottom: 28 }}>
        {PLAYER_STATS.map((s) => (
          <div
            key={s.label}
            className="ar-card"
            data-arcie-say={s.label === 'Current streak' ? 'streak' : undefined}
            style={{ padding: '14px 16px' }}
          >
            <span className="ar-mono" style={{ fontSize: 19, fontWeight: 700, color: '#FFD4B0' }}>
              {s.label === 'Current streak' ? streakDays : s.value}
            </span>
            <div className="ar-mono" style={{ fontSize: 9, color: '#A3826E', marginTop: 5, textTransform: 'uppercase' }}>
              {s.label}
            </div>
          </div>
        ))}
      </div>

      <section className="ar-pad" style={{ paddingBottom: 28 }}>
        <h2 className="ar-section-title">* ACTIVITY — LAST 12 WEEKS *</h2>
        <div
          style={{ display: 'grid', gridTemplateColumns: 'repeat(12,1fr)', gap: 4, maxWidth: 380 }}
          role="img"
          aria-label="Activity over the last 12 weeks"
        >
          {ACTIVITY_LEVELS.map((level, i) => (
            <div key={i} style={{ width: '100%', aspectRatio: '1', borderRadius: 2, background: ACTIVITY_COLORS[level] }} />
          ))}
        </div>
      </section>

      <section className="ar-pad" style={{ paddingBottom: 28 }}>
        <h2 className="ar-section-title">* BADGES *</h2>
        <div className="ar-row" style={{ gap: 12, flexWrap: 'wrap' }}>
          {BADGES.map((b) => (
            <div key={b.label} className="ar-row ar-card" style={{ gap: 8, padding: '9px 14px' }}>
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke={b.color}
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d={b.icon} />
              </svg>
              <span style={{ fontSize: 11, fontWeight: 600, color: '#FFD4B0' }}>{b.label}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="ar-pad" data-arcie-say="leaderboard" style={{ paddingBottom: 'clamp(28px,3.5vw,40px)' }}>
        <div className="ar-row" style={{ justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
          <h2 className="ar-section-title" style={{ marginBottom: 0 }}>
            * GLOBAL LEADERBOARD *
          </h2>
          <div className="ar-seg" role="group" aria-label="Leaderboard scope">
            <button type="button" className={scope === 'season' ? 'ar-on' : ''} aria-pressed={scope === 'season'} onClick={() => setScope('season')}>
              SEASON
            </button>
            <button type="button" className={scope === 'all' ? 'ar-on' : ''} aria-pressed={scope === 'all'} onClick={() => setScope('all')}>
              ALL TIME
            </button>
          </div>
        </div>
        <div className="ar-card" style={{ overflowX: 'auto' }}>
          <div style={{ minWidth: 560 }}>
            <div className="ar-row ar-mono ar-table-head">
              <span style={{ width: 50 }}>RANK</span>
              <span style={{ flex: 1 }}>PLAYER</span>
              <span style={{ width: 90 }}>STREAK</span>
              <span className="ar-hide-narrow" style={{ width: 70 }}>
                SOLVED
              </span>
              <span style={{ width: 170, textAlign: 'right' }}>POINTS</span>
            </div>
            {BONUS_LEADERS.map((row) => (
              <LeaderLine key={row.rank} row={row} name={row.name} />
            ))}
            <div className="ar-table-row ar-mono" style={{ padding: '11px 18px', fontSize: 11.5, color: '#A3826E' }} aria-hidden="true">
              ···
            </div>
            <LeaderLine
              row={{ rank: PLAYER.rank, name: '', streak: streakDays, solved: PLAYER.solved, points: PLAYER.totalPoints, alive: true }}
              name={`${handle ?? 'No handle yet'} (you)`}
              gain={TODAY_GAIN}
            />
          </div>
        </div>
      </section>

      {toast && <BonusToast title={daily.title} onClose={() => setToast(false)} />}
    </ArenaFrame>
  );
}
