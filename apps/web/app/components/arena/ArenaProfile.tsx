import { ArenaFrame } from './ArenaFrame';
import { ArenaNav } from './ArenaNav';
import { ProgressRing } from './ProgressRing';
import {
  ACTIVITY_COLORS,
  ACTIVITY_LEVELS,
  BADGES,
  LEADERS,
  PLAYER,
  PLAYER_STATS,
  YOUR_ROW,
  type LeaderRow,
} from './arenaData';
import { ProfileArcie } from './screenGuides';

function LeaderLine({ row }: { row: LeaderRow }) {
  return (
    <div className="ar-row ar-table-row" style={{ padding: '11px 18px', background: row.you ? 'rgba(255,106,61,0.08)' : undefined }}>
      <span className="ar-mono" style={{ width: 50, fontSize: 11.5, color: '#A3826E' }}>
        {row.rank}
      </span>
      <span style={{ flex: 1, fontSize: 12.5, fontWeight: 600, color: '#FFD4B0' }}>{row.name}</span>
      <span className="ar-mono" style={{ width: 90, fontSize: 11.5, color: '#A3826E' }}>
        {row.streak}
      </span>
      <span className="ar-mono ar-hide-narrow" style={{ width: 90, fontSize: 11.5, color: '#A3826E' }}>
        {row.solved}
      </span>
      <span className="ar-mono" style={{ width: 80, textAlign: 'right', fontSize: 11.5, fontWeight: 700, color: '#F59E0B' }}>
        {row.points}
      </span>
    </div>
  );
}

export function ArenaProfile() {
  return (
    <ArenaFrame unit="HANDLER UNIT · WD-06" guide={<ProfileArcie />}>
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
          {PLAYER.initials}
        </div>
        <div style={{ flex: 1 }}>
          <div className="ar-row" style={{ gap: 10, marginBottom: 4, flexWrap: 'wrap' }}>
            <h1 style={{ fontSize: 19, color: '#FFD4B0' }}>{PLAYER.name}</h1>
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
          </div>
          <span className="ar-mono" style={{ fontSize: 10.5, color: '#A3826E' }}>
            GLOBAL RANK #{PLAYER.rank} · {PLAYER.percentile.toUpperCase()} THIS SEASON
          </span>
        </div>
        <div data-arcie-say="streak">
          <ProgressRing done={PLAYER.streakDays} total={30} size={60} stroke={8} fontSize={11} label={`${PLAYER.streakDays}d`} />
        </div>
      </div>

      <div className="ar-pad ar-stat-grid" style={{ paddingBottom: 28 }}>
        {PLAYER_STATS.map((s) => (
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
        <h2 className="ar-section-title">* GLOBAL LEADERBOARD *</h2>
        <div className="ar-card" style={{ overflow: 'hidden' }}>
          <div className="ar-row ar-mono ar-table-head">
            <span style={{ width: 50 }}>RANK</span>
            <span style={{ flex: 1 }}>PLAYER</span>
            <span style={{ width: 90 }}>STREAK</span>
            <span className="ar-hide-narrow" style={{ width: 90 }}>
              SOLVED
            </span>
            <span style={{ width: 80, textAlign: 'right' }}>POINTS</span>
          </div>
          {LEADERS.map((row) => (
            <LeaderLine key={row.rank} row={row} />
          ))}
          <div className="ar-table-row ar-mono" style={{ padding: '11px 18px', fontSize: 11.5, color: '#A3826E' }} aria-hidden="true">
            ···
          </div>
          <LeaderLine row={YOUR_ROW} />
        </div>
      </section>
    </ArenaFrame>
  );
}
