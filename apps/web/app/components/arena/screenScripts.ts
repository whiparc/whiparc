// What Arcie says and does on each Arena screen past the landing page. The poses,
// faces and lines come from the "Arcie - every screen" script board of the
// Arena design canvas; counts and names come from the screen's data.

import type { ArmsName, FaceName } from './arciePoses';

export interface Moment {
  /** The small heading in the bubble, after "ARCIE · ". */
  label: string;
  line: string;
  arms: ArmsName;
  face: FaceName;
  act?: 'jump' | 'hop';
}

export interface Script {
  moments: Record<string, Moment>;
  /** Moments a click on him steps through, those that are true on arrival. */
  tour: string[];
  idle: Moment[];
}

const moment = (label: string, arms: ArmsName, face: FaceName, line: string, act?: Moment['act']): Moment => ({
  label,
  arms,
  face,
  line,
  act,
});

const ONES = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** A count as he would say it: words below a hundred, digits from there. */
export function words(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n >= 100) return String(n);
  if (n < 20) return ONES[n];
  const rest = n % 10;
  return TENS[Math.floor(n / 10) - 2] + (rest ? `-${ONES[rest]}` : '');
}

export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

export function challengesScript({ total, solved, resetsIn }: { total: number; solved: number; resetsIn: string }): Script {
  const hours = parseInt(resetsIn, 10) || 0;
  const resets = hours === 0 ? 'under an hour' : hours === 1 ? 'one hour' : `${words(hours)} hours`;
  return {
    moments: {
      arrive: moment('ARRIVE', 'rest', 'smile', `${capitalize(words(total))} cases, ${words(solved)} closed. I'm not keeping score. I'm a TV, I keep everything.`),
      potd: moment('PROBLEM OF THE DAY', 'point', 'talk', `Resets in ${resets}. Like my patience, but more reliable.`),
      hard: moment('HOVER A HARD CASE', 'rest', 'wide', "Hard? Bold. I'll keep the fire extinguisher warm."),
      empty: moment('NO SEARCH RESULTS', 'peek', 'curious', 'Nothing matches that. I even checked behind the couch.'),
      closed: moment('CASE CLOSED', 'stretch', 'happy', `${capitalize(words(solved))} of ${words(total)}. Look at you, slowly saving the timeline.`, 'jump'),
    },
    tour: ['arrive', 'potd'],
    idle: [
      moment('IDLE · TUNE', 'tune', 'focused', "Hold on, my signal's drifting."),
      moment('IDLE · STRETCH', 'stretch', 'yawn', "All this scrolling. I'll just stretch."),
      moment('IDLE · KNOB', 'knob', 'curious', "Still deciding? I'll check what else is on."),
    ],
  };
}

export function archiveScript({
  total,
  solved,
  next,
}: {
  total: number;
  solved: number;
  /** The open case: its number as shown, and whether it is the pipeline fire. */
  next?: { num: string; onFire: boolean };
}): Script {
  const percent = total > 0 ? Math.round((solved / total) * 100) : 0;
  const moments: Script['moments'] = {
    arrive: moment('ARRIVE', 'rest', 'smile', "That transmission up there? Mine. I'm much better in person."),
    hover: moment('HOVER A CASE', 'rest', 'curious', "Pick one. They're all on fire in their own special way."),
    progress: moment(
      `${solved} OF ${total} CLOSED`,
      'wave',
      'smile',
      `${capitalize(words(percent))} percent of the timeline is holding. The other ${words(100 - percent)} is being dramatic.`,
    ),
    all: moment(`ALL ${total} CLOSED`, 'stretch', 'happy', `${capitalize(words(total))} of ${words(total)}. The timeline is stable and I'm framing this.`, 'jump'),
  };
  if (next) {
    const fire = next.onFire ? " It's on fire. That's the title, not a warning. Mostly." : '';
    moments.next = moment('NEXT OPEN CASE', 'point', 'talk', `Case ${next.num} is next.${fire}`);
  }
  return {
    moments,
    tour: next ? ['arrive', 'next', 'progress'] : ['all', 'arrive'],
    idle: [
      moment('IDLE · PEEK', 'peek', 'curious', "Still scrolling? The cases don't solve themselves. I asked."),
      moment('IDLE · TUNE', 'tune', 'focused', "Hold on. The archive's signal is older than me."),
      moment('IDLE · STRETCH', 'stretch', 'yawn', 'Reading case files is tiring. For you, I mean.'),
    ],
  };
}

export function caseScript({
  num,
  title,
  onFire,
  hasConsole,
}: {
  num: string;
  title: string;
  onFire: boolean;
  hasConsole: boolean;
}): Script {
  const moments: Script['moments'] = {
    arrive: moment(
      'ARRIVE',
      'talk',
      'talk',
      onFire
        ? `Case ${num}. The pipeline is on fire. Not a metaphor. Check the logs.`
        : `Case ${num}. ${sentence(title)} Check the logs.`,
    ),
    return: moment('RETURN TO ARCHIVE', 'rest', 'curious', 'Back to the archive? The fire will wait. Fires are famously patient.'),
  };
  // The brief's running joke is about the looping pipeline only.
  if (onFire) moments.reading = moment('READING THE BRIEF', 'rest', 'smile', 'Builds, deploys, fails, repeats. Honestly, relatable.');
  if (hasConsole) {
    moments.enter = moment('ENTER THE CONSOLE', 'point', 'happy', "Big orange button, right down there. Can't miss it. People do.", 'jump');
  }
  return {
    moments,
    tour: ['arrive', 'reading', 'enter'].filter((key) => key in moments),
    idle: [
      moment('IDLE · TUNE', 'tune', 'focused', 'Take your time. The loop certainly is.'),
      moment('IDLE · KNOB', 'knob', 'curious', "I'd change the channel, but this is the only one."),
      moment('IDLE · STRETCH', 'stretch', 'yawn', 'Still reading? Same.'),
    ],
  };
}

export function workspaceScript({ passed, total, failing }: { passed: number; total: number; failing?: string }): Script {
  const moments: Script['moments'] = {
    ready: moment('SANDBOX READY', 'wave', 'smile', "Sandbox is up. Nothing's on fire yet. Well, one thing."),
    // Run and the sandbox itself are not built yet, so nothing raises these two.
    running: moment('RUNNING', 'rest', 'focused', "Running. I'll pretend not to watch."),
    error: moment('SANDBOX ERROR', 'rest', 'static', 'The sandbox tripped over its own cables. Try it once more.'),
    passed: moment('ALL CHECKS PASSED', 'stretch', 'happy', "All green. I'm not crying, it's just static.", 'jump'),
    stuck: moment('STUCK FOR 5 MINUTES', 'talk', 'talk', 'Stuck? Read the incident log again. It\'s trying to tell you something.'),
  };
  if (failing && passed < total) {
    moments.checks = moment(
      `${passed} OF ${total} CHECKS`,
      'rest',
      'curious',
      `${capitalize(words(passed))} out of ${words(total)}. The ${failing} still disagrees with you.`,
    );
  }
  return {
    moments,
    tour: passed === total ? ['passed', 'ready'] : ['ready', 'checks'].filter((key) => key in moments),
    // No bubble while he idles here, so the work area stays clear.
    idle: [moment('IDLE', 'tune', 'focused', ''), moment('IDLE', 'rest', 'half', ''), moment('IDLE', 'knob', 'curious', '')],
  };
}

export function profileScript({
  rank,
  percentile,
  streakDays,
  badges,
}: {
  rank: number;
  /** As shown on the profile, for example "Top 8%". */
  percentile: string;
  streakDays: number;
  badges: number;
}): Script {
  const moments: Script['moments'] = {
    arrive: moment('ARRIVE', 'wave', 'happy', `Rank ${rank}. ${percentile.replaceAll('%', ' percent')}. I'd clap, but the gloves muffle it.`),
    leaderboard: moment('LEADERBOARD', 'rest', 'curious', `That's you at ${rank}. The view's better from the top, I hear.`),
    rankup: moment('RANK UP', 'stretch', 'happy', "Look at you climbing. Someone's showing off.", 'jump'),
  };
  if (streakDays > 0) {
    const days = streakDays === 1 ? 'One day' : `${capitalize(words(streakDays))} days`;
    moments.streak = moment('STREAK', 'point', 'talk', `${days} in a row. Don't break it. I've grown attached.`);
  }
  if (badges === 0) {
    moments.nobadges = moment('NO BADGES YET', 'rest', 'half', 'No badges yet. Everyone starts somewhere. Usually right here.');
  }
  return {
    moments,
    tour: ['arrive', 'streak', 'leaderboard', 'nobadges'].filter((key) => key in moments),
    idle: [
      moment('IDLE · TUNE', 'tune', 'focused', "Hold on, the leaderboard's flickering."),
      moment('IDLE · STRETCH', 'stretch', 'yawn', "Admiring your stats? Same. I'll stretch."),
      moment('IDLE · PEEK', 'peek', 'curious', 'Where did your cursor go?'),
    ],
  };
}

export const ACCOUNT_DELETED = moment('ACCOUNT DELETED', 'rest', 'static', 'Signal lost. It was nice knowing you, operator.');

export const ACCOUNT_SCRIPT: Script = {
  moments: {
    open: moment('MENU OPEN', 'wave', 'happy', "Account settings. Riveting. I'll be over here, being supportive."),
    profile: moment('PROFILE', 'point', 'talk', 'New photo? Bold. The leaderboard will notice.'),
    data: moment('DOWNLOAD MY DATA', 'rest', 'curious', 'All of you in one JSON file. Smaller than I expected. No offence.'),
    signout: moment('SIGN OUT', 'rest', 'half', "Leaving? I'll keep the static warm."),
    delete: moment('DELETE, STEP 1', 'rest', 'wide', "Delete everything? Even me? Read that list first. I'll wait."),
  },
  tour: ['open'],
  idle: [
    moment('IDLE · TUNE', 'tune', 'focused', 'Nothing to change? Bold of you.'),
    moment('IDLE · STRETCH', 'stretch', 'yawn', 'Settings make me sleepy.'),
    moment('IDLE · KNOB', 'knob', 'curious', "I'd change the channel, but you're on it."),
  ],
};

// Holding the card he has no free hands: only his face changes.
const held = (label: string, face: FaceName, line: string, act?: Moment['act']) => moment(label, 'rest', face, line, act);

export const SIGN_IN_SCRIPT: Script = {
  moments: {
    arrive: held('ARRIVE', 'happy', "Oh, you're back. I kept your seat warm. It's a TV seat, it's always warm."),
    password: held('TYPING PASSWORD', 'closed', "I'm not looking. I'm a screen, but I'm not looking."),
    busy: held('SIGNING IN', 'focused', 'Checking. No peeking at the server either.'),
    wrong: held('WRONG PASSWORD', 'wide', "That's not it. I'd help, but I'm legally a television."),
    exists: held('EMAIL ALREADY REGISTERED', 'wink', "That email's already one of us. Sign in right here."),
    forgot: held('FORGOT PASSWORD', 'talk', "Happens to the best of us. The server will mail you a link. I'll supervise."),
    provider: held('GITHUB OR GOOGLE', 'smile', "Off you go. I'll be right here when you get back."),
    failed: held('PROVIDER FAILED', 'curious', "That didn't go through. Not my fault, I'm just the TV. Try again?"),
    done: held('SIGNED IN', 'happy', "Welcome back, operator. The archive missed you. I didn't. Okay, a bit.", 'hop'),
  },
  tour: ['arrive'],
  idle: [
    held('IDLE · HANGING ON', 'half', "Take your time. I'm only holding up the whole page."),
    held('IDLE · PEEK', 'curious', 'Still there? My arms are getting tired.'),
  ],
};

export const SIGN_UP_SCRIPT: Script = {
  moments: {
    arrive: held('ARRIVE', 'talk', "A new operator. Fill in the form. I'll try not to get attached."),
    name: held('MISSING NAME', 'curious', "Every operator needs a name. Even I have one, and I'm a television."),
    password: held('TYPING PASSWORD', 'closed', "Pick something strong. I'm not looking. Mostly."),
    short: held('PASSWORD TOO SHORT', 'wide', "Eight characters, minimum. That one's shorter than my antenna."),
    exists: held('EMAIL ALREADY REGISTERED', 'wink', "You're already one of us. Sign in instead. I'll hold the door. Well, the frame."),
    busy: held('CREATING ACCOUNT', 'focused', 'Building your operator file. Please hold. I am, literally.'),
    done: held('ACCOUNT CREATED', 'happy', 'Welcome, operator. First case is easy. I said that last time too.', 'hop'),
  },
  tour: ['arrive'],
  idle: [
    held('IDLE · HANGING ON', 'half', "No rush. I'll just hang here."),
    held('IDLE · PEEK', 'curious', 'Still there? My arms are getting tired.'),
  ],
};
