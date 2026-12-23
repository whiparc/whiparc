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
  /** An idle line said once, then silent for the rest of the card's quiet spell. */
  once?: boolean;
}

export interface Script {
  moments: Record<string, Moment>;
  /** Moments a click on him steps through, those that are true on arrival. */
  tour: string[];
  idle: Moment[];
  /**
   * Lines for a long quiet spell, said once each on top of the idle round.
   * Only the console has them: a challenge stays silent for the first two minutes.
   */
  nudges?: Array<{ afterMs: number; moment: Moment }>;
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
      // While the verify strip is up.
      unverified: moment('UNVERIFIED', 'point', 'talk', "That strip up top? Your email isn't verified. I'm not judging. The strip is."),
      resending: moment('RESENDING', 'rest', 'focused', 'Resending. Check your inbox, then your spam. Then your other inbox.'),
      linkSent: moment('LINK SENT', 'wave', 'smile', 'Sent. You can ask again in a minute. Patience builds character. Allegedly.'),
      sendFailed: moment('SEND FAILED', 'rest', 'wide', "The mail didn't go. Not my fault, I'm just the TV. Try again?"),
      verified: moment('VERIFIED', 'stretch', 'happy', "Verified. The strip's gone and the whole Arena is yours.", 'jump'),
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
  unlock,
  opened,
}: {
  total: number;
  solved: number;
  /** The open case: its number as shown, and whether it is the pipeline fire. */
  next?: { num: string; onFire: boolean };
  /** Set while the unlock moment plays: how many cases are closed, and the one that opened. */
  unlock?: { openedNum: string; openedTitle: string };
  /** The case that opened and has not been solved yet: his idle lines are about it. */
  opened?: { num: string };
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
  if (unlock) {
    moments.closing = moment('CASE CLOSED', 'stretch', 'happy', `${capitalize(words(solved))} down. I felt that one in my antennae.`, 'jump');
    moments.unsealing = moment('UNSEALING', 'point', 'wide', 'Hear that? A seal breaking. Or my speaker. Probably the seal.');
    moments.ready = moment(
      `CASE ${unlock.openedNum} OPEN`,
      'point',
      'happy',
      `${sentence(unlock.openedTitle)} Trust me. Actually, don't. That's the case.`,
      'jump',
    );
  }
  if (next) {
    const fire = next.onFire ? " It's on fire. That's the title, not a warning. Mostly." : '';
    moments.next = moment('NEXT OPEN CASE', 'point', 'talk', `Case ${next.num} is next.${fire}`);
  }
  const idle = opened
    ? [
        moment('IDLE · POINT', 'point', 'talk', `Case ${opened.num} is open. It won't solve itself. I checked.`),
        moment('IDLE · TUNE', 'tune', 'focused', `Enjoying the moment? Good. Moment's over. Case ${opened.num}.`),
        moment(
          'IDLE · STRETCH',
          'stretch',
          'yawn',
          `${capitalize(words(solved))} down, ${words(total - solved)} to go. I'm counting. Loudly.`,
        ),
      ]
    : [
        moment('IDLE · PEEK', 'peek', 'curious', "Still scrolling? The cases don't solve themselves. I asked."),
        moment('IDLE · TUNE', 'tune', 'focused', "Hold on. The archive's signal is older than me."),
        moment('IDLE · STRETCH', 'stretch', 'yawn', 'Reading case files is tiring. For you, I mean.'),
      ];
  return {
    moments,
    tour: next ? ['arrive', 'next', 'progress'] : ['all', 'arrive'],
    idle,
  };
}

export function caseScript({
  num,
  title,
  onFire,
  hasConsole,
  preview = false,
}: {
  num: string;
  title: string;
  onFire: boolean;
  hasConsole: boolean;
  /** The signed-out preview: the brief is hidden and there is no console yet. */
  preview?: boolean;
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
  if (preview) {
    moments.preview = moment('PREVIEW', 'point', 'wink', "The juicy part is under the blur. Sign in and I'll wipe the screen.");
    return { moments: { preview: moments.preview, return: moments.return }, tour: ['preview'], idle: caseIdle() };
  }
  // The brief's running joke is about the looping pipeline only.
  if (onFire) moments.reading = moment('READING THE BRIEF', 'rest', 'smile', 'Builds, deploys, fails, repeats. Honestly, relatable.');
  if (hasConsole) {
    moments.enter = moment('ENTER THE CONSOLE', 'point', 'happy', "Big orange button, right down there. Can't miss it. People do.", 'jump');
  }
  return {
    moments,
    tour: ['arrive', 'reading', 'enter'].filter((key) => key in moments),
    idle: caseIdle(),
  };
}

function caseIdle(): Moment[] {
  return [
    moment('IDLE · TUNE', 'tune', 'focused', 'Take your time. The loop certainly is.'),
    moment('IDLE · KNOB', 'knob', 'curious', "I'd change the channel, but this is the only one."),
    moment('IDLE · STRETCH', 'stretch', 'yawn', 'Still reading? Same.'),
  ];
}

export function workspaceScript({ passed, total, failing }: { passed: number; total: number; failing?: string }): Script {
  const moments: Script['moments'] = {
    ready: moment('SANDBOX READY', 'wave', 'smile', "Sandbox is up. Nothing's on fire yet. Well, one thing."),
    // Run and the sandbox itself are not built yet, so nothing raises these two.
    running: moment('RUNNING', 'rest', 'focused', "Running. I'll pretend not to watch."),
    error: moment('SANDBOX ERROR', 'rest', 'static', 'The sandbox tripped over its own cables. Try it once more.'),
    passed: moment('ALL CHECKS PASSED', 'stretch', 'happy', "All green. I'm not crying, it's just static.", 'jump'),
    valPass: moment('VALIDATE PASSED', 'rest', 'curious', 'Looks right on paper. Paper has never been on call.'),
    // A failed Validate always gets a line, however many times it fails.
    valFail: moment('VALIDATE FAILED', 'rest', 'wide', 'Caught on paper, before it caught fire. Fix the red one and try again.'),
    valFailAgain: moment('FAILED AGAIN, SAME CHECK', 'rest', 'curious', "Same check, same red. The canvas won't fix itself. I've asked it nicely."),
    valFailMany: moment('3 OR MORE CHECKS FAILED', 'rest', 'wide', "That's a lot of red. Start at the top. I'll hold the extinguisher."),
    fixed: moment('FIXED AFTER A FAIL', 'wave', 'happy', 'Fixed. The second draft is always better. My first draft was a toaster.', 'hop'),
    replay: moment('REPLAY', 'rest', 'wink', 'Back for more? The points already left. I respect the dedication.'),
    // Free hosted time and the local CLI.
    used: moment('OUT OF TIME', 'rest', 'half', 'The hosted sandbox needs a nap. Your laptop, however, looks well rested.'),
    cli: moment('THREE STEPS', 'point', 'talk', 'Install, sign in, play. Even I could do it, and I have no fingers. Well, gloves.'),
    connected: moment('CONNECTED', 'wave', 'happy', 'Your machine is on the line. Same case, your electricity.'),
    local: moment('LOCAL MODE', 'rest', 'smile', 'Playing locally. I can still see you. I am a TV, after all.', 'hop'),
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
    // No bubble while he idles here, so the work area stays clear. After two
    // and four quiet minutes he says one line each, then goes silent again.
    idle: [moment('IDLE', 'tune', 'focused', ''), moment('IDLE', 'rest', 'half', ''), moment('IDLE', 'knob', 'curious', '')],
    nudges: [
      { afterMs: CONSOLE_NUDGE_MS[0], moment: moment('IDLE · NUDGE (2 MIN)', 'tune', 'focused', "Still thinking? Thinking is allowed. It doesn't use hosted time.") },
      { afterMs: CONSOLE_NUDGE_MS[1], moment: moment('IDLE · LOG (4 MIN)', 'point', 'talk', "The incident log has clues. I'm not saying which. I'm saying it has clues.") },
    ],
  };
}

/**
 * What he says once after seven quiet seconds on each hosted-time card, keyed by
 * the moment the card raises. The rest of the round stays silent.
 */
export const CONSOLE_CARD_IDLE: Record<string, Moment> = {
  used: { ...moment('IDLE · USED-UP CARD', 'knob', 'curious', "I'd lend you some hosted time, but I'm paid in static."), once: true },
  cli: { ...moment('IDLE · WAITING FOR MACHINE', 'tune', 'focused', 'Still waiting for your machine. Is it on? Is Docker on? Is anyone on?'), once: true },
  local: { ...moment('IDLE · LOCAL MODE', 'stretch', 'yawn', 'The CLI is free. So is my advice, which explains the price.'), once: true },
};

/** The console script for a moment: the card's one idle line first, then silent actions. */
export function withCardIdle(script: Script, momentKey: string | undefined): Script {
  const line = momentKey ? CONSOLE_CARD_IDLE[momentKey] : undefined;
  return line ? { ...script, idle: [line, ...script.idle.slice(1)] } : script;
}

/** Quiet time before each console nudge: two minutes, then four. */
export const CONSOLE_NUDGE_MS = [2 * 60 * 1000, 4 * 60 * 1000] as const;

export function profileScript({
  rank,
  percentile,
  streakDays,
  badges,
  dailyBonus,
  dailyDone,
}: {
  rank: number;
  /** As shown on the profile, for example "Top 8%". */
  percentile: string;
  streakDays: number;
  badges: number;
  /** The daily case bonus in points, when the profile shows the daily card. */
  dailyBonus?: number;
  /** Whether today's daily case is closed. Set on the profile, where the bonus cards sit. */
  dailyDone?: boolean;
}): Script {
  const moments: Script['moments'] = {
    arrive: moment('ARRIVE', 'wave', 'happy', rank === 0 ? 'No rank yet. Close a case and I\u2019ll start counting.' : `Rank ${rank}. ${percentile.replaceAll('%', ' percent')}. I'd clap, but the gloves muffle it.`),
    leaderboard: moment('LEADERBOARD', 'rest', 'curious', rank === 0 ? 'You are not on the board yet.' : `That's you at ${rank}. The view's better from the top, I hear.`),
    rankup: moment('RANK UP', 'stretch', 'happy', "Look at you climbing. Someone's showing off.", 'jump'),
  };
  if (streakDays > 0) {
    const days = streakDays === 1 ? 'One day' : `${capitalize(words(streakDays))} days`;
    moments.streak = moment('STREAK', 'point', 'talk', `${days} in a row. Don't break it. I've grown attached.`);
  }
  if (dailyBonus) {
    moments.daily = moment(
      'DAILY BONUS',
      'point',
      'talk',
      `${capitalize(words(dailyBonus))} extra points for showing up. That's more than I get for showing up.`,
    );
  }
  if (badges === 0) {
    moments.nobadges = moment('NO BADGES YET', 'rest', 'half', 'No badges yet. Everyone starts somewhere. Usually right here.');
  }
  // With the bonus cards on the page his idle lines are about them. The streak
  // lines only fit while today's case is still open.
  const idle =
    dailyDone === undefined
      ? [
          moment('IDLE · TUNE', 'tune', 'focused', "Hold on, the leaderboard's flickering."),
          moment('IDLE · STRETCH', 'stretch', 'yawn', "Admiring your stats? Same. I'll stretch."),
          moment('IDLE · PEEK', 'peek', 'curious', 'Where did your cursor go?'),
        ]
      : dailyDone
        ? [moment('IDLE · PEEK', 'peek', 'curious', "Admiring the flame? It's warmer if you solve something.")]
        : [
            moment(
              'IDLE · TUNE',
              'tune',
              'focused',
              `${streakDays > 0 ? capitalize(words(streakDays)) : 'Your'} ${streakDays === 1 ? 'day' : 'days'}. I'd hate for anything to happen to it. Just saying.`,
            ),
            moment('IDLE · STRETCH', 'stretch', 'yawn', "Today's case is still open. It's very patient. Unlike your streak."),
          ];
  return {
    moments,
    tour: ['arrive', 'streak', 'daily', 'leaderboard', 'nobadges'].filter((key) => key in moments),
    idle,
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

/**
 * The error screen: one line for what went wrong, and two for waiting. `after`
 * is what he says once the player has pressed the way back in.
 */
export function errorScript(
  label: string,
  line: string,
  options: { face?: 'curious' | 'half'; after?: { label: string; line: string } } = {},
): Script {
  const moments: Script['moments'] = { arrive: held(label, options.face ?? 'curious', line) };
  if (options.after) moments.tried = held(options.after.label, 'happy', options.after.line);
  return {
    moments,
    tour: ['arrive'],
    idle: [
      held('IDLE · HANGING ON', 'half', "I'll wait. I'm good at waiting. I'm a TV."),
      held('IDLE · PEEK', 'curious', 'Still here? The buttons are right below me.'),
    ],
  };
}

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

// The password, verify-email and invite pages, each from its own board. He
// holds the card there too. `tour` is filled in by HoldArcie with whatever the
// page is showing.

export const FORGOT_SCRIPT: Script = {
  moments: {
    arrive: held('ARRIVE', 'talk', 'Forgot it? Happens. I forget things too. Mostly on purpose.'),
    empty: held('NO EMAIL', 'wide', "That's a blank. I can't mail a blank. I've tried."),
    sending: held('SENDING', 'focused', "Dispatching. The mail room is me. I'm fast."),
    failed: held('SEND FAILED', 'curious', 'The server tripped. Not on you. Try again?'),
    sent: held('LINK SENT', 'happy', 'Sent. Check your inbox. The link melts in an hour, so no dawdling.', 'hop'),
  },
  tour: ['arrive'],
  idle: [
    held('IDLE · HANGING ON', 'half', "Take your time. I'm only holding up the whole page."),
    held('IDLE · PEEK', 'curious', "Still there? The link won't send itself. I checked."),
  ],
};

export const RESET_SCRIPT: Script = {
  moments: {
    checking: held('CHECKING LINK', 'focused', 'Checking the link. No peeking at the server.'),
    arrive: held('ARRIVE', 'talk', 'New password. Make it longer than my antenna and harder to guess than my age.'),
    set: held('SET A PASSWORD', 'smile', "GitHub or Google only so far. A password is a spare key. I'd take it."),
    short: held('TOO SHORT', 'wide', "Eight characters, minimum. That one's shorter than my antenna."),
    mismatch: held("DON'T MATCH", 'curious', "Those two don't match. I'm great at spotting differences. On screens."),
    failed: held('SAVE FAILED', 'half', 'The server said no. Not to you personally. Try again?'),
    saving: held('SAVING', 'focused', "Saving. Then you're in. No second sign-in, I arranged it.", 'hop'),
    expired: held('LINK EXPIRED', 'wide', "This link's expired. Links are like milk. Ask for a fresh one."),
  },
  tour: ['arrive'],
  idle: [
    held('IDLE · HANGING ON', 'half', "No rush. I'll just hang here."),
    held('IDLE · PEEK', 'curious', 'Still typing? I can wait. I have no legs to tire. Well, I do.'),
  ],
};

export const VERIFY_SCRIPT: Script = {
  moments: {
    verifying: held('VERIFYING', 'focused', "Checking your link. Hold still. Well, I'm the one holding."),
    verified: held('VERIFIED', 'happy', 'Verified. The whole Arena is yours. Try not to break it.', 'hop'),
    already: held('ALREADY VERIFIED', 'wink', 'Already done. You verified twice. Overachiever.'),
    failed: held('LINK FAILED', 'curious', "That link's gone stale. I can get you a fresh one."),
    resending: held('SENDING', 'focused', 'Sending a fresh one. The old link had a short life. Like my last remote.'),
    resent: held('LINK SENT', 'smile', "Sent. Click the newest link, not the stale one. I'm judging."),
    signedOut: held('SIGNED OUT', 'talk', 'Sign in first, then you can get a new link. Rules. Not mine.'),
    noLink: held('NO LINK', 'curious', 'No link here. The link lives in your inbox. Go fetch.'),
  },
  tour: ['verifying'],
  idle: [
    held('IDLE · HANGING ON', 'half', "Take your time. I'm only holding up the whole page."),
    held('IDLE · PEEK', 'curious', 'Still there? My arms are getting tired.'),
  ],
};

export const INVITE_SCRIPT: Script = {
  moments: {
    loading: held('LOADING', 'focused', 'Fetching the invite. Somebody likes you. Statistically.'),
    arrive: held('ARRIVE', 'smile', "Someone wants you on their team. Rare. I'd take it."),
    other: held('WRONG ACCOUNT', 'wink', 'Wrong account. Happens to everyone with two inboxes. So, everyone.'),
    joining: held('JOINING', 'focused', "Signing you in to the team. I've already told everyone. I tell everyone everything."),
    joined: held('JOINED', 'happy', "You're in. New team, same TV. Me.", 'hop'),
    expired: held('EXPIRED', 'wide', 'Expired. Invites have a shelf life. Ask the admin for a fresh one.'),
    used: held('ALREADY USED', 'curious', 'Already used. Maybe by you. Sign in and check.'),
    notFound: held('NOT FOUND', 'half', "That invite doesn't exist. I looked everywhere. Even in the static."),
    noLink: held('NO LINK', 'talk', 'No link, no invite. Open the one from your email.'),
    failed: held('FAILED', 'wide', "That didn't take. Not my fault, I'm just the TV. Try again later?"),
  },
  tour: ['loading'],
  idle: [
    held('IDLE · HANGING ON', 'half', 'No rush. The team can wait. Probably.'),
    held('IDLE · PEEK', 'curious', 'Still deciding? I already picked for you. Join.'),
  ],
};

export const EMAIL_CHANGE_SCRIPT: Script = {
  moments: {
    confirming: held('CONFIRMING', 'focused', 'Swapping your email over. Paperwork. I love paperwork.'),
    updated: held('UPDATED', 'happy', 'New email, same you. I updated my contacts. I have one contact.', 'hop'),
    updatedPlain: held('UPDATED', 'smile', 'Done. Fresh address on file. Sign in with the new one from now on.'),
    failed: held('LINK FAILED', 'wide', "That link's expired. Ask for the change again from your account."),
    noToken: held('NO TOKEN', 'curious', 'This link is missing its token. Open the one from your new inbox.'),
  },
  tour: ['confirming'],
  idle: [
    held('IDLE · HANGING ON', 'half', "Take your time. Emails don't change themselves. Well, this one does."),
    held('IDLE · PEEK', 'curious', 'Still there? I could do this all day. I literally do.'),
  ],
};

/** Pick your handle, and change it from the profile. */
export const HANDLE_SCRIPT: Script = {
  moments: {
    pick: moment('NEW HANDLER', 'point', 'talk', "Pick a name for the leaderboard. Not your real one. I've seen your real one.", 'jump'),
    bad: moment('THAT WON\'T WORK', 'rest', 'wide', "Letters, digits, underscores. Start with a letter. I didn't make the rules. I just enjoy them."),
    taken: moment('TAKEN', 'rest', 'wink', 'Someone got there first. Be original. I was.'),
    saved: moment('HANDLE SAVED', 'stretch', 'happy', 'Lovely. Now go earn some points so it looks less lonely up there.', 'hop'),
  },
  tour: ['pick'],
  idle: [
    moment('IDLE · TUNE', 'tune', 'focused', 'Take your time. Names are forever. Well, until you change them.'),
    moment('IDLE · PEEK', 'peek', 'curious', "Nobody asked me what I wanted to be called either. Arcie. Fine."),
    moment('IDLE · STRETCH', 'stretch', 'yawn', 'Typing is optional. Waiting, apparently, is not.'),
  ],
};

/** The handle changes made from the profile. */
export const HANDLE_CHANGE_MOMENTS: Script['moments'] = {
  change: moment('IDENTITY CRISIS?', 'rest', 'curious', "New handle, same handler. I'll update my files."),
  updated: moment('UPDATED', 'wave', 'happy', "Done. I'll pretend I always called you that.", 'hop'),
};

/** The Plans page. */
export const PLANS_SCRIPT: Script = {
  moments: {
    main: moment('PLANS', 'rest', 'smile', 'Prices are still being argued about. I suggested free forever. Nobody laughed.'),
    pro: moment('PRO', 'wave', 'happy', 'Ah, a patron of the arts. The art is infrastructure. Sorry.'),
  },
  tour: ['main'],
  idle: [
    moment('IDLE · TUNE', 'tune', 'focused', "Comparing tables? I'm a TV. I've seen every infomercial."),
    moment('IDLE · PEEK', 'peek', 'curious', "Free is a perfectly fine plan. I'm on it. Look at me."),
    moment('IDLE · KNOB', 'knob', 'curious', "Yearly saves money, I'm told. I wouldn't know. I'm paid in static."),
  ],
};

/** The CLI install page. His lines come from the "Arcie - missing lines" board. */
export const CLI_SCRIPT: Script = {
  moments: {
    arrive: moment('FOUR STEPS', 'point', 'talk', 'Four steps and the sandbox moves into your computer. It pays no rent.'),
    os: moment('SYSTEM SWITCHED', 'rest', 'curious', 'Different computer, same four steps. I like consistency.'),
    copied: moment('COPIED', 'wave', 'smile', 'Copied. Paste it somewhere sensible. A terminal, ideally.'),
    noDocker: moment('NO DOCKER FOUND', 'rest', 'wide', "No Docker, no sandbox. It's not personal. It's containers."),
    code: moment('CONFIRM THE CODE', 'talk', 'talk', 'Check the code in your terminal matches this one. Trust, but verify.'),
    paired: moment('PAIRED', 'stretch', 'happy', 'Paired. Your machine and I are now on speaking terms.', 'hop'),
    denied: moment('NOT PAIRED', 'rest', 'curious', "Not you? Then nobody gets in. I'm a very strict TV."),
    expired: moment('CODE EXPIRED', 'rest', 'half', 'That code went stale. Codes do. Run whiparc arena login again.'),
  },
  tour: ['arrive'],
  idle: [
    moment('IDLE · TUNE', 'tune', 'focused', 'Still here? The terminal is the black window. Usually.'),
    moment('IDLE · STRETCH', 'stretch', 'yawn', 'Installing things is scary. I was installed once. Look how I turned out.'),
  ],
};

/** Checkout, Manage billing and the Team waitlist. `quiet` is for the states his board gives no line. */
export const BILLING_SCRIPT: Script = {
  moments: {
    pick: moment('PLAN PICKED', 'point', 'talk', 'Monthly or yearly. Commitment is a big step. For both of us.'),
    pay: moment('PAYMENT DETAILS', 'rest', 'closed', "I'll look away while you type. I'm very good at looking away."),
    processing: moment('PROCESSING', 'rest', 'focused', "Talking to the bank. Banks are slow. I'm being polite about it."),
    done: moment('PAID', 'stretch', 'happy', 'Welcome to Pro. Every case, in the browser. Your laptop fan says thanks.', 'jump'),
    declined: moment('DECLINED', 'rest', 'curious', "That didn't go through, and nothing was charged. Another card, or try again later."),
    active: moment('MANAGE BILLING', 'wave', 'smile', 'Here is your plan. No surprises. I checked twice.'),
    confirm: moment('CANCEL, STEP 1', 'rest', 'wide', 'Leaving Pro? Your cases and points stay. Only the hosted time goes.'),
    cancelled: moment('CANCELLED', 'rest', 'half', "Done. Pro stays until the end of this period. I'll pretend I'm not hurt."),
    resumed: moment('STAYING', 'wave', 'happy', "You stayed. I knew you would. I didn't. But I hoped.", 'hop'),
    form: moment('WAITLIST', 'talk', 'talk', "Team plans aren't open yet. Leave your email and you'll hear first."),
    bad: moment('THAT EMAIL', 'rest', 'wide', "That's not an email. I'd know. I've read a lot of them."),
    joined: moment('ON THE WAITLIST', 'wave', 'happy', "You're on the list. It's a short list. You're near the top.", 'hop'),
    quiet: moment('QUIET', 'rest', 'smile', ''),
  },
  tour: ['pick'],
  idle: [
    moment('IDLE · TUNE', 'tune', 'focused', 'Reading the small print? Good. Somebody should.'),
    moment('IDLE · KNOB', 'knob', 'curious', 'No rush. Money decisions deserve a slow think.'),
  ],
};
