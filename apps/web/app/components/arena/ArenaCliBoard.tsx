'use client';

import { useEffect, useState } from 'react';
import { useAuthStore } from '../../store/useAuthStore';
import { ArenaFrame } from './ArenaFrame';
import { ArenaNav } from './ArenaNav';
import { CliMark } from './CliMark';
import { Leaderboard } from './ArenaBoard';
import { useArenaMe } from './arenaApi';
import './arenaScreens.css';
import './cliSolves.css';

/** The leaderboard: one board, with the solves made on a player's own machine marked. */
export function ArenaCliBoard() {
  const token = useAuthStore((s) => s.token);
  const { me, load } = useArenaMe();
  const [scope, setScope] = useState<'season' | 'all'>('season');

  useEffect(() => {
    if (token) void load(token);
  }, [token, load]);

  const stats = [
    { value: me?.rank ? `#${me.rank}` : '—', label: 'Your rank' },
    { value: String(me?.points.season ?? 0), label: 'Season points' },
    { value: String(me?.solved ?? 0), label: 'Cases closed' },
  ];

  return (
    <ArenaFrame unit="DISPLAY UNIT · WD-05" shortUnit="WD-05 · LEADERBOARD">
      <ArenaNav active="leaderboard" variant="player" />
      <div className="ar-pad ar-lb-page">
        <dl className="ar-lb-stats">
          {stats.map((s) => (
            <div key={s.label} className="ar-card">
              <dd className="ar-mono">{s.value}</dd>
              <dt className="ar-lab">{s.label}</dt>
            </div>
          ))}
        </dl>
        <div className="ar-lb-title">
          <h1>* GLOBAL LEADERBOARD *</h1>
          <div className="ar-seg" role="group" aria-label="Leaderboard scope">
            {(['season', 'all'] as const).map((s) => (
              <button key={s} type="button" className={scope === s ? 'ar-on' : ''} aria-pressed={scope === s} onClick={() => setScope(s)}>
                {s === 'season' ? 'SEASON' : 'ALL TIME'}
              </button>
            ))}
          </div>
        </div>
        <Leaderboard scope={scope} />
        <div className="ar-lb-legend">
          <CliMark label="3 CLI" />
          <span className="ar-note">
            Solves made with the CLI on your own machine. They score the same as browser solves; the mark only says where they
            ran.
          </span>
        </div>
      </div>
    </ArenaFrame>
  );
}
