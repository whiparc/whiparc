// The CLI install page: which computer the visitor has, how the pairing moves,
// and what Arcie says for it. Pure, so it can be tested without a screen. The
// commands and the pairing code come from arenaSample.ts.

import { CLI_INSTALL, type CliOs } from './arenaSample';

/** Which computer to show first, from the browser's user agent. */
export function detectOs(userAgent: string): CliOs {
  const ua = userAgent.toLowerCase();
  if (ua.includes('windows')) return 'win';
  if (ua.includes('iphone') || ua.includes('ipad') || ua.includes('mac os') || ua.includes('macintosh')) return 'mac';
  if (ua.includes('linux') || ua.includes('x11') || ua.includes('cros')) return 'linux';
  return 'mac';
}

export function readOs(value: string | null | undefined): CliOs | null {
  return value === 'mac' || value === 'win' || value === 'linux' ? value : null;
}

/** Step 3's box: waiting, a code to check, paired, "that's not me", or a code that ran out. */
export type PairState = 'wait' | 'code' | 'paired' | 'denied' | 'expired';

export function readPair(value: string | null | undefined): PairState | null {
  return value === 'wait' || value === 'code' || value === 'paired' || value === 'denied' || value === 'expired' ? value : null;
}

export type PairEvent = 'login' | 'confirm' | 'deny' | 'expire';

/** What each press or tick does to the pairing. Only a waiting-for-confirm code can be answered or run out. */
export function nextPair(state: PairState, event: PairEvent): PairState {
  switch (event) {
    case 'login':
      return state === 'paired' ? state : 'code';
    case 'confirm':
      return state === 'code' ? 'paired' : state;
    case 'deny':
      return state === 'code' ? 'denied' : state;
    case 'expire':
      return state === 'code' ? 'expired' : state;
  }
}

/** "WQ7K-4M2P" as the boxes the page draws: four characters, a dash, four characters. */
export function codeParts(code: string): { left: string[]; right: string[] } {
  const [left = '', right = ''] = code.split('-');
  return { left: left.split(''), right: right.split('') };
}

/** Step 3 is done once paired; step 4 lights up then. */
export function stepStates(pair: PairState): Array<'todo' | 'done' | 'now'> {
  return ['todo', 'todo', pair === 'paired' ? 'done' : 'now', pair === 'paired' ? 'now' : 'todo'];
}

/** The command each copy button puts on the clipboard. */
export function cliCommands(os: CliOs) {
  return {
    install: CLI_INSTALL.os[os].command,
    version: CLI_INSTALL.versionCommand,
    login: 'whiparc arena login',
    play: `whiparc arena play ${CLI_INSTALL.exampleCase}`,
  };
}

/** What Arcie says: the last thing that happened, else the state of the pairing. */
export function cliMoment(last: 'os' | 'copied' | null, pair: PairState): string {
  if (last) return last;
  if (pair === 'wait') return 'arrive';
  return pair;
}
