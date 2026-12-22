// Checkout, Manage billing and the Team waitlist: the steps, what the order
// summary lists, which states a URL switch opens, and what Arcie says for each.
// Pure, so it can be tested without a screen. Every figure is a placeholder
// from arenaSample.ts.
//
// Query switches (sample data only), on the page they belong to:
//   /arena/billing/checkout   ?plan=monthly|yearly  ?step=pay|done  ?pay=declined|down  ?pro=1 (already on Pro)
//   /arena/billing            ?state=active|cancelled|pastdue  ?cancel=1 (the cancel card open)  ?yearly=1
//   /arena/billing/waitlist   (none: type a bad address, then join; a second join shows the date)

import { BILLING, type BillingCycle } from './arenaSample';

export function readCycle(value: string | null | undefined): BillingCycle {
  return value === 'yearly' ? 'yearly' : 'monthly';
}

export type CheckoutPhase = 'pick' | 'pay' | 'processing' | 'done';

export function readPhase(value: string | null | undefined): CheckoutPhase {
  return value === 'pay' || value === 'done' ? value : 'pick';
}

/** What is wrong with the payment step, if anything. */
export type PayProblem = 'declined' | 'down' | null;

export function readProblem(value: string | null | undefined): PayProblem {
  return value === 'declined' || value === 'down' ? value : null;
}

export type RailState = 'done' | 'now' | 'todo';

/** The PLAN, PAY, DONE rail above the checkout. Processing is still on PAY. */
export function railFor(phase: CheckoutPhase): RailState[] {
  switch (phase) {
    case 'pick':
      return ['now', 'todo', 'todo'];
    case 'pay':
    case 'processing':
      return ['done', 'now', 'todo'];
    case 'done':
      return ['done', 'done', 'done'];
  }
}

export interface SummaryRow {
  label: string;
  value: string;
  /** The saving line is green. */
  good?: boolean;
}

/** The order summary's lines above the total: the plan, the yearly saving, and the tax. */
export function summaryRows(cycle: BillingCycle): SummaryRow[] {
  const rows: SummaryRow[] = [{ label: cycle === 'yearly' ? 'Pro, 1 year' : 'Pro, 1 month', value: BILLING.price }];
  if (cycle === 'yearly') rows.push({ label: 'Yearly saving', value: `− ${BILLING.saving}`, good: true });
  rows.push({ label: `Tax (${BILLING.country})`, value: BILLING.tax });
  return rows;
}

export function renewsLine(cycle: BillingCycle): string {
  return `Renews every ${cycle === 'yearly' ? 'year' : 'month'} on ${BILLING.date}. Cancel any time in Manage billing; Pro stays until the end of the period you paid for.`;
}

/** What Arcie says on checkout. The states with no line of their own are quiet. */
export function checkoutMoment(phase: CheckoutPhase, problem: PayProblem, alreadyPro: boolean): string {
  if (alreadyPro || problem === 'down') return 'quiet';
  if (phase === 'pay') return problem === 'declined' ? 'declined' : 'pay';
  return phase;
}

/** Whether Pay can be pressed: not while the provider's form is down, nor while it is confirming. */
export function canPay(phase: CheckoutPhase, problem: PayProblem): boolean {
  return phase === 'pay' && problem !== 'down';
}

/** The plan card on Manage billing. */
export type SubscriptionState = 'active' | 'cancelled' | 'pastdue';

export function readSubscription(value: string | null | undefined): SubscriptionState {
  return value === 'cancelled' || value === 'pastdue' ? value : 'active';
}

export interface ManageView {
  state: SubscriptionState;
  /** The cancel card (step 1) is open. */
  confirming: boolean;
  /** "Switch to yearly" was pressed: nothing is charged until the next renewal. */
  yearlyAsked: boolean;
  /** "Keep Pro after all" was pressed. */
  resumed: boolean;
}

/** What Arcie says on Manage billing. A failed renewal has no line of its own. */
export function manageMoment(view: ManageView): string {
  if (view.confirming) return 'confirm';
  if (view.state === 'pastdue') return 'quiet';
  if (view.state === 'cancelled') return 'cancelled';
  return view.resumed ? 'resumed' : 'active';
}

export const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function validEmail(value: string): boolean {
  return EMAIL_PATTERN.test(value.trim());
}

/** What Arcie says on the waitlist: the form, a bad address, a join, or a repeat (quiet). */
export function waitlistMoment({ joined, repeat, bad }: { joined: boolean; repeat: boolean; bad: boolean }): string {
  if (joined) return repeat ? 'quiet' : 'joined';
  return bad ? 'bad' : 'form';
}

/** Joined emails by address, with the date each joined, as the sample keeps them. */
export type Joined = Record<string, string>;

export function readJoined(raw: string | null): Joined {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return Object.fromEntries(Object.entries(parsed).filter(([, v]) => typeof v === 'string')) as Joined;
    }
  } catch {
    // An unreadable list is an empty one.
  }
  return {};
}

/** Add an address, unless it is already there: the first date is kept. */
export function join(joined: Joined, email: string, today: string): { joined: Joined; repeat: boolean; date: string } {
  const key = email.trim().toLowerCase();
  const before = joined[key];
  if (before) return { joined, repeat: true, date: before };
  return { joined: { ...joined, [key]: today }, repeat: false, date: today };
}

/** "Dec 20", the way the receipt and the waitlist date read. */
export function shortDate(date: Date): string {
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
