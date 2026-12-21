'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { isPaidPlan } from '../../lib/usePlan';
import { useAuthStore } from '../../store/useAuthStore';
import { ArenaFrame } from './ArenaFrame';
import { ArenaNav } from './ArenaNav';
import { CASES } from './arenaData';
import { BILLING, type BillingCycle } from './arenaSample';
import {
  canPay,
  checkoutMoment,
  railFor,
  readCycle,
  readPhase,
  readProblem,
  renewsLine,
  summaryRows,
  type CheckoutPhase,
  type PayProblem,
  type RailState,
} from './billingLogic';
import { useDialog } from './HostedTime';
import { CheckIcon, Line, LockIcon } from './icons';
import { BillingArcie } from './screenGuides';
import './arenaScreens.css';

const WARN_PATH = 'M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z';

/** The first state of the page: the URL's sample switches, else a monthly pick. */
function readStart() {
  if (typeof window === 'undefined') return { cycle: 'monthly' as BillingCycle, phase: 'pick' as CheckoutPhase, problem: null as PayProblem, pro: false };
  const q = new URLSearchParams(window.location.search);
  const phase = readPhase(q.get('step'));
  return {
    cycle: readCycle(q.get('plan')),
    phase,
    problem: phase === 'pay' ? readProblem(q.get('pay')) : null,
    pro: q.get('pro') === '1',
  };
}

function Rail({ states }: { states: RailState[] }) {
  const steps = ['PLAN', 'PAY', 'DONE'];
  return (
    <div className="ar-rail" aria-label="Checkout steps">
      {steps.map((label, i) => (
        <span key={label} style={{ display: 'contents' }}>
          {i > 0 && <span className="ar-ln" aria-hidden="true" />}
          <span className={`ar-s ${states[i] === 'now' ? 'ar-now' : states[i] === 'done' ? 'ar-done' : ''}`} aria-current={states[i] === 'now' ? 'step' : undefined}>
            <i>{states[i] === 'done' ? '✓' : i + 1}</i>
            {label}
          </span>
        </span>
      ))}
    </div>
  );
}

function OrderSummary({ cycle }: { cycle: BillingCycle }) {
  return (
    <section className="ar-amber-card" style={{ padding: '18px 20px' }} aria-label="Order summary">
      <div className="ar-kick">* ORDER SUMMARY *</div>
      <div className="ar-row" style={{ justifyContent: 'space-between', gap: 10, margin: '10px 0 6px' }}>
        <span style={{ fontFamily: "var(--font-display), 'Space Grotesk', sans-serif", fontWeight: 700, fontSize: 18, color: '#FFD4B0' }}>Whiparc Pro</span>
        <span className="ar-tag ar-t-wait">{cycle === 'yearly' ? 'YEARLY' : 'MONTHLY'}</span>
      </div>
      {summaryRows(cycle).map((r) => (
        <div key={r.label} className="ar-sumrow">
          <span>{r.label}</span>
          <b style={r.good ? { color: '#22C55E' } : undefined}>{r.value}</b>
        </div>
      ))}
      <div className="ar-sumrow" style={{ fontSize: 14, color: '#FFD4B0' }}>
        <span style={{ fontWeight: 700 }}>Total today</span>
        <b style={{ color: '#F59E0B', fontSize: 16 }}>{BILLING.total}</b>
      </div>
      <p className="ar-note" style={{ margin: '10px 0 0' }}>
        {renewsLine(cycle)}
      </p>
    </section>
  );
}

function PlanOption({ cycle, picked, onPick }: { cycle: BillingCycle; picked: boolean; onPick: () => void }) {
  const yearly = cycle === 'yearly';
  return (
    <button type="button" className={`ar-opt ${picked ? 'ar-on' : ''}`} role="radio" aria-checked={picked} onClick={onPick}>
      <span className="ar-rd" aria-hidden="true" />
      <span style={{ flex: 1 }}>
        <span style={{ display: 'block', fontSize: 14, fontWeight: 700, color: '#FFD4B0' }}>
          {yearly ? 'Yearly' : 'Monthly'}
          {yearly && (
            <span className="ar-tag ar-t-pass" style={{ marginLeft: 6 }}>
              SAVE {BILLING.saving}
            </span>
          )}
        </span>
        <span className="ar-note">{yearly ? `${BILLING.price} a year, paid once.` : `${BILLING.price} a month. Cancel any time.`}</span>
      </span>
      <span className="ar-mono" style={{ fontSize: 15, fontWeight: 700, color: '#F59E0B' }}>
        {BILLING.price}
      </span>
    </button>
  );
}

const PRO_ADDS = [
  'Every case in the browser, nothing to install',
  `${BILLING.hours} of hosted sandbox a month`,
  `Hints from Arcie, ${BILLING.hints} a day`,
  'Everything in Free',
];

function ProcessingCard() {
  const ref = useDialog();
  return (
    <div className="ar-ov">
      <div
        ref={ref}
        className="ar-modal ar-rise"
        role="dialog"
        aria-modal="true"
        aria-label="Confirming payment"
        tabIndex={-1}
        style={{ padding: '28px 30px', maxWidth: 460, outline: 'none' }}
      >
        <div className="ar-row" style={{ gap: 12 }}>
          <span className="ar-spin" aria-hidden="true" style={{ width: 22, height: 22 }} />
          <div className="ar-kick ar-pulse">* CONFIRMING PAYMENT *</div>
        </div>
        <h2 style={{ fontSize: 20, color: '#FFD4B0', margin: '14px 0 6px' }}>Talking to {BILLING.provider}</h2>
        <p className="ar-note" style={{ margin: 0 }}>
          Usually a few seconds. Your bank may ask you to approve it in its own app. Keep this tab open.
        </p>
      </div>
    </div>
  );
}

/**
 * The upgrade to Pro: plan, pay, done. All sample data (see BILLING in
 * arenaSample.ts): no payment provider is connected, nothing is charged, and
 * the player's plan does not change.
 */
export function ArenaCheckout() {
  const user = useAuthStore((s) => s.user);
  const [start] = useState(readStart);
  const [cycle, setCycle] = useState<BillingCycle>(start.cycle);
  const [phase, setPhase] = useState<CheckoutPhase>(start.phase);
  const [problem, setProblem] = useState<PayProblem>(start.problem);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const alreadyPro = start.pro || isPaidPlan(user?.plan);
  const caseSlug = CASES.find((c) => c.num === BILLING.fromCase)?.slug;
  const caseLabel = String(BILLING.fromCase).padStart(2, '0');

  function pay(declined: boolean) {
    setPhase('processing');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (declined) {
        setProblem('declined');
        setPhase('pay');
      } else {
        setProblem(null);
        setPhase('done');
      }
    }, BILLING.processingMs);
  }

  const shown: CheckoutPhase = phase;
  const stepPay = shown === 'pay' || shown === 'processing';
  const email = user?.email || BILLING.accountEmail;

  return (
    <ArenaFrame
      unit="DISPLAY UNIT · WD-05"
      shortUnit="WD-05 · CHECKOUT"
      meta="CHECKOUT · PRICES NOT FINAL"
      guide={<BillingArcie moment={checkoutMoment(phase, problem, alreadyPro)} />}
    >
      <ArenaNav active="home" variant="compact" />

      <div className="ar-pad" style={{ paddingTop: 'clamp(30px,3.5vw,44px)', paddingBottom: 48, maxWidth: 1120 }}>
        <div className="ar-kick">* WHIPARC ARENA · CHECKOUT *</div>
        <p className="ar-note" style={{ margin: '6px 0 18px' }}>
          Prices, tax and the payment provider are placeholders. Nothing is decided.
        </p>

        {alreadyPro ? (
          <div className="ar-banner ar-banner-good ar-row" role="status" style={{ gap: 12, flexWrap: 'wrap', maxWidth: 620 }}>
            <CheckIcon size={16} color="#22C55E" />
            <div style={{ flex: 1, minWidth: 200 }}>
              <div className="ar-mono" style={{ fontSize: 11, fontWeight: 700, color: '#22C55E' }}>
                YOU&apos;RE ALREADY ON PRO
              </div>
              <p className="ar-note" style={{ margin: '3px 0 0' }}>
                Nothing to pay. To switch to yearly or change your card, use Manage billing.
              </p>
            </div>
            <Link href="/arena/billing" className="ar-ba" style={{ minHeight: 34 }}>
              Manage billing
            </Link>
          </div>
        ) : (
          <>
            <Rail states={railFor(shown)} />
            <div className="ar-row" style={{ gap: 24, alignItems: 'flex-start', flexWrap: 'wrap', marginTop: 20 }}>
              {shown === 'pick' && (
                <div style={{ flex: '1 1 420px', minWidth: 0 }}>
                  <h1 style={{ fontSize: 24, color: '#FFD4B0', margin: '0 0 6px' }}>Upgrade to Pro</h1>
                  <p className="ar-note" style={{ margin: '0 0 16px' }}>
                    Pick how you want to pay. You can switch later in Manage billing.
                  </p>
                  <div role="radiogroup" aria-label="Billing period" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <PlanOption cycle="monthly" picked={cycle === 'monthly'} onPick={() => setCycle('monthly')} />
                    <PlanOption cycle="yearly" picked={cycle === 'yearly'} onPick={() => setCycle('yearly')} />
                  </div>
                  <div className="ar-amber-card" style={{ padding: '14px 16px', marginTop: 16 }}>
                    <div className="ar-lab" style={{ marginBottom: 6 }}>
                      WHAT PRO ADDS
                    </div>
                    {PRO_ADDS.map((line) => (
                      <div key={line} className="ar-row" style={{ gap: 9, padding: '4px 0' }}>
                        <CheckIcon size={13} color="#22C55E" width={3} />
                        <span style={{ fontSize: 13, color: '#C98A64' }}>{line}</span>
                      </div>
                    ))}
                  </div>
                  <div className="ar-row" style={{ gap: 10, marginTop: 18, flexWrap: 'wrap' }}>
                    <button type="button" className="ar-ba" onClick={() => setPhase('pay')}>
                      Continue to payment
                    </button>
                    <Link href="/arena/plans" className="ar-bs">
                      Back to plans
                    </Link>
                  </div>
                </div>
              )}

              {stepPay && (
                <div style={{ flex: '1 1 420px', minWidth: 0 }}>
                  <h1 style={{ fontSize: 24, color: '#FFD4B0', margin: '0 0 6px' }}>Pay for Pro</h1>
                  <p className="ar-note" style={{ margin: '0 0 16px' }}>
                    You&apos;re paying Whiparc. The card form below comes from our payment provider.
                  </p>
                  {problem === 'declined' && (
                    <div className="ar-banner ar-banner-bad" role="alert" style={{ marginBottom: 14 }}>
                      <div>
                        <div className="ar-mono" style={{ fontSize: 11, fontWeight: 700, color: '#F87171' }}>
                          PAYMENT DECLINED · NOTHING WAS CHARGED
                        </div>
                        <p className="ar-note" style={{ margin: '3px 0 0' }}>
                          Your bank said no. Check the details, try another card, or ask your bank. {BILLING.providerMessage}
                        </p>
                      </div>
                    </div>
                  )}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    <div>
                      <label className="ar-flab" htmlFor="b-email">
                        RECEIPT GOES TO
                      </label>
                      <input id="b-email" className="ar-field" defaultValue={email} readOnly style={{ fontSize: 13 }} />
                    </div>
                    <div>
                      <label className="ar-flab" htmlFor="b-country">
                        COUNTRY, FOR TAX
                      </label>
                      <select id="b-country" className="ar-field" defaultValue={BILLING.country}>
                        <option>{BILLING.country}</option>
                      </select>
                    </div>
                    {problem === 'down' ? (
                      <div className="ar-banner ar-banner-warn ar-row" role="alert" style={{ flexWrap: 'wrap' }}>
                        <Line d={WARN_PATH} size={16} color="#F59E0B" />
                        <div style={{ flex: 1, minWidth: 200 }}>
                          <div className="ar-mono" style={{ fontSize: 11, fontWeight: 700, color: '#F59E0B' }}>
                            PAYMENT FORM DIDN&apos;T LOAD
                          </div>
                          <p className="ar-note" style={{ margin: '3px 0 0' }}>
                            {BILLING.provider} isn&apos;t answering. Nothing was charged. Try again in a minute.
                          </p>
                        </div>
                        <button type="button" className="ar-bs" style={{ minHeight: 34 }} onClick={() => setProblem(null)}>
                          Load it again
                        </button>
                      </div>
                    ) : (
                      <div style={{ padding: 14, border: '1px solid rgba(255,106,61,.3)', borderRadius: 10, background: 'rgba(10,9,6,.5)' }}>
                        <div className="ar-row" style={{ justifyContent: 'space-between', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
                          <span className="ar-lab">PAYMENT DETAILS</span>
                          <span className="ar-row ar-mono" style={{ gap: 6, fontSize: 10, color: '#8A6450' }}>
                            <LockIcon size={12} color="#8A6450" />
                            SECURE FORM FROM {BILLING.provider}
                          </span>
                        </div>
                        <div className="ar-slot" style={{ marginBottom: 8 }}>
                          [PROVIDER CARD FIELD]
                        </div>
                        <div className="ar-row" style={{ gap: 8 }}>
                          <div className="ar-slot" style={{ flex: 1 }}>
                            [EXPIRY]
                          </div>
                          <div className="ar-slot" style={{ flex: 1 }}>
                            [SECURITY CODE]
                          </div>
                        </div>
                        <p className="ar-note" style={{ margin: '10px 0 0' }}>
                          The provider draws these fields. Whiparc never sees or stores the card number. Other ways to pay depend on the provider.
                        </p>
                      </div>
                    )}
                  </div>
                  <div className="ar-row" style={{ gap: 10, marginTop: 18, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="ar-ba"
                      style={{ minWidth: 200 }}
                      disabled={!canPay(shown, problem)}
                      onClick={() => pay(false)}
                    >
                      Pay {BILLING.total}
                    </button>
                    <button
                      type="button"
                      className="ar-bs"
                      onClick={() => {
                        setProblem(null);
                        setPhase('pick');
                      }}
                    >
                      Back
                    </button>
                  </div>
                  <p className="ar-note" style={{ margin: '12px 0 0' }}>
                    Paying starts Pro now and renews it until you cancel. {BILLING.terms} · {BILLING.refundPolicy}
                  </p>
                  {problem !== 'down' && (
                    <button type="button" className="ar-link-btn ar-mono" style={{ marginTop: 14 }} onClick={() => pay(true)}>
                      Prototype: try a declined card
                    </button>
                  )}
                </div>
              )}

              {shown === 'done' && (
                <div style={{ flex: '1 1 420px', minWidth: 0 }}>
                  <div className="ar-row" style={{ gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
                    <div className="ar-stamp ar-mono" style={{ color: '#22C55E' }}>
                      PRO
                    </div>
                    <h1 style={{ fontSize: 28, color: '#FFD4B0', margin: 0, textShadow: '0 0 12px rgba(255,106,61,.35)' }}>You&apos;re on Pro</h1>
                  </div>
                  <p style={{ fontSize: 14, lineHeight: 1.6, color: '#C98A64', margin: '12px 0 16px' }}>
                    Every case now runs in the browser, with {BILLING.hours} of hosted sandbox this month. A copy of the receipt is on its way to your email.
                  </p>
                  <div className="ar-banner ar-banner-good" role="status" style={{ marginBottom: 18 }}>
                    <div>
                      <div className="ar-mono" style={{ fontSize: 11, fontWeight: 700, color: '#22C55E' }}>
                        HOSTED TIME · {BILLING.hours} LEFT THIS MONTH
                      </div>
                      <p className="ar-note" style={{ margin: '3px 0 0' }}>
                        Resets on {BILLING.date}. Local play with the CLI still works and uses none of it.
                      </p>
                    </div>
                  </div>
                  <div className="ar-row" style={{ gap: 10, flexWrap: 'wrap' }}>
                    <Link href={caseSlug ? `/arena/archive/${caseSlug}` : '/arena/archive'} className="ar-ba">
                      Back to Case File {caseLabel}
                    </Link>
                    {/* No receipt exists yet, so this link goes nowhere. */}
                    <a href="#" className="ar-bs" onClick={(e) => e.preventDefault()}>
                      Download receipt (PDF)
                    </a>
                    <Link href="/arena/billing" className="ar-bs">
                      Manage billing
                    </Link>
                  </div>
                  <button
                    type="button"
                    className="ar-link-btn ar-mono"
                    style={{ marginTop: 20 }}
                    onClick={() => {
                      setCycle('monthly');
                      setPhase('pick');
                    }}
                  >
                    Reset the prototype
                  </button>
                </div>
              )}

              <div style={{ flex: '1 1 300px', minWidth: 0, maxWidth: 380 }}>
                {shown === 'done' ? (
                  <section className="ar-amber-card" style={{ padding: '18px 20px' }} aria-label="Receipt">
                    <div className="ar-row" style={{ justifyContent: 'space-between' }}>
                      <span className="ar-kick">* RECEIPT *</span>
                      <span className="ar-tag ar-t-pass">PAID</span>
                    </div>
                    <div style={{ marginTop: 8 }}>
                      {[
                        ['Receipt', BILLING.receiptNo],
                        ['Date', BILLING.date],
                        ['Plan', `Whiparc Pro, ${cycle}`],
                        ['Period', `${BILLING.startDate} to ${BILLING.endDate}`],
                        ['Amount', BILLING.price],
                        ['Tax', BILLING.tax],
                        ['Paid with', `${BILLING.cardBrand} ending ${BILLING.last4}`],
                      ].map(([k, v]) => (
                        <div key={k} className="ar-sumrow">
                          <span>{k}</span>
                          <b style={{ fontWeight: 600 }}>{v}</b>
                        </div>
                      ))}
                      <div className="ar-sumrow" style={{ fontSize: 14, color: '#FFD4B0' }}>
                        <span style={{ fontWeight: 700 }}>Total paid</span>
                        <b style={{ color: '#F59E0B', fontSize: 16 }}>{BILLING.total}</b>
                      </div>
                    </div>
                  </section>
                ) : (
                  <OrderSummary cycle={cycle} />
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {phase === 'processing' && <ProcessingCard />}
    </ArenaFrame>
  );
}
