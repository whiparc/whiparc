// CLI solves on the leaderboard. Which way they count is not decided, so both
// are built: ?cli=a (one board, CLI solves marked) is the default, ?cli=b keeps
// a separate CLI board.

import { CASES } from './arenaData';
import { CLI_SOLVED_CASES } from './arenaSample';

export type CliOption = 'a' | 'b';

export function readCliOption(search: string): CliOption {
  return new URLSearchParams(search).get('cli') === 'b' ? 'b' : 'a';
}

/**
 * Whether a case closed before this visit was closed with the CLI. A case the
 * player closes in the console is a browser solve, so it is never marked.
 */
export function closedOnCli(num: number): boolean {
  return CLI_SOLVED_CASES.includes(num) && !!CASES[num - 1]?.solved;
}
