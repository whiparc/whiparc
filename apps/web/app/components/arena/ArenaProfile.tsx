'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAuthStore } from '../../store/useAuthStore';
import { ArenaFrame } from './ArenaFrame';
import { ArenaNav } from './ArenaNav';
import { HandleForm, type HandleMoment } from './HandleForm';
import { DailyCaseCard, PointsLog, StreakCard, type PointsEntry } from './ProfileBonuses';
import { ProgressRing } from './ProgressRing';
import { Leaderboard } from './ArenaBoard';
import { useArenaMe } from './arenaApi';
import { arena } from './arenaClient';
import { ACTIVITY_COLORS, BADGES } from './arenaData';
import { ProfileArcie } from './screenGuides';
import './arenaScreens.css';

/** The API's badge ids, in the order BADGES draws them. */
const BADGE_IDS = ['first_blood', 'terraform_novice', 'streak_7', 'top_10_week'];

function initialsOf(name: string | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export function ArenaProfile() {
  const token = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);
  const { me, loaded, load } = useArenaMe();
  const [editing, setEditing] = useState(false);
  const [handleMoment, setHandleMoment] = useState<HandleMoment | undefined>(undefined);
  const [scope, setScope] = useState<'season' | 'all'>('season');
  const [entries, setEntries] = useState<PointsEntry[]>([]);

  useEffect(() => {
    if (!token) return;
    void load(token);
    void arena<{ entries: PointsEntry[] }>('/api/arena/me/points', { token }).then((res) => {
      if (res.ok) setEntries(res.data.entries);
    });
  }, [token, load]);

  const handle = me?.handle ?? null;
  const streakDays = me?.streak.current ?? 0;
  const badges = BADGES.filter((_, i) => me?.badges.includes(BADGE_IDS[i]));
  const stats = [
    { value: String(me?.solved ?? 0), label: 'Challenges solved' },
    { value: String(streakDays), label: 'Current streak' },
    { value: (me?.points.total ?? 0).toLocaleString('en-US'), label: 'Total points' },
    { value: me?.percentile != null ? `Top ${Math.max(1, 100 - me.percentile)}%` : '—', label: 'Global percentile' },
  ];
  const busiest = Math.max(1, ...(me?.activity ?? []));

  return (
    <ArenaFrame
      unit="HANDLER UNIT · WD-06"
      guide={
        <ProfileArcie
          handle={editing ? handleMoment : undefined}
          rank={me?.rank ?? 0}
          percentile={stats[3].value}
          streakDays={streakDays}
          badges={badges.length}
          dailyBonus={me?.daily?.bonus}
          dailyDone={me?.daily?.done}
        />
      }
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
          <span className="ar-mono" style={{ fontSize: 10.5, color: '#A3826E' }}>
            {me ? `${me.solved} CLOSED  |  SEASON ${me.season.toUpperCase()}${me.plan === 'pro' ? '  |  PRO' : ''}` : ''}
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
            rankLabel={me.rank ? `#${me.rank}` : 'unranked'}
            pointsLabel={`${me.points.total.toLocaleString('en-US')} PTS`}
            onMoment={setHandleMoment}
            onCancel={() => setEditing(false)}
          />
        </section>
      )}

      <div className="ar-pad ar-row" style={{ gap: 16, alignItems: 'stretch', flexWrap: 'wrap', paddingBottom: 24 }}>
        {me?.daily && <DailyCaseCard daily={me.daily} />}
        {me && <StreakCard streak={me.streak} />}
      </div>

      <section className="ar-pad" style={{ paddingBottom: 28 }}>
        <h2 className="ar-section-title">* RECENT POINTS *</h2>
        <PointsLog entries={entries} season={me?.season ?? ''} />
      </section>

      <div className="ar-pad ar-stat-grid" style={{ paddingBottom: 28 }}>
        {stats.map((s) => (
          <div
            key={s.label}
            className="ar-card"
            data-arcie-say={s.label === 'Current streak' ? 'streak' : undefined}
            style={{ padding: '14px 16px' }}
          >
            <span className="ar-mono" style={{ fontSize: 19, fontWeight: 700, color: '#FFD4B0' }}>
              {s.value}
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
          {(me?.activity ?? []).map((n, i) => (
            <div key={i} style={{ width: '100%', aspectRatio: '1', borderRadius: 2, background: ACTIVITY_COLORS[n === 0 ? 0 : Math.min(3, Math.ceil((n / busiest) * 3))] }} />
          ))}
        </div>
      </section>

      <section className="ar-pad" style={{ paddingBottom: 28 }}>
        <h2 className="ar-section-title">* BADGES *</h2>
        <div className="ar-row" style={{ gap: 12, flexWrap: 'wrap' }}>
          {badges.length === 0 && <p className="ar-note">No badges yet.</p>}
          {badges.map((b) => (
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
        <Leaderboard scope={scope} />
      </section>

    </ArenaFrame>
  );
}
