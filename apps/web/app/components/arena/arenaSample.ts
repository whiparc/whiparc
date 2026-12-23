// SAMPLE DATA for the six Arena game screens (console results, pick your
// handle, hosted time, plans, daily and streak bonuses, case unlocked).
//
// Everything in this file is dummy data taken from the "Whiparc Arena" design
// canvas. It is the ONE place to swap for real API calls once the backend has
// them. What is real today is GET and PATCH /api/arena/me (see arenaApi.ts) and
// the case statuses of GET /api/arena/cases; the rest has no endpoint yet:
//
//   SAMPLE_RUN / SAMPLE_CHECKS   run stages, attempts and Validate results
//                                (a results_json + a stage message on the run socket)
//   HOSTED                       hosted minutes left (needs GET /api/arena/me to carry it)
//   LOCAL_PLAY                   `whiparc arena play`, which is plan step 7 and not built
//   SOLVE_SAMPLE                 season total and rank after a solve
//   BONUS / DAILY_CASE / STREAK  daily case, streak bonus and the points log
//   PLAN_PLACEHOLDERS            every price, hour and hint count on the Plans page
//
// Nothing here imports values from arenaData.ts, so arenaData can import it.

import { API_URL } from './arenaClient';
import type { CaseWorkspace } from './arenaData';

/* ------------------------------------------------------------------ points */

export const BONUS = {
  /** Points for closing a Hard case. Paid once per case. */
  solveHard: 500,
  /** Daily case bonus, once a day on a passing Run. */
  daily: 50,
  /** Bonus when the streak reaches one of `streakMilestones`. */
  streak: 100,
  streakMilestones: [7, 14, 30],
} as const;

/** The next streak milestone above `days`, or undefined past the last one. */
export function nextMilestone(days: number): number | undefined {
  return BONUS.streakMilestones.find((m) => m > days);
}

/* --------------------------------------------------------------------- run */

export type StageId = 'queued' | 'plan' | 'apply' | 'live';

export interface StageDef {
  id: StageId;
  label: string;
  detail: string;
}

/** The four stages a Run goes through. The socket does not send them yet. */
export const RUN_STAGES: StageDef[] = [
  { id: 'queued', label: 'QUEUED', detail: 'Run {n} of {cap} today' },
  { id: 'plan', label: 'PLAN', detail: '7 to add, 0 to change' },
  { id: 'apply', label: 'APPLY', detail: '5 of 7 resources' },
  { id: 'live', label: 'LIVE CHECKS', detail: '1 check after apply' },
];

/** Terminal lines shown while a Run is applying. */
export const RUN_LOG = [
  '[run] terraform apply -auto-approve',
  '[run] aws_vpc.main: Creation complete (vpc-0a1b2c3)',
  '[run] aws_security_group.app: Creation complete',
  '[run] aws_ecs_cluster.staging: Creation complete',
  '[run] aws_ecs_service.app: Still creating... [40s elapsed]',
];

/** The log of a Run that could not start. */
export const RUN_START_FAILED_LOG = [
  '[run] starting sandbox for attempt',
  '[run] sandbox did not start. Nothing was applied.',
  '[run] request id 7F3A-21C9',
];

/** How long the sample Run takes before it finishes, in milliseconds. */
export const SAMPLE_RUN_MS = 3800;
/** What the sample run reports as its duration, by outcome. */
export const SAMPLE_RUN_DURATION = { fail: '3 M 41 S', pass: '3 M 12 S', startFailed: '0 M 22 S' } as const;

export type CheckKind = 'GRAPH' | 'POLICY' | 'LIVE AWS';

export interface CheckDef {
  id: string;
  label: string;
  kind: CheckKind;
  /** A live check waits for Run; a static one is answered by Validate. */
  live: boolean;
  passDetail: string;
  failDetail: string;
  /** Shown before a Run has checked it. */
  pendingDetail: string;
}

/** Case File 07's checks, in the order they are drawn. */
export const SAMPLE_CHECKS: CheckDef[] = [
  {
    id: 'vpc',
    label: 'VPC and subnets are present and linked',
    kind: 'GRAPH',
    live: false,
    passDetail: 'vpc-main links 2 subnets in 2 zones',
    failDetail: 'vpc-main links 0 subnets',
    pendingDetail: 'Checked by Validate',
  },
  {
    id: 'sg',
    label: 'Security group blocks 0.0.0.0/0 on SSH',
    kind: 'POLICY',
    live: false,
    passDetail: 'aws_security_group.app: port 22 open to 10.0.0.0/16 only',
    failDetail: 'aws_security_group.app rule 2 allows 0.0.0.0/0 on port 22',
    pendingDetail: 'Checked by Validate',
  },
  {
    id: 'ecs',
    label: 'ECS service reports 2/2 healthy tasks',
    kind: 'LIVE AWS',
    live: true,
    passDetail: '2/2 tasks healthy after 48 s',
    failDetail: '0/2 tasks healthy. Target group checks /health; the container answers on /healthz',
    pendingDetail: 'Checked on Run, against the live sandbox',
  },
];

/**
 * Which attempt fails, by attempt number (1-based). The first Validate trips the
 * security group rule and the first Run trips the ECS health check, so every
 * state in the design can be reached. Swap for the server's results_json.
 */
export const SAMPLE_ATTEMPTS = {
  /** The design's failed-Validate board: fails twice on the same rule, then passes. */
  validateFailsOn: [1, 2],
  runFailsOn: [1],
  /** A Run that "does not start", reached with ?run=error on the console URL. */
  runStartFailsOn: [] as number[],
};

/** What the canvas says about the security group while Validate flags it. */
export const SG_FLAG = {
  resource: 'Security group',
  status: '0.0.0.0/0 ON 22',
  text: 'rule 2 lets the whole internet in on SSH. Edit the rule on the canvas, then Validate again.',
};

/** What a replay of a closed case says. */
export const SAMPLE_CLOSED_ON = { date: 'Dec 18', points: 500 };

/** Season total, and rank before and after the sample solve. */
export const SOLVE_SAMPLE = { seasonBefore: 1740, seasonAfter: 2240, rankBefore: 184, rankAfter: 161 };

/** A sample case 07 attempt number the stage strip counts from. */
export const SAMPLE_RUNS_TODAY_CAP = 3;

/* ------------------------------------------------------------------ hosted */

export const HOSTED = {
  /** The free plan's hosted allowance, in minutes (about 2 hours). */
  capMinutes: 120,
  /** Sample minutes left on arrival. Override with ?hosted=<minutes> on the console URL. */
  sampleMinutesLeft: 108,
  /** The toast fires once when the time left falls to this. */
  warnAtMinutes: 10,
  /** Above this the meter is green, below it amber, at zero red. */
  amberBelowMinutes: 30,
  /** What one sample hosted Run costs, in minutes. */
  sampleRunCostMinutes: 12,
  /** Case Files the free plan runs in the browser. */
  freeCaseNums: [1, 2],
};

export const LOCAL_PLAY = {
  /** `whiparc arena play` is plan step 7 and is not built. The name is a proposal. */
  command: (num: string) => `whiparc arena play ${num}`,
  login: 'whiparc arena login',
  machine: 'dev-laptop',
  /** The prototype connects about four seconds after the screen opens. */
  connectAfterMs: 4000,
};

/** A minimal console for Case File 02, whose content is not in the design. */
export const CASE_02_WORKSPACE: CaseWorkspace = {
  session: 'SANDBOX 0512 · FREE PLAN',
  scenario: '',
  criteria: [],
  incidentLog: [],
  resources: [],
  terraform: [],
  output: [],
  sandbox: { status: 'READY', resources: 4, region: 'LOCALSTACK US-EAST-1', cost: '$0.00 (SIMULATED)' },
  placeholder: true,
};

/* ----------------------------------------------------------------- bonuses */

export const DAILY_CASE = {
  caseNum: 6,
  category: 'CI/CD',
  difficulty: 'MEDIUM',
  casePoints: 250,
  resetsIn: '06:42:11',
};

export const STREAK = {
  current: 12,
  best: 21,
  /** Monday to Sunday; true when something counted that day. Today is the last and glows. */
  week: [true, true, true, true, true, true, true] as boolean[],
  weekLabels: ['M', 'T', 'W', 'T', 'F', 'S', 'S'],
  /** Today ends at this local time (midnight UTC), sample. */
  endsAt: '05:30',
};

export type PointsKind = 'daily' | 'solve' | 'streak';

export interface PointsEntry {
  when: string;
  text: string;
  kind: PointsKind;
  points: number;
}

/** Recent points log. Needs arena_points rows with kind daily and streak. */
export const POINTS_LOG: PointsEntry[] = [
  { when: 'Dec 11', text: 'Daily case bonus · Case File No. 02', kind: 'daily', points: 50 },
  { when: 'Dec 13', text: 'Closed Case File No. 05', kind: 'solve', points: 250 },
  { when: 'Dec 14', text: '7-day streak bonus', kind: 'streak', points: 100 },
];

/** Entries a sample daily bonus adds on top of POINTS_LOG. */
export const DAILY_TODAY_ENTRIES: PointsEntry[] = [
  { when: 'Today', text: 'Closed Case File No. 06', kind: 'solve', points: 250 },
  { when: 'Today', text: 'Daily case bonus · Case File No. 06', kind: 'daily', points: 50 },
];

export interface BonusLeader {
  rank: number;
  name: string;
  streak: number;
  solved: number;
  points: number;
  /** Flame is amber when the streak is alive today, dim when it is not. */
  alive: boolean;
}

export const BONUS_LEADERS: BonusLeader[] = [
  { rank: 1, name: 'ElenaOps', streak: 41, solved: 15, points: 6120, alive: true },
  { rank: 2, name: 'kube_whisperer', streak: 29, solved: 15, points: 5890, alive: true },
  { rank: 3, name: 'terraform_tom', streak: 33, solved: 14, points: 5410, alive: false },
  { rank: 4, name: 'netsplit', streak: 18, solved: 14, points: 5100, alive: true },
  { rank: 5, name: 'ansible_annie', streak: 22, solved: 13, points: 4870, alive: true },
];

/** Your points today, shown on your row. */
export const TODAY_GAIN = 300;
/** Your all-time total, for the ALL TIME switch, and the all-time leaders. */
export const ALL_TIME_POINTS = 2340;

/**
 * The profile's daily-case states. ?daily=done on /arena/profile shows the
 * "bonus earned" state: toast, DONE TODAY card, streak 13 and the two points
 * log lines for today. Nothing else sets it until the server reports dailies.
 */
export const DAILY_DONE_STREAK = 13;

/* ------------------------------------------------------------------- plans */

/** Every price, hour count and hint count on the Plans page is a placeholder. */
export const PLAN_PLACEHOLDERS = {
  price: '[PRICE]',
  saving: '[SAVING]',
  hours: '[HOURS]',
  hints: '[HINTS]',
  seats: '[SEATS]',
  localPrices: '[LOCAL PRICES]',
};

export type Billing = 'monthly' | 'yearly';

/* --------------------------------------------------------------- CLI page */

/**
 * The CLI install page (/arena/cli). Every command, package name, link and
 * version is a placeholder until the CLI ships, and the pairing is a sample:
 * nothing here calls an endpoint. Swap points:
 *   - `os[*].command`, `alt` and `altPlaceholder`: the real install commands and download links.
 *   - `version` and `minVersion`: the released version and the first one that knows `arena play`.
 *   - `pairing`: GET /api/cli/pair for the waiting code, POST /api/cli/device-code/approve and /deny.
 *   - `handle` is the player's handle as `whiparc arena login` reports it.
 * The page opens in a state with ?pair=wait|code|paired|denied|expired and ?os=mac|win|linux.
 */
export type CliOs = 'mac' | 'win' | 'linux';

export interface CliOsCopy {
  name: string;
  /** What has to be running first. */
  requires: string;
  command: string;
  /** The link under the command, and where it goes. */
  alt: string;
  altHref: string;
}

/** The CLI's installers, served by the API, which redirects to the newest CLI release. */
const DOWNLOADS = `${API_URL}/downloads`;

/** What the install page says about the CLI. The pairing values are sample ones. */
export const CLI_INSTALL = {
  os: {
    mac: {
      name: 'macOS',
      requires: 'Docker Desktop running · Apple silicon or Intel.',
      command: `curl -fsSL ${DOWNLOADS}/install.sh | sh`,
      alt: 'Or download the macOS installer',
      altHref: `${DOWNLOADS}/whiparc-macos.pkg`,
    },
    win: {
      name: 'Windows',
      requires: 'Docker Desktop running, with WSL 2 · Windows 10 or 11, 64-bit.',
      command: 'winget install Whiparc.CLI',
      alt: 'Or download the Windows installer',
      altHref: `${DOWNLOADS}/whiparc-setup-windows-amd64.exe`,
    },
    linux: {
      name: 'Linux',
      requires: 'Docker Engine running · x86_64.',
      command: `curl -fsSL ${DOWNLOADS}/install.sh | sh`,
      alt: 'Or get the .deb or .rpm package',
      // Package file names carry the version, so this is the release page. The
      // install page swaps in the newest release once it knows it.
      altHref: 'https://github.com/whiparc/whiparc/releases/tag/cli-latest',
    },
  } satisfies Record<CliOs, CliOsCopy>,
  versionCommand: 'whiparc --version',
  repo: 'https://github.com/whiparc/whiparc',
  docs: '/docs',
  /** The newest release without `whiparc arena`: play needs a later one. */
  lastWithoutArena: '0.1.12',
  /** The case the "Play a case" step uses as its example. */
  exampleCase: '02',
  pairing: {
    code: 'WQ7K-4M2P',
    machine: 'DEV-LAPTOP',
    machineOs: 'macOS',
    handle: 'night_owl',
    /** Codes last this long, the same as the sign-in timeout elsewhere. */
    expiresInS: 600,
  },
  /** How long the "COPIED TO CLIPBOARD" toast stays. */
  toastMs: 1800,
};

/* ---------------------------------------------------------------- billing */

/**
 * Checkout, Manage billing and the Team waitlist (/arena/billing...). There is
 * no payment provider and no billing backend: every price, tax line, date,
 * receipt number and card detail is a placeholder, and nothing is charged or
 * saved on a server. Swap points:
 *   - `BILLING`: GET /api/billing/plans (prices for the visitor's country),
 *     GET /api/billing/subscription and /receipts.
 *   - the Pay button: POST /api/billing/checkout (a provider session). Pro must switch on only from
 *     the provider's webhook, then GET /api/arena/me shows plan pro.
 *   - Cancel and Keep Pro: POST /api/billing/cancel (at period end) and /resume.
 *   - the waitlist: POST /api/waitlist {email, team_size, uses[], note}, 200 already_joined for a repeat
 *     (until then the joined emails live in this browser's localStorage).
 * States are reached with query switches, listed in billingLogic.ts.
 */
export const BILLING = {
  ...PLAN_PLACEHOLDERS,
  provider: '[PAYMENT PROVIDER]',
  providerMessage: '[PROVIDER MESSAGE]',
  country: '[COUNTRY]',
  tax: '[TAX]',
  total: '[TOTAL]',
  date: '[DATE]',
  startDate: '[START DATE]',
  endDate: '[END DATE]',
  receiptNo: '[RECEIPT NO.]',
  cardBrand: '[CARD BRAND]',
  brand: '[BRAND]',
  last4: '[LAST 4]',
  expires: '[MM/YY]',
  terms: '[TERMS]',
  refundPolicy: '[REFUND POLICY]',
  accountEmail: '[YOUR ACCOUNT EMAIL]',
  used: '[USED]',
  /** How much of the hosted time the usage bar shows as used, in percent. */
  usedPercent: 38,
  receipts: 3,
  /** The prototype's "Confirming payment" card stays this long. */
  processingMs: 2200,
  /** The case "Back to Case File 02" returns to, after a paywall visit. */
  fromCase: 2,
};

export type BillingCycle = 'monthly' | 'yearly';

export const WAITLIST = {
  sizes: ['2 to 5', '6 to 20', '21 to 100', 'More than 100'],
  uses: ['Hiring assessments', 'Team training', 'Private cases', 'Something else'],
  /** Where a joined email is kept until POST /api/waitlist exists. */
  storageKey: 'whiparc-sample-waitlist',
};

/* ======================================================================== */
/* The five growth screens (community cases, Arcie hints, CLI solves,       */
/* emails, signed-in devices). No endpoint exists for any of them yet.      */
/* Words in [BRACKETS] are choices that have not been made.                 */
/*                                                                          */
/*   COMMUNITY_*    submissions, private uploads, checks test, review queue */
/*   HINT_*         POST /api/arena/attempts/{id}/hints                     */
/*   CLI_BOARD_*    `whiparc arena submit` and the board query              */
/*   EMAIL_*        preferences, unsubscribe tokens and the sender job      */
/*   SESSIONS       a sessions table, list, sign out one and all others     */
/* ======================================================================== */

/* --------------------------------------------------------- community cases */

export type CommunityDifficulty = 'EASY' | 'MEDIUM' | 'HARD';

export const COMMUNITY_DIFFICULTIES: Array<{ id: CommunityDifficulty; label: string; points: number }> = [
  { id: 'EASY', label: 'Easy', points: 100 },
  { id: 'MEDIUM', label: 'Medium', points: 250 },
  { id: 'HARD', label: 'Hard', points: 500 },
];

export const COMMUNITY_CATEGORIES: Array<{ id: string; label: string }> = [
  { id: 'CI/CD', label: 'CI/CD' },
  { id: 'IAC', label: 'IaC' },
  { id: 'NETWORK', label: 'Network' },
  { id: 'K8S', label: 'K8s' },
  { id: 'SECURITY', label: 'Security' },
];

/** The handle shown when the profile has none to give (signed out, or no API). */
export const COMMUNITY_HANDLE = 'night_owl';

export interface CommunityCase {
  slug: string;
  title: string;
  difficulty: CommunityDifficulty;
  author: string;
}

export const COMMUNITY_CASES: CommunityCase[] = [
  { slug: 'terraform-says-no', title: 'Terraform Says No', difficulty: 'EASY', author: 'night_owl' },
  { slug: 'ten-thousand-lambdas', title: 'Ten Thousand Lambdas', difficulty: 'HARD', author: 'kube_whisperer' },
  { slug: 'the-orphaned-volume', title: 'The Orphaned Volume', difficulty: 'MEDIUM', author: 'homelab_hana' },
];

export const COMMUNITY_DRAFT = {
  title: 'The Cache That Never Clears',
  hook: 'Prices updated a week ago. Customers disagree.',
  story:
    'At 02:14 the status page went green and stayed green. Users in three countries still got last week’s prices. The CDN swears it has nothing to do with it. The bucket swears it was updated. Somebody is lying, and it isn’t the users.',
  category: 'NETWORK',
  difficulty: 'MEDIUM' as CommunityDifficulty,
  savedAt: '18:41',
  sentAt: 'SENT DEC 21 · 18:42',
  license: '[LICENSE]',
  reviewDays: '[DAYS]',
};

export type SeedId = 'blank' | 'project' | 'file';

export const COMMUNITY_SEEDS: Array<{ id: SeedId; title: string; note: string; review: string }> = [
  { id: 'blank', title: 'Start from a blank canvas', note: 'Draw the broken design from scratch.', review: 'Drawn from a blank canvas' },
  {
    id: 'project',
    title: 'Copy one of my workspace projects',
    note: 'cdn-staging · 4 resources · edited Dec 19',
    review: 'Copied from cdn-staging, 4 resources',
  },
  { id: 'file', title: 'Upload a canvas file', note: 'A .json exported from the workspace.', review: 'Uploaded canvas file' },
];

export const COMMUNITY_SEED_PREVIEW = {
  nodes: [
    { label: 'CDN', icon: 'M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18M3 12a9 9 0 1018 0 9 9 0 10-18 0' },
    { label: 'BUCKET', icon: 'M4 7h16l-2 13H6zM4 7l2-3h12l2 3' },
    { label: 'FUNCTION', icon: 'M8 4c-2 0-2 2-2 4s-1 4-3 4c2 0 3 2 3 4s0 4 2 4M16 4c2 0 2 2 2 4s1 4 3 4c-2 0-3 2-3 4s0 4-2 4' },
    { label: 'DNS', icon: 'M4 6h16M4 12h16M4 18h16' },
  ],
  note: 'COPIED FROM cdn-staging · 4 RESOURCES · CACHE TTL ON THE CDN SET TO 7 DAYS',
};

export const COMMUNITY_FILES = [
  { label: 'CHECKS FILE', note: 'checks.yaml · 3 checks: GRAPH, POLICY, LIVE AWS', name: 'checks.yaml', accept: '.yaml,.yml' },
  { label: 'REFERENCE SOLUTION', note: 'solution.json · the fixed canvas', name: 'solution.json', accept: '.json' },
  { label: 'HINT GUIDE · OPTIONAL', note: 'hints.md · what Arcie may say at each hint level', name: 'hints.md', accept: '.md' },
];

export interface CheckTestRow {
  ok: boolean;
  title: string;
  detail: string;
}

export const COMMUNITY_TEST: Record<'pass' | 'fail', CheckTestRow[]> = {
  pass: [
    { ok: true, title: 'Seed fails 2 of 3 checks', detail: 'As it should. POLICY and LIVE AWS fail; GRAPH passes.' },
    { ok: true, title: 'Solution passes 3 of 3 checks', detail: 'Ran in a sandbox in 2 m 48 s.' },
  ],
  fail: [
    {
      ok: false,
      title: 'The seed passes all 3 checks',
      detail: 'Nothing is broken, so players would close it without doing anything. Break something in the seed and test again.',
    },
  ],
};

export const COMMUNITY_TEST_SUMMARY = 'Seed fails 2 of 3 · solution passes 3 of 3';

export type SubmissionStatus = 'draft' | 'review' | 'changes' | 'accepted' | 'published';

export const SUBMISSION_LABEL: Record<SubmissionStatus, string> = {
  draft: 'DRAFT',
  review: 'IN REVIEW',
  changes: 'CHANGES ASKED',
  accepted: 'ACCEPTED',
  published: 'PUBLISHED',
};

export interface Submission {
  id: string;
  title: string;
  /** The small line under the title in the list. */
  when: string;
  status: SubmissionStatus;
  kind: string;
  timeline: Array<{ label: string; detail: string; todo?: boolean }>;
  note?: string;
  reviewerNote?: string;
  /** The community case a published submission became. */
  slug?: string;
}

export const MY_CASES: Submission[] = [
  {
    id: 's1',
    title: 'The Cache That Never Clears',
    when: 'SAVED 2 HOURS AGO · STEP 3 OF 4',
    status: 'draft',
    kind: 'NETWORK · MEDIUM',
    timeline: [
      { label: 'DRAFT STARTED', detail: 'Dec 20' },
      { label: 'STORY · CANVAS SEED', detail: 'Done' },
      { label: 'PRIVATE CHECKS', detail: 'Checks uploaded; solution missing' },
      { label: 'SEND FOR REVIEW', detail: 'Not yet', todo: true },
    ],
    note: 'Only you can see a draft.',
  },
  {
    id: 's2',
    title: 'BGP Ate My Weekend',
    when: 'SENT DEC 19',
    status: 'review',
    kind: 'NETWORK · HARD',
    timeline: [
      { label: 'SENT FOR REVIEW', detail: 'Dec 19 · checks test passed' },
      { label: 'REVIEWER PLAYING IT', detail: 'Picked up Dec 20 by an Arena reviewer' },
      { label: 'DECISION', detail: 'Usually within [DAYS] days', todo: true },
    ],
    note: 'You can’t edit while it’s in review. Withdraw it to make changes; it goes back to draft.',
  },
  {
    id: 's3',
    title: 'Secrets in the Sidecar',
    when: 'REVIEWER ANSWERED DEC 18',
    status: 'changes',
    kind: 'SECURITY · MEDIUM',
    timeline: [
      { label: 'SENT FOR REVIEW', detail: 'Dec 15' },
      { label: 'CHANGES ASKED', detail: 'Dec 18' },
      { label: 'RESEND', detail: 'Waiting on you', todo: true },
    ],
    reviewerNote:
      'The seed already passes POLICY, so players can close the case without touching the IAM role. Break the role policy in the seed, then resend. The story is great.',
  },
  {
    id: 's4',
    title: 'The Helm Chart of Theseus',
    when: 'ACCEPTED DEC 12',
    status: 'accepted',
    kind: 'K8S · MEDIUM',
    timeline: [
      { label: 'SENT FOR REVIEW', detail: 'Dec 8' },
      { label: 'ACCEPTED', detail: 'Dec 12 · difficulty kept at Medium' },
      { label: 'PUBLISHED', detail: 'With the next community drop, [DATE]', todo: true },
    ],
    note: 'Accepted cases are locked. Ask the reviewer if something needs fixing before it goes live.',
  },
  {
    id: 's5',
    title: 'Terraform Says No',
    when: 'LIVE SINCE DEC 2',
    status: 'published',
    kind: 'IAC · EASY',
    timeline: [
      { label: 'SENT FOR REVIEW', detail: 'Nov 26' },
      { label: 'ACCEPTED', detail: 'Nov 29' },
      { label: 'PUBLISHED', detail: 'Dec 2' },
    ],
    slug: 'terraform-says-no',
  },
];

export const PUBLISHED_STATS = [
  { label: 'PLAYERS', value: '[N]' },
  { label: 'CLOSED IT', value: '[N]%' },
  { label: 'AVG TIME', value: '[MM:SS]' },
];

export const REVIEW_QUEUE: Array<{ id: string; title: string; meta: string }> = [
  { id: 'q1', title: 'BGP Ate My Weekend', meta: 'night_owl · NETWORK · HARD · SENT DEC 19' },
  { id: 'q2', title: 'The Quota That Wasn’t', meta: 'homelab_hana · IAC · EASY · SENT DEC 20' },
  { id: 'q3', title: 'One Replica Short', meta: 'rpi_rick · K8S · MEDIUM · SENT DEC 21' },
];

/* ------------------------------------------------------------- arcie hints */

export interface HintLevel {
  id: 'nudge' | 'pointer' | 'walkthrough';
  name: string;
  description: string;
  cost: string;
  text: string;
}

export const HINT_LEVELS: HintLevel[] = [
  {
    id: 'nudge',
    name: 'NUDGE',
    description: 'Where to look',
    cost: '[COST 1]',
    text: "The pipeline isn't the patient. Ask the load balancer how it decides a task is alive.",
  },
  {
    id: 'pointer',
    name: 'POINTER',
    description: 'Which resource and which setting',
    cost: '[COST 2]',
    text: 'Open the target group and read its health check. Then read what the container listens for. They have different opinions.',
  },
  {
    id: 'walkthrough',
    name: 'WALKTHROUGH',
    description: 'What is wrong and why. Never the fix',
    cost: '[COST 3]',
    text: 'Your tasks start fine. The load balancer asks them a question at the wrong address, gets no answer, and has them killed. Make the two agree. Which side you change is your call.',
  },
];

/** The case the sample hints were written about: The Pipeline Is On Fire. */
export const HINT_CASE_NUM = 7;

export const HINTS = {
  dailyLimit: '[HINTS]',
  providerBadge: 'AI · PROVIDER OPEN',
  refusal: 'Nice try. I give hints, not answers. Pick one from the list and it costs a few points, like a civilised person.',
  outOfHints: "That's all the hints for today. Come back tomorrow, or work it out like it's 2009.",
  proOnly: 'Hints come with Pro. On Free you get my personality, which is arguably worse.',
  offline: "My brain's offline. Here's what I always say: read the failing check, then read it again slowly. No points taken.",
  allTaken: 'That was the last hint on this case. The rest is you.',
  /** A question with one of these in it is asking for the answer. */
  answerWords: ['answer', 'solution', 'fix it', 'terraform', 'code', 'tell me'],
};

/* -------------------------------------------------------------- cli solves */

export interface CliBoardRow {
  rank: number;
  name: string;
  streak: number;
  solved: number;
  points: number;
  /** How many of those solves ran on the player's own machine (option A). */
  cli?: number;
}

const boardRow = (rank: number, name: string, streak: number, solved: number, points: number, cli?: number): CliBoardRow => ({
  rank,
  name,
  streak,
  solved,
  points,
  cli,
});

/** Option A: one board, CLI solves marked. */
export const CLI_BOARD_A = {
  stats: [
    { value: '#161', label: 'GLOBAL RANK' },
    { value: '2,340', label: 'POINTS' },
    { value: '9', label: 'SOLVED' },
    { value: '7 of 9', label: 'ON THE CLI' },
  ],
  rows: [
    boardRow(1, 'ElenaOps', 41, 15, 6120),
    boardRow(2, 'kube_whisperer', 29, 15, 5890, 11),
    boardRow(3, 'terraform_tom', 33, 14, 5410),
    boardRow(4, 'netsplit', 18, 14, 5100, 12),
    boardRow(5, 'ansible_annie', 22, 13, 4870),
    boardRow(6, 'ci_cd_sam', 9, 13, 4650, 7),
    boardRow(7, 'localstack_fan', 15, 12, 4300, 12),
    boardRow(8, 'vpc_vikram', 6, 12, 4120),
  ],
  you: boardRow(161, 'night_owl', 12, 9, 2340, 7),
  profileLine: 'GLOBAL RANK #161 · 9 SOLVED · 7 ON THE CLI',
};

/** Option B: a season board for browser solves and a board of its own for the CLI. */
export const CLI_BOARD_B = {
  stats: [
    { value: '#402', label: 'BROWSER RANK' },
    { value: '#88', label: 'CLI RANK' },
    { value: '2 + 7', label: 'SOLVED' },
    { value: '350', label: 'SEASON POINTS' },
  ],
  web: {
    rows: [
      boardRow(1, 'ElenaOps', 41, 15, 6120),
      boardRow(2, 'terraform_tom', 33, 14, 5410),
      boardRow(3, 'ansible_annie', 22, 13, 4870),
      boardRow(4, 'vpc_vikram', 6, 12, 4120),
      boardRow(5, 'kube_whisperer', 29, 4, 1450),
      boardRow(6, 'ci_cd_sam', 9, 6, 1380),
      boardRow(7, 'pager_pam', 3, 5, 1100),
      boardRow(8, 'netsplit', 18, 2, 350),
    ],
    you: boardRow(402, 'night_owl', 12, 2, 350),
  },
  cli: {
    rows: [
      boardRow(1, 'netsplit', 18, 12, 4750),
      boardRow(2, 'kube_whisperer', 29, 11, 4440),
      boardRow(3, 'localstack_fan', 15, 12, 4300),
      boardRow(4, 'ci_cd_sam', 9, 7, 3270),
      boardRow(5, 'homelab_hana', 20, 7, 2180),
      boardRow(6, 'rpi_rick', 4, 6, 1700),
      boardRow(7, 'podman_pete', 11, 5, 1520),
      boardRow(8, 'docker_dee', 7, 5, 1350),
    ],
    you: boardRow(88, 'night_owl', 12, 7, 1990),
  },
  profileLines: ['BROWSER #402 · 2 SOLVED', 'CLI #88 · 7 SOLVED'],
};

/** Case numbers the sample player closed on their own machine. */
export const CLI_SOLVED_CASES = [3, 4, 5, 6, 7, 8, 9];

/* ------------------------------------------------------------------ emails */

export const EMAIL = {
  from: 'Whiparc Arena <[SENDER ADDRESS]>',
  to: 'bishal@example.com',
  handle: 'night_owl',
  postalAddress: '[POSTAL ADDRESS]',
  linkDays: '[DAYS]',
};

export type EmailKind = 'streak-reminder' | 'streak-lost' | 'case-unlocked' | 'weekly-summary';

export const EMAIL_KINDS: Array<{ id: EmailKind; title: string; about: string; name: string; plural: string }> = [
  {
    id: 'streak-reminder',
    title: 'STREAK REMINDER',
    about: 'In the evening, only on days you haven’t played yet. Sent at [TIME] your time.',
    name: 'streak reminder',
    plural: 'Streak reminders',
  },
  { id: 'streak-lost', title: 'STREAK LOST', about: 'Once, the morning after a streak ends.', name: 'streak lost', plural: 'Streak lost emails' },
  { id: 'case-unlocked', title: 'CASE UNLOCKED', about: 'When a new case opens for you.', name: 'case unlocked', plural: 'Case unlocked emails' },
  {
    id: 'weekly-summary',
    title: 'WEEKLY SUMMARY',
    about: 'Mondays. Your week in points, cases and rank.',
    name: 'weekly summary',
    plural: 'Weekly summaries',
  },
];

export const ACCOUNT_EMAIL_NAMES = ['Confirm your email', 'Reset your password', 'Confirm a new email address'];

export const EMAIL_STREAK = 12;
export const EMAIL_WEEK = {
  stats: [
    { value: '+600', label: 'POINTS' },
    { value: '2', label: 'CASES CLOSED' },
    { value: '12', label: 'DAY STREAK' },
    { value: '#161', label: 'RANK, WAS #184' },
  ],
  lines: [
    { title: 'The Pipeline Is On Fire', points: '+500' },
    { title: 'The Mystery of the Missing Env Var', points: '+100' },
  ],
};

/* -------------------------------------------------------- signed-in devices */

export interface DeviceSession {
  id: string;
  name: string;
  kind: 'computer' | 'phone' | 'cli';
  place?: string;
  seen: string;
  current?: boolean;
}

export const SESSIONS: DeviceSession[] = [
  { id: 'd1', name: 'CHROME ON WINDOWS', kind: 'computer', place: '[CITY], IN', seen: 'ACTIVE NOW', current: true },
  { id: 'd2', name: 'SAFARI ON IPHONE', kind: 'phone', place: '[CITY], IN', seen: 'LAST SEEN 2 HOURS AGO' },
  { id: 'd3', name: 'WHIPARC CLI ON LINUX', kind: 'cli', place: '[CITY], IN', seen: 'LAST SEEN 3 DAYS AGO' },
  { id: 'd4', name: 'FIREFOX ON MACOS', kind: 'computer', place: '[CITY], DE', seen: 'LAST SEEN 24 DAYS AGO' },
];

/** What "sign out everywhere else" says will have to sign in again, for the sample list. */
export const SESSIONS_OTHERS_NOTE = 'Your phone, the CLI and the Mac will need to sign in again. This device stays signed in.';
