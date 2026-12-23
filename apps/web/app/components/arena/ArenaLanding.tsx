'use client';

import { ArenaLink, WorkspaceLink } from './ArenaAccountLinks';
import { ArenaFrame } from './ArenaFrame';
import { ArenaNav } from './ArenaNav';
import { ArcieDock, ArcieHero, ArcieSpot, ArcieStage, HeroBubble, SectionBubble, SoundToggle } from './ArcieStage';
import { ProgressRing } from './ProgressRing';
import { useArenaCases } from './arenaCases';
import { CASES, DIFFICULTY_COLOR, LANDING_PREVIEW, solvedCount } from './arenaData';
import { FlameIcon, TerminalIcon, UsersIcon } from './icons';
import './landing.css';

const FEATURES = [
  {
    icon: <TerminalIcon />,
    title: 'Real sandbox, not string matching',
    body: 'Every challenge runs against resources actually deployed in LocalStack.',
  },
  {
    icon: <FlameIcon size={20} />,
    title: 'A problem of the day',
    body: 'One fresh scenario drops daily once the Top 15 is live.',
  },
  {
    icon: <UsersIcon />,
    title: 'Community-authored challenges',
    body: 'Open source at the core — add a scenario, a validator, a category.',
  },
];

/** The dashed path he walks in along. */
function Trail({ side }: { side: 'left' | 'right' }) {
  return (
    <svg className={`al-trail al-trail-${side}`} width="170" height="130" viewBox="0 0 170 130" aria-hidden="true">
      <path
        d={side === 'left' ? 'M0 30 C60 10 120 20 170 120' : 'M170 30 C110 10 50 20 0 120'}
        fill="none"
        stroke="rgba(255,106,61,.32)"
        strokeWidth="2"
        strokeDasharray="2 9"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function ArenaLanding() {
  const { cases } = useArenaCases();
  const solved = solvedCount(cases);

  return (
    <ArenaFrame unit="DISPLAY UNIT · WD-01" shortUnit="WD-01" shortMeta="SESSION 0417">
      <ArcieStage>
        <ArenaNav active="home" variant="landing" />

        <section className="al-hero">
          <div className="al-halo" aria-hidden="true" />
          <div className="al-floor" aria-hidden="true" />

          <div className="al-hero-left">
            <div className="al-say">
              <span className="al-say-text ar-mono">
                <span className="al-say-dot" aria-hidden="true" />
                SAY HI. ARCIE&apos;S WATCHING.
              </span>
              <SoundToggle />
            </div>
            <h1 className="al-h1">
              <span>Debug </span>
              <span>real infra. </span>
              <span className="al-accent">Not trivia.</span>
            </h1>
          </div>

          <div className="al-hero-center">
            <div className="al-hero-bubble-wrap">
              <HeroBubble />
            </div>
            <ArcieHero />
          </div>

          <div className="al-hero-right">
            <p className="al-lead">
              Broken Terraform and Ansible, running in a live sandbox. Fix it, and a real validator checks what you
              deployed, not your wording.
            </p>
            <div className="al-actions">
              <ArenaLink href="/arena/challenges" className="al-btn-p">
                <span>Try the Top 15 free</span>
                <span aria-hidden="true">→</span>
              </ArenaLink>
              <WorkspaceLink className="al-btn-o" />
            </div>
            <p className="al-note ar-mono">Advanced? Build your own infra on the canvas, outside the cases.</p>
          </div>
        </section>

        <div className="al-scroll-hint ar-mono">
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#FF6A3D"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M6 9l6 6 6-6" />
          </svg>
          <span>SCROLL · ARCIE WILL SHOW YOU AROUND</span>
        </div>

        <div className="al-sec al-sec-wide-first al-sec-case" data-arcie="case">
          <div className="al-mid">
            <div className="ar-card" style={{ overflow: 'hidden' }}>
              <div
                className="ar-row"
                style={{
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '10px 18px',
                  borderBottom: '1px dashed rgba(255,106,61,.3)',
                }}
              >
                <span className="ar-mono" style={{ fontSize: 10, fontWeight: 700, color: '#A3826E', letterSpacing: '.05em' }}>
                  CASE · PIPELINE-07 · SANDBOX: US-EAST-1
                </span>
                <span className="ar-mono" style={{ fontSize: 9, fontWeight: 700, color: '#EF4444', whiteSpace: 'nowrap' }}>
                  ● FAILING
                </span>
              </div>
              <div className="al-code ar-mono">
                <div style={{ color: '#6B4A38' }}>{'resource "aws_security_group" "web" {'}</div>
                <div
                  style={{ background: 'rgba(239,68,68,.1)', margin: '0 -22px', padding: '1px 22px', color: '#EF4444', whiteSpace: 'pre' }}
                >
                  {'  ingress { from_port = 0, to_port = 65535, cidr_blocks = ["0.0.0.0/0"] }'}
                </div>
                <div style={{ color: '#EF4444', fontSize: 10, marginTop: 2 }}>
                  {'  // validator: open to the world on a public subnet'}
                </div>
                <div style={{ color: '#6B4A38' }}>{'}'}</div>
              </div>
            </div>
          </div>
          <div className="al-lane">
            <Trail side="left" />
            <SectionBubble id="case" />
            <ArcieSpot id="case" />
          </div>
        </div>

        <div className="al-sec al-sec-lane-first" data-arcie="how">
          <div className="al-lane">
            <Trail side="right" />
            <SectionBubble id="how" />
            <ArcieSpot id="how" />
          </div>
          <div className="al-mid al-cards">
            {FEATURES.map((f) => (
              <div key={f.title} className="ar-card">
                {f.icon}
                <h3>{f.title}</h3>
                <p>{f.body}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="al-sec al-sec-wide-first" data-arcie="top">
          <div>
            <div className="al-top-head">
              <div className="al-top-title">
                <h2>* WHIPARC TOP 15 *</h2>
                <ProgressRing done={solved} total={CASES.length} size={46} label={`${solved}/${CASES.length}`} />
              </div>
              <ArenaLink href="/arena/challenges" className="al-see-all ar-mono">
                SEE ALL {CASES.length} →
              </ArenaLink>
            </div>
            <div className="ar-card" style={{ overflow: 'hidden' }}>
              {LANDING_PREVIEW.map((c) => (
                <div key={c.slug} className="al-case">
                  <div className="al-case-main">
                    <span className="al-case-title">{c.title}</span>
                    <span className="al-case-meta ar-mono">
                      {c.category}
                      <span className="al-case-meta-diff">
                        {' · '}
                        <span style={{ color: DIFFICULTY_COLOR[c.difficulty] }}>{c.difficulty}</span>
                      </span>
                    </span>
                  </div>
                  <div className="al-case-side ar-mono">
                    <span className="al-case-diff" style={{ color: DIFFICULTY_COLOR[c.difficulty] }}>
                      {c.difficulty}
                    </span>
                    <span className="al-case-pts">{c.points} pts</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="al-lane">
            <Trail side="left" />
            <SectionBubble id="top" />
            <ArcieSpot id="top" />
          </div>
        </div>

        <div className="al-sync">▌ CASE ARCHIVE SYNCED — WHIPARC CORE BSL · CLI MIT</div>

        {/* Last, so that it can stick to the bottom of the screen all the way up. */}
        <ArcieDock />
      </ArcieStage>
    </ArenaFrame>
  );
}
