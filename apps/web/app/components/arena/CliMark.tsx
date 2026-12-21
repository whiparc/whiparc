'use client';

import { useState } from 'react';
import { readCliOption, type CliOption } from './cliSolveLogic';
import './cliSolves.css';

/** The ?cli= option of the address. Screens behind ArenaGate only render in the browser. */
export function useCliOption(): CliOption {
  const [option] = useState(() => readCliOption(typeof window === 'undefined' ? '' : window.location.search));
  return option;
}

/** Where a solve ran: on the player's machine, or in the browser. */
export function CliMark({ label = 'CLI', web = false }: { label?: string; web?: boolean }) {
  return (
    <span className={`ar-mono ar-mk ${web ? 'ar-mk-web' : 'ar-mk-cli'}`}>
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={web ? 'M7 18a5 5 0 01-.6-10A6 6 0 0118 9a4.5 4.5 0 01-1 9z' : 'M4 5h16v10H4zM2 19h20'} />
      </svg>
      {label}
    </span>
  );
}

/** How a case closed on the CLI shows in Challenges and the Archive. */
export function CliSolvedMark({ option }: { option: CliOption }) {
  if (option === 'b') return <span className="ar-tag ar-t-pass">CLOSED ON THE CLI</span>;
  return <CliMark />;
}
