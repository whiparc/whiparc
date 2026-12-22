'use client';

import { useState } from 'react';
import { ArenaFrame } from './ArenaFrame';
import { ArenaNav } from './ArenaNav';
import { CliMark, useCliOption } from './CliMark';
import { CASES, caseNumber } from './arenaData';
import { CLI_BOARD_A, CLI_BOARD_B, CLI_SOLVED_CASES, type CliBoardRow } from './arenaSample';
import './arenaScreens.css';
import './cliSolves.css';

const fmt = (n: number) => n.toLocaleString('en-US');

function Stats({ stats }: { stats: Array<{ value: string; label: string }> }) {
  return (
    <dl className="ar-lb-stats">
      {stats.map((s) => (
        <div key={s.label} className="ar-card">
          <dd className="ar-mono">{s.value}</dd>
          <dt className="ar-lab">{s.label}</dt>
        </div>
      ))}
    </dl>
  );
}

function Row({ row, you, solvedWidth }: { row: CliBoardRow; you?: boolean; solvedWidth: number }) {
  return (
    <div role="row" className="ar-lb-r" data-you={you ? '' : undefined}>
      <span role="cell" className="ar-mono ar-lb-rank">
        {row.rank}
      </span>
      <span role="cell" className="ar-lb-name">
        {row.name}
        {you ? ' (you)' : ''}
      </span>
      <span role="cell" className="ar-mono ar-lb-streak">
        {row.streak}
      </span>
      <span role="cell" className="ar-lb-solved" style={{ width: solvedWidth }}>
        <span className="ar-mono">{row.solved}</span>
        {row.cli !== undefined && <CliMark label={`${row.cli} CLI`} />}
      </span>
      <span role="cell" className="ar-mono ar-lb-points">
        {fmt(row.points)}
      </span>
    </div>
  );
}

function Board({ rows, you, solvedWidth }: { rows: CliBoardRow[]; you: CliBoardRow; solvedWidth: number }) {
  return (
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
        <span role="columnheader" style={{ width: solvedWidth }}>
          SOLVED
        </span>
        <span role="columnheader" className="ar-lb-points">
          POINTS
        </span>
      </div>
      {rows.map((row) => (
        <Row key={row.name} row={row} solvedWidth={solvedWidth} />
      ))}
      <div className="ar-mono ar-lb-r ar-lb-gap" aria-hidden="true">
        ···
      </div>
      <Row row={you} you solvedWidth={solvedWidth} />
    </div>
  );
}

function OptionA() {
  const [mine, setMine] = useState(false);
  const closed = CASES.slice(0, CLI_BOARD_A.you.solved).map((c, i) => ({ num: i + 1, title: c.title }));
  return (
    <>
      <Stats stats={CLI_BOARD_A.stats} />
      <div className="ar-lb-title">
        <h2>* GLOBAL LEADERBOARD *</h2>
        <button type="button" className="ar-bs" aria-expanded={mine} onClick={() => setMine((m) => !m)}>
          {mine ? 'Hide my solves' : 'Show my solves'}
        </button>
      </div>
      <Board rows={CLI_BOARD_A.rows} you={CLI_BOARD_A.you} solvedWidth={150} />
      {mine && (
        <div className="ar-card ar-lb-mine">
          <div className="ar-lab">YOUR {closed.length} CLOSED CASES</div>
          <ul>
            {closed.map((c) => (
              <li key={c.num}>
                <span className="ar-mono">{caseNumber(c.num)}</span>
                <span>{c.title}</span>
                {CLI_SOLVED_CASES.includes(c.num) ? <CliMark /> : <CliMark web label="BROWSER" />}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="ar-lb-legend">
        <CliMark label="3 CLI" />
        <span className="ar-note">
          Solves made with the CLI on your own machine. They score the same as browser solves; the mark only says where
          they ran.
        </span>
      </div>
    </>
  );
}

function OptionB() {
  const [tab, setTab] = useState<'web' | 'cli'>('web');
  const board = CLI_BOARD_B[tab];
  return (
    <>
      <Stats stats={CLI_BOARD_B.stats} />
      <div role="tablist" aria-label="Boards" className="ar-lb-tabs">
        <button type="button" role="tab" aria-selected={tab === 'web'} onClick={() => setTab('web')}>
          Browser board · season
        </button>
        <button type="button" role="tab" aria-selected={tab === 'cli'} onClick={() => setTab('cli')}>
          CLI board
        </button>
      </div>
      <Board rows={board.rows} you={board.you} solvedWidth={90} />
      <p className="ar-note ar-lb-note">
        The browser board is the season board. CLI solves earn points on the CLI board only, with their own ranks. Your
        profile shows both.
      </p>
    </>
  );
}

/** The leaderboard with CLI solves, as option A or option B. */
export function ArenaCliBoard() {
  const option = useCliOption();
  const a = option === 'a';
  return (
    <ArenaFrame unit="DISPLAY UNIT · WD-05" shortUnit="WD-05 · LEADERBOARD" meta={`LEADERBOARD · OPTION ${option.toUpperCase()}`}>
      <ArenaNav active="leaderboard" variant="player" />
      <div className="ar-pad ar-lb-page">
        <div style={{ marginBottom: 16 }}>
          <span className="ar-mono ar-lb-opt">OPTION {option.toUpperCase()}</span>
          <h1>{a ? 'One board, CLI solves marked' : 'Two boards'}</h1>
          <p>
            {a
              ? 'Every solve counts the same. A CLI mark shows how many of a player’s cases ran on their own machine.'
              : 'CLI solves don’t count on the season board. They get a board of their own.'}
          </p>
        </div>
        {a ? <OptionA /> : <OptionB />}
      </div>
    </ArenaFrame>
  );
}
