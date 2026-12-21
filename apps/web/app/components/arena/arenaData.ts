// Sample data for the Whiparc Arena screens (design canvas "Whiparc Arena").
// Nothing here comes from the API yet: the challenge engine, progress tracking
// and leaderboard arrive in later phases of the Arena plan. Replace these
// exports with API-backed hooks when those endpoints exist.

import { CASE_02_WORKSPACE } from './arenaSample';

export type Difficulty = 'Easy' | 'Medium' | 'Hard';

export type Category =
  | 'Terraform'
  | 'Kubernetes'
  | 'Networking'
  | 'CI/CD'
  | 'Ansible'
  | 'Security';

export interface ArenaCase {
  /** 1-based position in the Top 15 and the case number in The Archive. */
  num: number;
  slug: string;
  title: string;
  category: Category;
  difficulty: Difficulty;
  points: number;
  /** Share of attempts that pass, 0-100. */
  passRate: number;
  solved: boolean;
}

/** Name the guide character signs its transmissions with. Not final. */
export const GUIDE_NAME = 'Arcie';

export const DIFFICULTY_COLOR: Record<Difficulty, string> = {
  Easy: '#22C55E',
  Medium: '#F59E0B',
  Hard: '#EF4444',
};

export const CATEGORIES: Category[] = ['Terraform', 'Kubernetes', 'Networking', 'CI/CD', 'Ansible', 'Security'];

const RAW: Array<Omit<ArenaCase, 'num' | 'slug' | 'points'>> = [
  { title: 'The VPC That Cried Wolf', category: 'Networking', difficulty: 'Easy', passRate: 82, solved: true },
  { title: 'Who Deleted the Bucket?', category: 'Terraform', difficulty: 'Easy', passRate: 77, solved: true },
  { title: 'Idempotency or Bust', category: 'Ansible', difficulty: 'Medium', passRate: 61, solved: true },
  { title: "The Pod That Wouldn't Die", category: 'Kubernetes', difficulty: 'Medium', passRate: 58, solved: true },
  { title: 'Stateful Set, Stateless Mind', category: 'Kubernetes', difficulty: 'Medium', passRate: 55, solved: true },
  { title: 'The Mystery of the Missing Env Var', category: 'CI/CD', difficulty: 'Medium', passRate: 49, solved: true },
  { title: 'The Pipeline Is On Fire', category: 'CI/CD', difficulty: 'Hard', passRate: 34, solved: false },
  { title: 'Zero Trust, Zero Downtime', category: 'Security', difficulty: 'Hard', passRate: 29, solved: false },
  { title: 'The Split-Brain Cluster', category: 'Kubernetes', difficulty: 'Hard', passRate: 22, solved: false },
  { title: 'A Tale of Two Load Balancers', category: 'Networking', difficulty: 'Medium', passRate: 51, solved: false },
  { title: "The Drift That Wouldn't Converge", category: 'Terraform', difficulty: 'Medium', passRate: 46, solved: false },
  { title: 'Permission Denied, Obviously', category: 'Security', difficulty: 'Easy', passRate: 70, solved: false },
  { title: "The Rollback That Wasn't", category: 'CI/CD', difficulty: 'Hard', passRate: 27, solved: false },
  { title: 'DNS, Again', category: 'Networking', difficulty: 'Medium', passRate: 44, solved: false },
  { title: 'The Last Known Good State', category: 'Terraform', difficulty: 'Hard', passRate: 19, solved: false },
];

const POINTS: Record<Difficulty, number> = { Easy: 100, Medium: 250, Hard: 500 };

export function slugify(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export const CASES: ArenaCase[] = RAW.map((c, i) => ({
  ...c,
  num: i + 1,
  slug: slugify(c.title),
  points: POINTS[c.difficulty],
}));

export function caseNumber(num: number): string {
  return String(num).padStart(2, '0');
}

export function findCase(slug: string): ArenaCase | undefined {
  return CASES.find((c) => c.slug === slug);
}

export type CaseStatus = 'solved' | 'current' | 'locked';

/** The Archive unlocks cases in order: every solved case, then the first unsolved one. */
export function caseStatus(c: ArenaCase, cases: ArenaCase[] = CASES): CaseStatus {
  if (c.solved) return 'solved';
  const current = cases.find((x) => !x.solved);
  return current?.num === c.num ? 'current' : 'locked';
}

/** Cases in one category (or all) whose title contains the query, case-insensitive. */
export function filterCases(category: Category | 'All', query: string, cases: ArenaCase[] = CASES): ArenaCase[] {
  const q = query.trim().toLowerCase();
  return cases.filter(
    (c) => (category === 'All' || c.category === category) && (q === '' || c.title.toLowerCase().includes(q)),
  );
}

export function solvedCount(cases: ArenaCase[] = CASES): number {
  return cases.filter((c) => c.solved).length;
}

/** Cases featured in the landing page's Top 15 preview, in design order. */
export const LANDING_PREVIEW = [1, 3, 7, 5, 8].map((n) => CASES[n - 1]);

export const PROBLEM_OF_THE_DAY = {
  caseNum: 6,
  resetsIn: '06:42:11',
};

export interface CaseIntro {
  branch: string;
  cycle: string;
  status: string;
  transmission: string;
  brief: string;
}

// Only Case File 07 has a written intro in the design. The others fall back to
// a short placeholder until the challenge engine supplies real briefs.
export const CASE_INTROS: Record<number, CaseIntro> = {
  7: {
    branch: '07',
    cycle: '03:00',
    status: 'Not converging',
    transmission:
      "Branch 07 refuses to converge — builds, deploys, fails the same health check, and loops back like it's got amnesia. Truly inspiring, this commitment to repeating the same mistake forever. Patch it before the loop decides this is just how reality works now.",
    brief:
      "Deploys to the staging cluster started failing overnight. The pipeline provisions a VPC, an ECS service and an RDS instance — one of the three resources never comes up healthy, and the job times out waiting for it. Find the resource that's actually broken, and get the loop to terminate green.",
  },
};

export type CheckState = 'pass' | 'fail';

export interface CaseWorkspace {
  /** Label on the bezel's right side, e.g. the sandbox id and elapsed time. */
  session: string;
  scenario: string;
  criteria: Array<{ label: string; state: CheckState }>;
  incidentLog: Array<{ text: string; error?: boolean }>;
  /** Resources drawn on the Canvas tab, left to right. */
  resources: Array<{ label: string; state: CheckState; icon: string }>;
  /** Terraform excerpt on the Terraform tab; `flag` marks the suspect line. */
  terraform: Array<{ text: string; flag?: boolean; note?: boolean; muted?: boolean }>;
  output: Array<{ text: string; state: CheckState }>;
  sandbox: { status: string; resources: number; region: string; cost: string };
  /** A console whose content is not designed yet: it draws skeleton bars. */
  placeholder?: boolean;
}

// Case File 07 has a full console in the design; Case File 02's is a skeleton
// (see arenaSample.ts) used by the hosted-time screens. Other cases keep the
// console button inert until the challenge engine can provision their sandboxes.
export const CASE_WORKSPACES: Record<number, CaseWorkspace> = {
  2: CASE_02_WORKSPACE,
  7: {
    session: 'SANDBOX 0417 · 18:32 ELAPSED',
    scenario:
      'Deploys to the staging cluster started failing overnight. The CI pipeline provisions a VPC, an ECS service and an RDS instance — one of the three resources never comes up healthy, and the job times out waiting for it.',
    criteria: [
      { label: 'VPC and subnets are reachable', state: 'pass' },
      { label: 'Security group blocks 0.0.0.0/0 on SSH', state: 'pass' },
      { label: 'ECS service reports 2/2 healthy tasks', state: 'fail' },
    ],
    incidentLog: [
      { text: '[ci] waiting for service: ecs-staging-app' },
      { text: '[ci] timeout after 600s — 0/2 tasks healthy', error: true },
      { text: '[ci] target group health check failing' },
    ],
    resources: [
      { label: 'VPC', state: 'pass', icon: 'M3 12l9-9 9 9M5 10v10h14V10' },
      { label: 'Security group', state: 'pass', icon: 'M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6l8-4z' },
      { label: 'ECS service', state: 'fail', icon: 'M4 7h16M4 12h16M4 17h10' },
      {
        label: 'RDS instance',
        state: 'pass',
        icon: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zm0 0v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6',
      },
    ],
    terraform: [
      { text: 'resource "aws_ecs_service" "app" {', muted: true },
      { text: '  name          = "staging-app"' },
      { text: '  cluster       = aws_ecs_cluster.staging.id' },
      { text: '  desired_count = 2', flag: true },
      { text: '  // target group has no matching health check path configured', note: true },
      { text: '}', muted: true },
    ],
    output: [
      { text: '✓ VPC created (vpc-0a1b2c3) — reachable', state: 'pass' },
      { text: '✓ security group: no 0.0.0.0/0 on port 22', state: 'pass' },
      { text: '✗ ECS service: 0/2 tasks passing health check', state: 'fail' },
    ],
    sandbox: { status: 'PROVISIONING', resources: 7, region: 'LOCALSTACK US-EAST-1', cost: '$0.00 (SIMULATED)' },
  },
};

export function passedCount(checks: Array<{ state: CheckState }>): number {
  return checks.filter((c) => c.state === 'pass').length;
}

export const ARCHIVE_TRANSMISSION =
  "Oh good, another branch gone sideways. Shocking, truly. You're apparently the only variable who can fix this — no pressure. Start with Case File 01, and try not to get attached to the timeline. It's not attached to you.";

export const PLAYER = {
  name: 'Bishal Prasad',
  initials: 'BP',
  title: 'Infra Journeyman',
  rank: 184,
  percentile: 'Top 8%',
  streakDays: 12,
  headerPoints: 1240,
  totalPoints: 2340,
  solved: 9,
};

export const PLAYER_STATS = [
  { value: String(PLAYER.solved), label: 'Challenges solved' },
  { value: String(PLAYER.streakDays), label: 'Current streak' },
  { value: PLAYER.totalPoints.toLocaleString('en-US'), label: 'Total points' },
  { value: PLAYER.percentile, label: 'Global percentile' },
];

// Activity levels for the last 12 weeks, 7 days per week (0 = none, 3 = most).
export const ACTIVITY_LEVELS = [
  0, 1, 0, 2, 3, 1, 0, 0, 0, 1, 2, 2, 1, 0, 1, 2, 3, 3, 2, 1, 0, 0, 1, 1, 2, 3, 2, 1, 1, 0, 0, 1, 2, 2, 1, 0, 1, 2, 3, 3,
  1, 0, 0, 0, 1, 1, 2, 1, 0, 1, 2, 2, 3, 2, 1, 0, 0, 1, 0, 1, 2, 2, 1, 1, 2, 3, 3, 2, 0, 0, 0, 1, 1, 2, 1, 0, 0, 1, 2, 2,
  3, 2, 1, 1,
];

export const ACTIVITY_COLORS = ['#201309', '#5A2C17', '#8A3C1E', '#FF6A3D'];

export const BADGES = [
  { label: 'First Blood', color: '#22C55E', icon: 'M13 2L3 14h7l-1 8 10-12h-7l1-8z' },
  { label: 'Terraform Novice', color: '#FF6A3D', icon: 'M4 17l6-6-6-6M12 19h8' },
  {
    label: '7-Day Streak',
    color: '#F59E0B',
    icon: 'M12 2c1 4-4 5-4 9a4 4 0 008 0c0-2-1-3-2-4 1 3-1 4-2 2 0 0 1-2 0-3-1 2-3 3-3 6a3 3 0 006 0c0-3-2-5-3-10z',
  },
  {
    label: 'Top 10% Weekly',
    color: '#EF4444',
    icon: 'M12 2l2.9 6.6 7.1.6-5.4 4.7 1.7 6.9L12 17.3 5.7 20.8l1.7-6.9L2 9.2l7.1-.6L12 2z',
  },
];

export interface LeaderRow {
  rank: number;
  name: string;
  streak: number;
  solved: number;
  points: number;
  you?: boolean;
}

export const LEADERS: LeaderRow[] = [
  { rank: 1, name: 'ElenaOps', streak: 41, solved: 15, points: 6120 },
  { rank: 2, name: 'kube_whisperer', streak: 29, solved: 15, points: 5890 },
  { rank: 3, name: 'terraform_tom', streak: 33, solved: 14, points: 5410 },
  { rank: 4, name: 'netsplit', streak: 18, solved: 14, points: 5100 },
  { rank: 5, name: 'ansible_annie', streak: 22, solved: 13, points: 4870 },
  { rank: 6, name: 'ci_cd_sam', streak: 9, solved: 13, points: 4650 },
  { rank: 7, name: 'localstack_fan', streak: 15, solved: 12, points: 4300 },
  { rank: 8, name: 'vpc_vikram', streak: 6, solved: 12, points: 4120 },
];

export const YOUR_ROW: LeaderRow = {
  rank: PLAYER.rank,
  name: `${PLAYER.name} (you)`,
  streak: PLAYER.streakDays,
  solved: PLAYER.solved,
  points: PLAYER.totalPoints,
  you: true,
};

/** Circumference of the progress ring (r = 36 in an 86 x 86 viewBox). */
export const RING_CIRCUMFERENCE = 226.2;

/** Dash offset that leaves `done / total` of the progress ring filled. */
export function ringOffset(done: number, total: number): number {
  if (total <= 0) return RING_CIRCUMFERENCE;
  const fraction = Math.min(Math.max(done / total, 0), 1);
  return Number((RING_CIRCUMFERENCE * (1 - fraction)).toFixed(1));
}
