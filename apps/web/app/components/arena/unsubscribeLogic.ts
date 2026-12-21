// What the page behind an email's unsubscribe link says. Pure, so it can be
// tested without a screen.

import { EMAIL, EMAIL_KINDS, type EmailKind } from './arenaSample';

export type UnsubscribeState = 'one' | 'all' | 'undone' | 'expired' | 'already';

const STATES: UnsubscribeState[] = ['one', 'all', 'undone', 'expired', 'already'];

/** ?kind= picks the email and ?state= the outcome; both fall back to the first. */
export function readUnsubscribeQuery(search: string): { kind: EmailKind; state: UnsubscribeState } {
  const params = new URLSearchParams(search);
  const kind = EMAIL_KINDS.find((k) => k.id === params.get('kind'))?.id ?? 'streak-reminder';
  const state = STATES.find((s) => s === params.get('state')) ?? 'one';
  return { kind, state };
}

export interface UnsubscribeCopy {
  tone: 'off' | 'on' | 'warn';
  kick: string;
  title: string;
  text: string;
  arcie: { label: string; line: string; face: 'half' | 'closed' | 'happy' | 'curious' | 'wink' };
}

export function unsubscribeCopy(state: UnsubscribeState, kind: EmailKind): UnsubscribeCopy {
  const { name, plural } = EMAIL_KINDS.find((k) => k.id === kind)!;
  switch (state) {
    case 'one':
      return {
        tone: 'off',
        kick: '* UNSUBSCRIBED *',
        title: `${plural} are off`,
        text: `You won’t get ${name} emails at ${EMAIL.to} any more. Your other game emails are still on.`,
        arcie: { label: 'NOTED', line: 'Fine. I’ll stop nagging. By email. In person I make no promises.', face: 'half' },
      };
    case 'all':
      return {
        tone: 'off',
        kick: '* UNSUBSCRIBED *',
        title: 'All game emails are off',
        text: 'No more streak, unlock or weekly emails. Account emails, like password resets, still arrive when you ask for them.',
        arcie: { label: 'QUIET MODE', line: 'Silence. Lovely. I’ll be here, refreshing nothing.', face: 'closed' },
      };
    case 'undone':
      return {
        tone: 'on',
        kick: '* BACK ON *',
        title: `${plural} are on again`,
        text:
          kind === 'streak-reminder'
            ? 'Nothing changed. You’ll get the next reminder on a day you haven’t played.'
            : 'Nothing changed. You’ll get the next one as before.',
        arcie: { label: 'WELCOME BACK', line: 'I knew you’d miss me. Don’t make it weird.', face: 'happy' },
      };
    case 'expired':
      return {
        tone: 'warn',
        kick: '* LINK TOO OLD *',
        title: 'This unsubscribe link has expired',
        text: `For your safety the links in our emails stop working after ${EMAIL.linkDays} days. Sign in to change your email settings.`,
        arcie: { label: 'HMM', line: 'That link is older than some of my jokes. Sign in and do it the long way.', face: 'curious' },
      };
    case 'already':
      return {
        tone: 'warn',
        kick: '* ALREADY OFF *',
        title: `${plural} were already off`,
        text: 'Nothing to change. Maybe an older email?',
        arcie: { label: 'ALREADY', line: 'Already off. You’re unsubscribing from something you’re not subscribed to. Bold.', face: 'wink' },
      };
  }
}
