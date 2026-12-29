'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ArenaFrame } from './ArenaFrame';
import { ArenaNav } from './ArenaNav';
import { BILLING } from './arenaSample';
import { manageMoment, readSubscription, type SubscriptionState } from './billingLogic';
import { useDialog } from './HostedTime';
import { CheckIcon, Line } from './icons';
import { BillingArcie } from './screenGuides';
import './arenaScreens.css';

const CROSS_PATH = 'M18 6L6 18M6 6l12 12';

/** The first state of the page: the URL's sample switches, else an active monthly plan. */
function readStart() {
  if (typeof window === 'undefined') return { state: 'active' as SubscriptionState, confirming: false, yearlyAsked: false };
  const q = new URLSearchParams(window.location.search);
  const state = readSubscription(q.get('state'));
  return { state, confirming: state === 'active' && q.get('cancel') === '1', yearlyAsked: state === 'active' && q.get('yearly') === '1' };
}

const KEEP = ['Your closed cases, points, rank and streak', 'Case Files 01 and 02 on your machine with the CLI', `Pro itself, until ${BILLING.date}`];
const LOSE = [`Hosted play beyond Case Files 01 and 02, from ${BILLING.date}`, "Arcie's hints"];

function CancelCard({ onKeep, onCancel }: { onKeep: () => void; onCancel: () => void }) {
  const ref = useDialog(onKeep);
  return (
    <div className="ar-ov">
      <div
        ref={ref}
        className="ar-modal ar-rise"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cancel-h"
        tabIndex={-1}
        style={{ padding: '26px 28px', maxWidth: 560, outline: 'none' }}
      >
        <div className="ar-kick">* CANCEL PRO *</div>
        <h2 id="cancel-h" style={{ fontSize: 22, color: '#FFD4B0', margin: '8px 0 12px' }}>
          Cancel at the end of this period?
        </h2>
        <div className="ar-lab" style={{ marginBottom: 4 }}>
          YOU KEEP
        </div>
        {KEEP.map((t) => (
          <div key={t} className="ar-row" style={{ gap: 8, padding: '3px 0' }}>
            <CheckIcon size={13} color="#22C55E" width={3} />
            <span className="ar-note">{t}</span>
          </div>
        ))}
        <div className="ar-lab" style={{ margin: '12px 0 4px' }}>
          YOU LOSE
        </div>
        {LOSE.map((t) => (
          <div key={t} className="ar-row" style={{ gap: 8, padding: '3px 0' }}>
            <Line d={CROSS_PATH} size={13} color="#F87171" width={2.5} />
            <span className="ar-note">{t}</span>
          </div>
        ))}
        <p className="ar-note" style={{ margin: '12px 0 0' }}>
          No refund for the days left; you keep Pro until {BILLING.date}. {BILLING.refundPolicy}
        </p>
        <div className="ar-row" style={{ gap: 10, marginTop: 18, flexWrap: 'wrap' }}>
          <button type="button" className="ar-ba" data-autofocus onClick={onKeep}>
            Keep Pro
          </button>
          <button type="button" className="ar-bs ar-danger" onClick={onCancel}>
            Cancel Pro
          </button>
        </div>
      </div>
    </div>
  );
}

function PlanCard({ state, onYearly, onResume }: { state: SubscriptionState; onYearly: () => void; onResume: () => void }) {
  const cancelled = state === 'cancelled';
  const pastDue = state === 'pastdue';
  const tag = cancelled
    ? { cls: 'ar-t-wait', text: `ENDS ${BILLING.date}` }
    : pastDue
      ? { cls: 'ar-t-fail', text: 'PAYMENT FAILED' }
      : { cls: 'ar-t-pass', text: 'ACTIVE' };
  const edge = pastDue ? 'rgba(239,68,68,.55)' : 'rgba(245,158,11,.55)';
  return (
    <section className="ar-amber-card" style={{ padding: '20px 22px', borderColor: edge }} aria-label="Your plan">
      <div className="ar-row" style={{ justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <h2 style={{ fontFamily: "var(--font-display), 'Space Grotesk', sans-serif", fontSize: 20, color: '#FFD4B0' }}>
          Pro · monthly
        </h2>
        <span className={`ar-tag ${tag.cls}`}>{tag.text}</span>
      </div>
      <div className="ar-row" style={{ gap: 8, alignItems: 'baseline', margin: '6px 0 2px' }}>
        <span className="ar-mono" style={{ fontSize: 26, fontWeight: 700, color: pastDue ? '#F87171' : '#F59E0B' }}>
          {BILLING.price}
        </span>
        <span className="ar-mono" style={{ fontSize: 11, color: '#A3826E' }}>
          / month
        </span>
      </div>
      <p className="ar-note" style={{ margin: '4px 0 0', color: pastDue ? '#FCA5A5' : undefined }}>
        {cancelled
          ? `Cancelled. Pro stays until ${BILLING.date}, then you move to Free. No more charges.`
          : pastDue
            ? `Your last payment didn't go through. We'll try again on ${BILLING.date}; Pro stays on until then.`
            : `Renews on ${BILLING.date} for ${BILLING.total}.`}
      </p>
      <div className="ar-row" style={{ gap: 10, margin: '14px 0 4px' }}>
        <div
          role="meter"
          aria-label="Hosted sandbox used this month"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={BILLING.usedPercent}
          aria-valuetext={`${BILLING.used} of ${BILLING.hours}`}
          style={{ flex: 1, height: 7, borderRadius: 9, background: '#2A2117', overflow: 'hidden' }}
        >
          <div style={{ width: `${BILLING.usedPercent}%`, height: '100%', background: '#F59E0B' }} />
        </div>
        <span className="ar-mono" style={{ fontSize: 11, fontWeight: 700, color: '#FFD4B0' }}>
          {BILLING.used} / {BILLING.hours}
        </span>
      </div>
      <p className="ar-note" style={{ margin: '0 0 14px' }}>
        Hosted sandbox this month. Resets on {BILLING.date}.
      </p>
      <div className="ar-row" style={{ gap: 10, flexWrap: 'wrap' }}>
        {cancelled ? (
          <button type="button" className="ar-ba" onClick={onResume}>
            Keep Pro after all
          </button>
        ) : pastDue ? (
          // The provider's own form; it is not connected here.
          <a href="#" className="ar-ba" onClick={(e) => e.preventDefault()}>
            Update payment method
          </a>
        ) : (
          <button type="button" className="ar-bs" onClick={onYearly}>
            Switch to yearly, save {BILLING.saving}
          </button>
        )}
        <Link href="/arena/plans" className="ar-bs">
          Compare plans
        </Link>
      </div>
    </section>
  );
}

/**
 * Manage billing: the plan, the hosted time used, receipts, the card and the
 * cancel step. All sample data (BILLING in arenaSample.ts): nothing is read
 * from or sent to a billing service, and the player's real plan never changes.
 */
export function ArenaBillingManage() {
  const [start] = useState(readStart);
  const [state, setState] = useState<SubscriptionState>(start.state);
  const [confirming, setConfirming] = useState(start.confirming);
  const [yearlyAsked, setYearlyAsked] = useState(start.yearlyAsked);
  const [resumed, setResumed] = useState(false);

  const pastDue = state === 'pastdue';
  const receipts = Array.from({ length: BILLING.receipts }, (_, i) => i);

  return (
    <ArenaFrame
      unit="DISPLAY UNIT · WD-05"
      shortUnit="WD-05 · BILLING"
      meta="BILLING · PRICES NOT FINAL"
      guide={<BillingArcie moment={manageMoment({ state, confirming, yearlyAsked, resumed })} />}
    >
      <ArenaNav active="home" variant="compact" />

      <div className="ar-pad" style={{ paddingTop: 'clamp(30px,3.5vw,44px)', paddingBottom: 48 }}>
        <div className="ar-kick">* ACCOUNT · BILLING *</div>
        <h1 style={{ fontSize: 30, color: '#FFD4B0', margin: '10px 0 18px', textShadow: '0 0 10px rgba(255,106,61,.3)' }}>Manage billing</h1>

        {state === 'cancelled' && (
          <div className="ar-banner ar-banner-warn ar-rise" role="status" style={{ marginBottom: 16 }}>
            <div>
              <div className="ar-mono" style={{ fontSize: 11, fontWeight: 700, color: '#F59E0B' }}>
                PRO ENDS ON {BILLING.date}
              </div>
              <p className="ar-note" style={{ margin: '3px 0 0' }}>
                You keep everything until then. A confirmation is on its way to your email.
              </p>
            </div>
          </div>
        )}
        {yearlyAsked && state === 'active' && (
          <div className="ar-banner ar-banner-good ar-rise" role="status" style={{ marginBottom: 16 }}>
            <div>
              <div className="ar-mono" style={{ fontSize: 11, fontWeight: 700, color: '#22C55E' }}>
                SWITCHES TO YEARLY ON {BILLING.date}
              </div>
              <p className="ar-note" style={{ margin: '3px 0 0' }}>
                You&apos;ll pay {BILLING.price} for the year on your next renewal. Nothing is charged today.
              </p>
            </div>
          </div>
        )}

        <div className="ar-row" style={{ gap: 20, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <div style={{ flex: '2 1 460px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 16 }}>
            <PlanCard
              state={state}
              onYearly={() => setYearlyAsked(true)}
              onResume={() => {
                setState('active');
                setResumed(true);
              }}
            />
            <section className="ar-amber-card" style={{ padding: '18px 20px', overflowX: 'auto' }} aria-label="Receipts">
              <div className="ar-kick">* RECEIPTS *</div>
              <div style={{ minWidth: 420, marginTop: 8 }}>
                <div className="ar-inv ar-lab" style={{ borderTop: 0 }}>
                  <span>DATE</span>
                  <span>NUMBER</span>
                  <span>TOTAL</span>
                  <span>STATUS</span>
                  <span />
                </div>
                {receipts.map((i) => (
                  <div key={i} className="ar-inv">
                    <span className="ar-mono">{BILLING.date}</span>
                    <span className="ar-mono" style={{ fontSize: 11 }}>
                      {BILLING.receiptNo}
                    </span>
                    <span className="ar-mono" style={{ color: '#FFD4B0' }}>
                      {BILLING.total}
                    </span>
                    <span className="ar-tag ar-t-pass" style={{ justifySelf: 'start' }}>
                      PAID
                    </span>
                    {/* No receipt files exist yet. */}
                    <a href="#" onClick={(e) => e.preventDefault()} style={{ color: '#FFB08A', fontSize: 12, textDecoration: 'underline' }}>
                      PDF
                    </a>
                  </div>
                ))}
              </div>
            </section>
          </div>

          <div style={{ flex: '1 1 280px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 16 }}>
            <section className="ar-amber-card" style={{ padding: '18px 20px' }} aria-label="Payment method">
              <div className="ar-kick">* PAYMENT METHOD *</div>
              <div className="ar-row" style={{ gap: 12, margin: '12px 0 4px' }}>
                <div
                  className="ar-mono"
                  style={{ width: 44, height: 30, borderRadius: 5, border: '1px solid rgba(255,106,61,.4)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                >
                  <span style={{ fontSize: 8, color: '#A3826E' }}>{BILLING.brand}</span>
                </div>
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: '#FFD4B0' }}>
                    {BILLING.cardBrand} ending {BILLING.last4}
                  </div>
                  <div className="ar-note">
                    {pastDue ? (
                      <span style={{ color: '#FCA5A5' }}>
                        Declined on {BILLING.date}. {BILLING.providerMessage}
                      </span>
                    ) : (
                      `Expires ${BILLING.expires}`
                    )}
                  </div>
                </div>
              </div>
              <a href="#" className="ar-bs" style={{ marginTop: 12, minHeight: 36 }} onClick={(e) => e.preventDefault()}>
                Update payment method
              </a>
              <p className="ar-note" style={{ margin: '8px 0 0' }}>
                Opens {BILLING.provider}&apos;s secure form.
              </p>
            </section>
            {state === 'active' && (
              <section className="ar-amber-card" style={{ padding: '18px 20px', borderColor: 'rgba(239,68,68,.35)' }} aria-label="Cancel">
                <div className="ar-kick" style={{ color: '#F87171' }}>
                  * CANCEL *
                </div>
                <p className="ar-note" style={{ margin: '8px 0 12px' }}>
                  Stop renewing Pro. You keep it until the end of the period you paid for.
                </p>
                <button type="button" className="ar-bs ar-danger" onClick={() => setConfirming(true)}>
                  Cancel Pro
                </button>
              </section>
            )}
          </div>
        </div>
      </div>

      {confirming && (
        <CancelCard
          onKeep={() => setConfirming(false)}
          onCancel={() => {
            setState('cancelled');
            setYearlyAsked(false);
            setResumed(false);
            setConfirming(false);
          }}
        />
      )}
    </ArenaFrame>
  );
}
