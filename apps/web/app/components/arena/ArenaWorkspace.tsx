'use client';

import Link from 'next/link';
import EmailVerificationBanner from '../EmailVerificationBanner';
import { useState } from 'react';
import { ArenaAccount } from './ArenaAccount';
import { ArenaFrame } from './ArenaFrame';
import { ProgressRing } from './ProgressRing';
import { DIFFICULTY_COLOR, passedCount, type ArenaCase, type CaseWorkspace, type CheckState } from './arenaData';
import { ArrowLeftIcon, Line } from './icons';
import { ConsoleArcie } from './screenGuides';

const STATE_COLOR: Record<CheckState, string> = { pass: '#22C55E', fail: '#EF4444' };
const CHECK_PATH = 'M20 6L9 17l-5-5';
const CROSS_PATH = 'M18 6L6 18M6 6l12 12';

type Tab = 'canvas' | 'code' | 'output';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'canvas', label: 'Canvas' },
  { id: 'code', label: 'Terraform' },
  { id: 'output', label: 'Validation output' },
];

function SectionLabel({ children }: { children: string }) {
  return (
    <span className="ar-mono" style={{ fontSize: 9, fontWeight: 700, color: '#F59E0B', letterSpacing: '0.06em' }}>
      {children}
    </span>
  );
}

function ScenarioCard({ ws }: { ws: CaseWorkspace }) {
  const passed = passedCount(ws.criteria);
  return (
    <section className="ar-card" style={{ flex: '1 1 320px', minWidth: 'min(280px, 100%)', padding: 20 }} aria-label="Scenario">
      <div className="ar-row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
        <SectionLabel>SCENARIO</SectionLabel>
        <ProgressRing
          done={passed}
          total={ws.criteria.length}
          size={34}
          stroke={10}
          color="#F59E0B"
          fontSize={8}
          label={`${passed}/${ws.criteria.length}`}
        />
      </div>
      <p style={{ fontSize: 12.5, lineHeight: 1.6, color: '#C98A64', margin: '0 0 16px' }}>{ws.scenario}</p>

      <SectionLabel>ACCEPTANCE CRITERIA</SectionLabel>
      <ul style={{ listStyle: 'none', margin: '10px 0 16px', padding: 0 }}>
        {ws.criteria.map((c) => (
          <li key={c.label} className="ar-row" style={{ gap: 8, padding: '5px 0' }}>
            <Line d={c.state === 'pass' ? CHECK_PATH : CROSS_PATH} size={13} color={STATE_COLOR[c.state]} width={2.5} />
            <span style={{ fontSize: 11.5, color: '#C98A64' }}>
              {c.label}
              <span className="ar-sr-only">{c.state === 'pass' ? ' (met)' : ' (not met)'}</span>
            </span>
          </li>
        ))}
      </ul>

      <SectionLabel>INCIDENT LOG</SectionLabel>
      <div
        className="ar-mono"
        style={{
          marginTop: 8,
          background: '#0A0906',
          border: '1px solid rgba(255,106,61,.2)',
          borderRadius: 7,
          padding: 10,
          fontSize: 10.5,
          lineHeight: 1.65,
          color: '#A3826E',
        }}
      >
        {ws.incidentLog.map((l) => (
          <div key={l.text} style={l.error ? { color: '#EF4444' } : undefined}>
            {l.text}
          </div>
        ))}
      </div>
    </section>
  );
}

function CanvasPanel({ ws }: { ws: CaseWorkspace }) {
  return (
    <div style={{ position: 'relative', padding: '32px 20px', minHeight: 260 }}>
      <div style={{ position: 'relative', maxWidth: 600, margin: '0 auto' }}>
        <ol
          className="ar-row"
          style={{ listStyle: 'none', margin: 0, padding: 0, justifyContent: 'space-between', flexWrap: 'wrap', rowGap: 20 }}
        >
        {ws.resources.map((r) => {
          const color = STATE_COLOR[r.state];
          return (
            <li
              key={r.label}
              style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, width: 110 }}
            >
              <div
                style={{
                  width: 54,
                  height: 54,
                  borderRadius: 10,
                  background: '#0A0906',
                  border: `2px solid ${color}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Line d={r.icon} size={22} color={color} />
              </div>
              <span className="ar-mono" style={{ fontSize: 9.5, fontWeight: 600, color: '#FFD4B0', textAlign: 'center', textTransform: 'uppercase' }}>
                {r.label}
              </span>
              <span className="ar-mono" style={{ fontSize: 9, fontWeight: 700, color }}>
                {r.state === 'pass' ? 'HEALTHY' : 'FAILING'}
              </span>
            </li>
          );
        })}
        </ol>
      </div>
    </div>
  );
}

function CodePanel({ ws }: { ws: CaseWorkspace }) {
  return (
    <div className="ar-mono" style={{ padding: '18px 22px', fontSize: 11.5, lineHeight: 1.8, color: '#A3826E', overflow: 'auto' }}>
      {ws.terraform.map((l, i) => (
        <div
          key={i}
          style={{
            whiteSpace: 'pre',
            ...(l.muted ? { color: '#6B4A38' } : null),
            ...(l.note ? { color: '#EF4444', fontSize: 10 } : null),
            ...(l.flag ? { background: 'rgba(239,68,68,0.12)', margin: '0 -22px', padding: '2px 22px' } : null),
          }}
        >
          {l.text}
        </div>
      ))}
    </div>
  );
}

function OutputPanel({ ws }: { ws: CaseWorkspace }) {
  return (
    <div className="ar-mono" style={{ padding: '18px 22px', fontSize: 11.5, lineHeight: 1.85, color: '#A3826E' }}>
      {ws.output.map((l) => (
        <div key={l.text} style={{ color: STATE_COLOR[l.state] }}>
          {l.text}
        </div>
      ))}
      <div style={{ marginTop: 10, color: '#FFD4B0', fontWeight: 700 }}>
        {passedCount(ws.output)} / {ws.output.length} checks passed
      </div>
    </div>
  );
}

export function ArenaWorkspace({ arenaCase, workspace: ws }: { arenaCase: ArenaCase; workspace: CaseWorkspace }) {
  const [tab, setTab] = useState<Tab>('canvas');
  const diffColor = DIFFICULTY_COLOR[arenaCase.difficulty];

  return (
    <ArenaFrame
      unit="HANDLER UNIT · WD-03"
      meta={ws.session}
      guide={<ConsoleArcie caseNum={arenaCase.num} showingChecks={tab === 'output'} />}
    >
      <div
        className="ar-row"
        data-am-bar
        style={{
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
          padding: 'clamp(12px,1.4vw,16px) clamp(20px,3vw,40px)',
          borderBottom: '1px solid rgba(255,106,61,.2)',
        }}
      >
        <div className="ar-row" style={{ gap: 16, flexWrap: 'wrap' }}>
          <Link href={`/arena/archive/${arenaCase.slug}`} className="ar-row" style={{ gap: 6, fontSize: 12, color: '#A3826E' }}>
            <ArrowLeftIcon />
            <span>Back to case file</span>
          </Link>
          <span aria-hidden="true" style={{ width: 1, height: 16, background: 'rgba(255,106,61,.25)' }} />
          <h1 style={{ fontSize: 14, fontWeight: 700, color: '#FFD4B0' }}>{arenaCase.title}</h1>
          <span
            className="ar-mono"
            style={{ fontSize: 9, fontWeight: 700, color: diffColor, background: `${diffColor}1F`, padding: '3px 9px', borderRadius: 4, textTransform: 'uppercase' }}
          >
            {arenaCase.difficulty}
          </span>
        </div>
        {/* Run and Validate need the challenge engine's sandbox, so they stay inert for now. */}
        <div className="ar-row" style={{ gap: 10 }}>
          <span
            role="button"
            aria-disabled="true"
            style={{
              border: '1px solid rgba(255,106,61,.3)',
              color: '#FFD4B0',
              fontWeight: 600,
              fontSize: 12,
              padding: '7px 14px',
              borderRadius: 7,
              cursor: 'not-allowed',
            }}
          >
            Run
          </span>
          <span
            className="ar-btn"
            role="button"
            aria-disabled="true"
            style={{ fontSize: 12, padding: '7px 16px', borderRadius: 7 }}
          >
            Validate
          </span>
          <span aria-hidden="true" style={{ width: 1, height: 20, background: 'rgba(255,106,61,.25)', margin: '0 4px' }} />
          <ArenaAccount />
        </div>
      </div>
      <EmailVerificationBanner arena />

      <div
        className="ar-row"
        style={{ alignItems: 'stretch', gap: 20, flexWrap: 'wrap', padding: 'clamp(18px,2.4vw,26px) clamp(20px,3vw,40px)' }}
      >
        <ScenarioCard ws={ws} />

        <section className="ar-card" style={{ flex: '2 1 500px', minWidth: 'min(320px, 100%)', display: 'flex', flexDirection: 'column' }}>
          <div role="tablist" aria-label="Console views" className="ar-row" style={{ borderBottom: '1px solid rgba(255,106,61,.2)', padding: '0 6px', flexWrap: 'wrap' }}>
            {TABS.map((t) => {
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  id={`ar-tab-${t.id}`}
                  aria-selected={active}
                  aria-controls="ar-console-panel"
                  onClick={() => setTab(t.id)}
                  style={{
                    flex: '0 0 auto',
                    background: 'transparent',
                    border: 'none',
                    borderBottom: `2px solid ${active ? '#FF6A3D' : 'transparent'}`,
                    color: active ? '#FFD4B0' : '#A3826E',
                    fontWeight: active ? 700 : 600,
                    fontSize: 12,
                    padding: '12px 16px',
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                  }}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
          <div id="ar-console-panel" role="tabpanel" aria-labelledby={`ar-tab-${tab}`}>
            {tab === 'canvas' && <CanvasPanel ws={ws} />}
            {tab === 'code' && <CodePanel ws={ws} />}
            {tab === 'output' && <OutputPanel ws={ws} />}
          </div>
        </section>
      </div>

      <div
        className="ar-row ar-mono"
        style={{ justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', padding: '10px clamp(20px,3vw,40px) 18px', fontSize: 10, color: '#6B4A38' }}
      >
        <span>
          SANDBOX: <span style={{ color: '#F59E0B', fontWeight: 700 }}>{ws.sandbox.status}</span> · {ws.sandbox.resources} RESOURCES ·{' '}
          {ws.sandbox.region}
        </span>
        <span>EST. SANDBOX COST: {ws.sandbox.cost}</span>
      </div>
    </ArenaFrame>
  );
}
