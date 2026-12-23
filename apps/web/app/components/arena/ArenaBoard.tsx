'use client';

// The leaderboard from GET /api/arena/leaderboard: one board, with CLI solves
// marked. Used by the Leaderboard screen and the profile.

import { useEffect, useState } from 'react';
import { useAuthStore } from '../../store/useAuthStore';
import { CliMark } from './CliMark';
import { arena } from './arenaClient';
import './arenaScreens.css';
import './cliSolves.css';

export interface BoardRow {
  rank: number;
  handle: string;
  streak: number;
  solved: number;
  points: number;
  cli?: number;
  you?: boolean;
}

export interface BoardPage {
  scope: 'season' | 'all';
  season: string;
  rows: BoardRow[];
  you?: BoardRow;
  players: number;
  next_cursor?: string;
}

export function Leaderboard({ scope }: { scope: 'season' | 'all' }) {
  const token = useAuthStore((s) => s.token);
  const [pages, setPages] = useState<{ scope: string; rows: BoardRow[]; last: BoardPage } | null>(null);
  const [error, setError] = useState('');

  async function load(cursor?: string) {
    const query = `?scope=${scope}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const res = await arena<BoardPage>(`/api/arena/leaderboard${query}`, { token });
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setError('');
    setPages((p) => ({
      scope,
      rows: cursor && p ? [...p.rows, ...res.data.rows] : res.data.rows,
      last: res.data,
    }));
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading from the server
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, token]);

  if (error) {
    return (
      <p className="ar-note" role="alert">
        {error}{' '}
        <button type="button" className="ar-bs" onClick={() => void load()}>
          Try again
        </button>
      </p>
    );
  }
  if (!pages || pages.scope !== scope) {
    return (
      <p className="ar-note" role="status">
        Loading the board…
      </p>
    );
  }

  const you = pages.last.you;
  const shown = pages.rows.some((r) => r.you);
  return (
    <>
      <div role="table" aria-label="Leaderboard" className="ar-card ar-lb">
        <div role="row" className="ar-mono ar-lb-h">
          <span role="columnheader" className="ar-lb-rank">
            RANK
          </span>
          <span role="columnheader" className="ar-lb-name">
            PLAYER
          </span>
          <span role="columnheader" className="ar-lb-streak">
            STREAK
          </span>
          <span role="columnheader" style={{ width: 150 }}>
            SOLVED
          </span>
          <span role="columnheader" className="ar-lb-points">
            POINTS
          </span>
        </div>
        {pages.rows.length === 0 && <p className="ar-note ar-lb-note">No one is on this board yet. The first Run that passes puts you here.</p>}
        {pages.rows.map((row) => (
          <Row key={row.handle} row={row} />
        ))}
        {you && !shown && (
          <>
            <div className="ar-mono ar-lb-r ar-lb-gap" aria-hidden="true">
              ···
            </div>
            <Row row={you} />
          </>
        )}
      </div>
      {pages.last.next_cursor && (
        <button type="button" className="ar-bs" onClick={() => void load(pages.last.next_cursor)}>
          Show more
        </button>
      )}
    </>
  );
}

function Row({ row }: { row: BoardRow }) {
  return (
    <div role="row" className="ar-lb-r" data-you={row.you ? '' : undefined}>
      <span role="cell" className="ar-mono ar-lb-rank">
        {row.rank}
      </span>
      <span role="cell" className="ar-lb-name">
        {row.handle}
        {row.you ? ' (you)' : ''}
      </span>
      <span role="cell" className="ar-mono ar-lb-streak">
        {row.streak}
      </span>
      <span role="cell" className="ar-lb-solved" style={{ width: 150 }}>
        <span className="ar-mono">{row.solved}</span>
        {!!row.cli && <CliMark label={`${row.cli} CLI`} />}
      </span>
      <span role="cell" className="ar-mono ar-lb-points">
        {row.points.toLocaleString('en-US')}
      </span>
    </div>
  );
}
