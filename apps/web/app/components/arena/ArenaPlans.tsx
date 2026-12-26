'use client';

import Link from 'next/link';
import { useState } from 'react';
import { isPaidPlan } from '../../lib/usePlan';
import { useAuthStore } from '../../store/useAuthStore';
import { ArenaFrame } from './ArenaFrame';
import { ArenaNav } from './ArenaNav';
import { ArenaLink } from './ArenaAccountLinks';
import { PLAN_PLACEHOLDERS as P, type Billing } from './arenaSample';
import { CheckIcon, Line } from './icons';
import { PlansArcie } from './screenGuides';
import './arenaScreens.css';

const CLOUD = 'M7 18a4 4 0 010-8 5 5 0 019.6-1.4A4.5 4.5 0 0117 18H7z';

interface PlanCard {
  id: 'free' | 'pro' | 'team';
  name: string;
  tag: string;
  price: string;
  per: string;
  bullets: string[];
}

function cards(billing: Billing, signedIn: boolean, pro: boolean): PlanCard[] {
  const yearly = billing === 'yearly';
  return [
    {
      id: 'free',
      name: 'Free',
      tag: signedIn && !pro ? 'YOUR PLAN' : signedIn ? 'FREE' : 'START HERE',
      price: '$0',
      per: '',
      bullets: [
        'Case Files 01 and 02 in the browser, about 2 hours of hosted sandbox',
        'Case Files 01 and 02 on your machine with the Whiparc CLI, no time limit',
        'Validate as often as you like',
        'Streaks and the public leaderboard',
      ],
    },
    {
      id: 'pro',
      name: 'Pro',
      tag: pro ? 'YOUR PLAN' : 'FOR SOLO PLAYERS',
      price: P.price,
      per: yearly ? `/ year · ${P.saving} off` : '/ month',
      bullets: [
        'Every case in the browser, nothing to install',
        `${P.hours} of hosted sandbox a month`,
        `Hints from Arcie, ${P.hints} a day`,
        'Everything in Free',
      ],
    },
    {
      id: 'team',
      name: 'Team',
      tag: 'AFTER THE BETA',
      price: P.price,
      per: `/ seat / ${yearly ? 'year' : 'month'}`,
      bullets: [
        `Pro for every seat, ${P.seats} seats minimum`,
        'Private cases and hiring assessments',
        'Progress dashboard for the team lead',
      ],
    },
  ];
}

const COMPARE: Array<{ what: string; free: string; pro: string; team: string }> = [
  { what: 'Cases in the browser', free: 'Case Files 01 and 02', pro: 'All 15', team: 'All 15' },
  { what: 'Hosted sandbox time', free: 'About 2 hours in all', pro: `${P.hours} a month`, team: `${P.hours} a seat a month` },
  { what: 'Cases on your machine (CLI)', free: 'Case Files 01 and 02, no limit', pro: 'All, no limit', team: 'All, no limit' },
  { what: 'Validate', free: 'Unlimited', pro: 'Unlimited', team: 'Unlimited' },
  { what: 'Hints from Arcie', free: '—', pro: `${P.hints} a day`, team: `${P.hints} a day` },
  { what: 'Private cases', free: '—', pro: '—', team: 'Yes' },
];

const FAQ = [
  {
    q: 'Can I play every case for free?',
    a: 'Case Files 01 and 02 are free, in the browser and on your own machine through the Whiparc CLI, with no time limit there. The other cases need Pro.',
  },
  {
    q: 'What happens to my progress if I stop paying?',
    a: 'Your closed cases, points and streak stay. Hosted play goes back to what the free plan includes.',
  },
];

/** The Plans page: Free, Pro and Team. Every price is a placeholder. */
export function ArenaPlans({ fromHosted = false }: { fromHosted?: boolean }) {
  const user = useAuthStore((s) => s.user);
  const token = useAuthStore((s) => s.token);
  const signedIn = !!token;
  const pro = signedIn && isPaidPlan(user?.plan);
  const [billing, setBilling] = useState<Billing>('monthly');

  return (
    <ArenaFrame unit="DISPLAY UNIT · WD-05" meta="PLANS · PRICES NOT FINAL" guide={<PlansArcie pro={pro} />}>
      <ArenaNav active="home" variant={signedIn ? 'compact' : 'landing'} />

      {fromHosted && (
        <div
          role="status"
          className="ar-row"
          style={{
            gap: 12,
            flexWrap: 'wrap',
            padding: '10px clamp(20px,3vw,40px)',
            background: 'rgba(239,68,68,.07)',
            borderBottom: '1px solid rgba(239,68,68,.3)',
          }}
        >
          <Line d={CLOUD} size={15} color="#F87171" />
          <span className="ar-mono" style={{ fontSize: 10.5, fontWeight: 700, color: '#F87171', letterSpacing: '0.08em' }}>
            YOUR FREE HOSTED TIME IS SPENT
          </span>
          <span className="ar-note">Pro keeps Case File 02 running in the browser, or carry on free with the CLI.</span>
        </div>
      )}

      <section className="ar-pad" style={{ paddingTop: 'clamp(28px,3.5vw,44px)', paddingBottom: 24 }}>
        <span className="ar-kick" style={{ display: 'block', marginBottom: 10 }}>
          * WHIPARC ARENA · PLANS *
        </span>
        <h1 style={{ fontSize: 'clamp(24px,3vw,32px)', color: '#FFD4B0', maxWidth: 720, textShadow: '0 0 10px rgba(255,106,61,.3)' }}>
          Play free on your machine, or every case with Pro
        </h1>
        <p style={{ fontSize: 13.5, lineHeight: 1.65, color: '#A3826E', margin: '12px 0 18px', maxWidth: 640 }}>
          Free covers Case Files 01 and 02. Pro opens every case and adds hosted time.
        </p>
        <div className="ar-seg" role="group" aria-label="Billing period">
          <button type="button" className={billing === 'monthly' ? 'ar-on' : ''} aria-pressed={billing === 'monthly'} onClick={() => setBilling('monthly')}>
            MONTHLY
          </button>
          <button type="button" className={billing === 'yearly' ? 'ar-on' : ''} aria-pressed={billing === 'yearly'} onClick={() => setBilling('yearly')}>
            YEARLY
          </button>
        </div>
      </section>

      <section
        className="ar-pad"
        aria-label="Plans"
        style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: 16, paddingBottom: 12 }}
      >
        {cards(billing, signedIn, pro).map((plan) => {
          const edge = plan.id === 'pro';
          return (
            <article
              key={plan.id}
              aria-label={`${plan.name} plan`}
              className="ar-amber-card"
              data-arcie-say={plan.id === 'pro' ? 'pro' : undefined}
              style={{
                padding: '22px 22px 24px',
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
                ...(edge ? { border: '1px solid rgba(245,158,11,.6)', boxShadow: '0 0 30px rgba(245,158,11,.12)' } : null),
              }}
            >
              <div className="ar-row" style={{ justifyContent: 'space-between', gap: 8 }}>
                <h2 style={{ fontSize: 20, color: '#FFD4B0' }}>{plan.name}</h2>
                <span className={`ar-tag ${plan.tag === 'YOUR PLAN' ? 'ar-t-pass' : edge ? 'ar-t-wait' : 'ar-t-mute'}`}>{plan.tag}</span>
              </div>
              <div className="ar-row" style={{ gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
                <span className="ar-mono" style={{ fontSize: 30, fontWeight: 700, color: '#FFD4B0' }}>
                  {plan.price}
                </span>
                {plan.per && (
                  <span className="ar-mono" style={{ fontSize: 11, color: '#A3826E' }}>
                    {plan.per}
                  </span>
                )}
              </div>
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8, flex: 1 }}>
                {plan.bullets.map((b) => (
                  <li key={b} className="ar-row" style={{ gap: 9, alignItems: 'flex-start', fontSize: 12.5, lineHeight: 1.5, color: '#C98A64' }}>
                    <span style={{ marginTop: 3 }}>
                      <CheckIcon size={13} color="#22C55E" width={3} />
                    </span>
                    {b}
                  </li>
                ))}
              </ul>
              {plan.id === 'free' &&
                (signedIn ? (
                  <button type="button" className="ar-bs" disabled aria-disabled="true">
                    {pro ? 'Free' : 'Your plan'}
                  </button>
                ) : (
                  <ArenaLink href="/arena/challenges" className="ar-bp">
                    Start free
                  </ArenaLink>
                ))}
              {/* Billing is sample data (see BILLING in arenaSample.ts). Signed out, Upgrade goes through sign-up first. */}
              {plan.id === 'pro' &&
                (pro ? (
                  <ArenaLink href="/arena/billing" className="ar-bs">
                    Manage billing
                  </ArenaLink>
                ) : (
                  <ArenaLink href={`/arena/billing/checkout${billing === 'yearly' ? '?plan=yearly' : ''}`} className="ar-ba">
                    Upgrade to Pro
                  </ArenaLink>
                ))}
              {plan.id === 'team' && (
                <Link href="/arena/billing/waitlist" className="ar-bs">
                  Join the waitlist
                </Link>
              )}
            </article>
          );
        })}
      </section>
      <p className="ar-note ar-pad" style={{ margin: 0, paddingBottom: 28 }}>
        Prices shown in your currency at checkout. {P.localPrices}. Taxes may apply.
      </p>

      <section className="ar-pad" style={{ paddingBottom: 28 }}>
        <h2 className="ar-section-title">* COMPARE *</h2>
        <div className="ar-card" style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', minWidth: 560, borderCollapse: 'collapse' }}>
            <thead>
              <tr className="ar-table-head ar-mono" style={{ textAlign: 'left' }}>
                {['WHAT YOU GET', 'FREE', 'PRO', 'TEAM'].map((h) => (
                  <th key={h} scope="col" style={{ padding: '10px 18px', fontWeight: 700, textAlign: 'left' }}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {COMPARE.map((r) => (
                <tr key={r.what} style={{ borderTop: '1px dashed rgba(255,106,61,.15)' }}>
                  <th scope="row" style={{ padding: '11px 18px', fontSize: 12.5, fontWeight: 600, color: '#FFD4B0', textAlign: 'left' }}>
                    {r.what}
                  </th>
                  {[r.free, r.pro, r.team].map((cell, i) => (
                    <td key={i} className="ar-mono" style={{ padding: '11px 18px', fontSize: 11.5, color: '#C98A64' }}>
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="ar-pad" style={{ paddingBottom: 'clamp(28px,3.5vw,40px)' }}>
        <h2 className="ar-section-title">* QUESTIONS *</h2>
        <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
          {FAQ.map((f) => (
            <div key={f.q} className="ar-amber-card" style={{ padding: '16px 18px' }}>
              <dt style={{ fontSize: 13.5, fontWeight: 700, color: '#FFD4B0' }}>{f.q}</dt>
              <dd className="ar-note" style={{ margin: '6px 0 0' }}>
                {f.a}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </ArenaFrame>
  );
}
