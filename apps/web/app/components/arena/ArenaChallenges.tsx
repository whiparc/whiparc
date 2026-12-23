'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArenaFrame } from './ArenaFrame';
import { ArenaNav } from './ArenaNav';
import Link from 'next/link';
import { CliSolvedMark } from './CliMark';
import { untilLabel, useArenaCases } from './arenaCases';
import { CommunityTabs } from './CommunityParts';
import { ProgressRing } from './ProgressRing';
import { ChallengesArcie } from './screenGuides';
import {
  CATEGORIES,
  DIFFICULTY_COLOR,
  filterCases,
  solvedCount,
  type Category,
} from './arenaData';
import { CheckIcon, FlameIcon, PlayCircleIcon, SearchIcon } from './icons';

const VISIBLE_ROWS = 10;

export function ArenaChallenges() {
  const [category, setCategory] = useState<Category | 'All'>('All');
  const [query, setQuery] = useState('');
  const { cases, list, me } = useArenaCases();
  const rows = useMemo(() => filterCases(category, query, cases), [category, query, cases]);
  const solved = solvedCount(cases);
  const potd = cases.find((c) => c.slug === list?.daily?.slug);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <ArenaFrame unit="DISPLAY UNIT · WD-05" guide={<ChallengesArcie empty={rows.length === 0} solved={solved} resetsIn={list?.daily ? untilLabel(list.daily.resets_at, now).slice(0, 2) : '0'} />}>
      <ArenaNav active="challenges" variant="player" />
      <CommunityTabs active="official" />

      <div className="ar-pad" style={{ paddingTop: 'clamp(24px,3vw,32px)' }}>
        <div className="ar-row" style={{ justifyContent: 'space-between', marginBottom: 14 }}>
          <h1 style={{ fontSize: 'clamp(22px,2.6vw,27px)', color: '#FFD4B0', textShadow: '0 0 10px rgba(255,106,61,.3)' }}>
            * WHIPARC TOP 15 *
          </h1>
          <ProgressRing done={solved} total={cases.length} size={52} stroke={8} fontSize={11} label={`${solved}/${cases.length}`} />
        </div>
      </div>

      <div
        className="ar-card ar-row"
        data-arcie-say="potd"
        style={{ margin: '0 clamp(20px,3vw,40px) 20px', padding: '14px 20px', flexWrap: 'wrap', gap: 12 }}
      >
        <div className="ar-row" style={{ flex: 1, gap: 10, flexWrap: 'wrap', minWidth: 240 }}>
          <FlameIcon />
          <span style={{ fontSize: 13, color: '#FFB08A' }}>
            <strong style={{ color: '#FFD4B0' }}>Problem of the Day:</strong> {potd?.title ?? '…'}
          </span>
        </div>
        <span className="ar-mono" style={{ fontSize: 10.5, color: '#F59E0B', marginRight: 4 }}>
          {list?.daily ? `RESETS IN ${untilLabel(list.daily.resets_at, now)}` : ''}
        </span>
        {potd && (
          <Link href={`/arena/archive/${potd.slug}`} className="ar-btn ar-btn-amber" style={{ fontSize: 11, padding: '8px 16px', borderRadius: 7 }}>
            SOLVE NOW
          </Link>
        )}
      </div>

      <div
        className="ar-row ar-pad"
        style={{ paddingBottom: 18, justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}
      >
        <div className="ar-row" style={{ gap: 8, flexWrap: 'wrap' }} role="group" aria-label="Filter by category">
          {(['All', ...CATEGORIES] as const).map((name) => (
            <button
              key={name}
              type="button"
              className="ar-pill"
              aria-pressed={category === name}
              onClick={() => setCategory(name)}
            >
              {name}
            </button>
          ))}
        </div>
        <label className="ar-search">
          <SearchIcon />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search challenges"
            aria-label="Search challenges"
          />
        </label>
      </div>

      <div className="ar-card" style={{ margin: '0 clamp(20px,3vw,40px) clamp(24px,3vw,32px)', overflow: 'hidden' }}>
        <div className="ar-row ar-mono ar-table-head">
          <span style={{ width: 24 }} />
          <span style={{ flex: 1 }}>PROBLEM</span>
          <span className="ar-hide-narrow" style={{ width: 100 }}>
            CATEGORY
          </span>
          <span style={{ width: 85 }}>DIFFICULTY</span>
          <span className="ar-hide-narrow" style={{ width: 80 }}>
            PASS RATE
          </span>
          <span style={{ width: 60, textAlign: 'right' }}>POINTS</span>
        </div>
        {/* The design shows ten records at a time; the rest scroll. */}
        <div style={{ maxHeight: VISIBLE_ROWS * 44, overflowY: 'auto' }}>
        {rows.map((c) => (
          <div key={c.slug} className="ar-row ar-table-row" data-arcie-say={c.difficulty === 'Hard' ? 'hard' : undefined}>
            <span style={{ width: 24 }} aria-label={c.solved ? 'Solved' : 'Not solved'}>
              {c.solved ? <CheckIcon /> : <PlayCircleIcon />}
            </span>
            <span className="ar-row" style={{ flex: 1, minWidth: 0, gap: 8, flexWrap: 'wrap', fontSize: 12.5, fontWeight: 600, color: '#FFD4B0' }}>
              {c.title}
              {me?.progress.cli.includes(c.slug) && <CliSolvedMark option="a" />}
            </span>
            <span className="ar-mono ar-hide-narrow" style={{ width: 100, fontSize: 10.5, color: '#A3826E', textTransform: 'uppercase' }}>
              {c.category}
            </span>
            <span className="ar-mono" style={{ width: 85, fontSize: 10.5, fontWeight: 700, color: DIFFICULTY_COLOR[c.difficulty] }}>
              {c.difficulty}
            </span>
            <span className="ar-mono ar-hide-narrow" style={{ width: 80, fontSize: 10.5, color: '#6B4A38' }}>
              {c.passRate === null ? '—' : `${c.passRate}%`}
            </span>
            <span className="ar-mono" style={{ width: 60, textAlign: 'right', fontSize: 10.5, fontWeight: 700, color: '#F59E0B' }}>
              {c.points}
            </span>
          </div>
        ))}
        {rows.length === 0 && (
          <div className="ar-table-row ar-mono" style={{ fontSize: 11, color: '#6B4A38', textAlign: 'center' }}>
            NO CASE RECORDS MATCH
          </div>
        )}
        </div>
      </div>

      <div className="ar-row" style={{ justifyContent: 'center', paddingBottom: 20, fontSize: 10, color: '#6B4A38' }}>
        <span>
          ▌ {Math.min(rows.length, VISIBLE_ROWS)} OF {cases.length} CASE RECORDS SHOWN
          {rows.length > VISIBLE_ROWS ? ' — SCROLL FOR MORE' : ''}
        </span>
      </div>
    </ArenaFrame>
  );
}
