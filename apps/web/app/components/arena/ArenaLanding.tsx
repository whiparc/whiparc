import { ArenaLink, WorkspaceLink } from './ArenaAccountLinks';
import { ArenaFrame } from './ArenaFrame';
import { ArenaNav } from './ArenaNav';
import { ProgressRing } from './ProgressRing';
import { CASES, DIFFICULTY_COLOR, LANDING_PREVIEW, solvedCount } from './arenaData';
import { FlameIcon, TerminalIcon, UsersIcon } from './icons';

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

export function ArenaLanding() {
  const solved = solvedCount();

  return (
    <ArenaFrame unit="DISPLAY UNIT · WD-01">
      <ArenaNav active="home" variant="landing" />

      <section className="ar-pad" style={{ paddingTop: 'clamp(40px,5vw,72px)', paddingBottom: 'clamp(24px,3vw,40px)', maxWidth: 720 }}>
        <div className="ar-row" style={{ gap: 8, fontSize: 11, fontWeight: 600, color: '#F59E0B', marginBottom: 18 }}>
          <span style={{ width: 7, height: 7, background: '#F59E0B', display: 'inline-block' }} />
          <span className="ar-mono">* OPEN SOURCE · DEVOPS ARENA *</span>
        </div>
        <h1
          style={{
            fontSize: 'clamp(32px,4vw,48px)',
            lineHeight: 1.1,
            fontWeight: 600,
            color: '#FFD4B0',
            marginBottom: 18,
            textShadow: '0 0 12px rgba(255,106,61,.3)',
          }}
        >
          <span style={{ display: 'block' }}>Debug real infra.</span>
          <span style={{ display: 'block', color: '#FF6A3D' }}>Not trivia.</span>
        </h1>
        <p style={{ fontSize: 15, lineHeight: 1.6, color: '#C98A64', maxWidth: 560, margin: '0 0 24px' }}>
          Whiparc Arena drops you into broken Terraform and Ansible, running in a live sandbox. Fix it, and a real
          validator checks the deployed resources — not your wording.
        </p>
        <div className="ar-row" style={{ gap: 12, flexWrap: 'wrap' }}>
          <ArenaLink href="/arena/challenges" className="ar-btn" style={{ fontSize: 13, padding: '11px 20px' }}>
            Try the Top 15 free
          </ArenaLink>
          <WorkspaceLink />
        </div>
        <p className="ar-mono" style={{ fontSize: 11, lineHeight: 1.6, color: '#A3826E', margin: '12px 0 0' }}>
          Advanced? Skip the cases and build your own infrastructure in the workspace.
        </p>
      </section>

      <div className="ar-card" style={{ margin: '0 clamp(20px,3vw,40px) 32px', overflow: 'hidden' }}>
        <div
          className="ar-row"
          style={{ justifyContent: 'space-between', padding: '10px 18px', borderBottom: '1px dashed rgba(255,106,61,.3)' }}
        >
          <span className="ar-mono" style={{ fontSize: 10, fontWeight: 700, color: '#A3826E', letterSpacing: '.05em' }}>
            CASE · PIPELINE-07 · SANDBOX: US-EAST-1
          </span>
          <span className="ar-mono" style={{ fontSize: 9, fontWeight: 700, color: '#EF4444' }}>
            ● FAILING
          </span>
        </div>
        <div
          className="ar-mono"
          style={{ padding: '18px 22px', fontSize: 12, lineHeight: 1.8, color: '#C98A64', overflowX: 'auto', whiteSpace: 'pre' }}
        >
          <div style={{ color: '#6B4A38' }}>{'resource "aws_security_group" "web" {'}</div>
          <div style={{ background: 'rgba(239,68,68,.1)', margin: '0 -22px', padding: '1px 22px', color: '#EF4444' }}>
            {'  ingress { from_port = 0, to_port = 65535, cidr_blocks = ["0.0.0.0/0"] }'}
          </div>
          <div style={{ color: '#EF4444', fontSize: 10, marginTop: 2 }}>
            {'  // validator: open to the world on a public subnet'}
          </div>
          <div style={{ color: '#6B4A38' }}>{'}'}</div>
        </div>
      </div>

      <div className="ar-pad ar-feature-grid" style={{ paddingBottom: 32 }}>
        {FEATURES.map((f) => (
          <div key={f.title} className="ar-card" style={{ padding: 20 }}>
            {f.icon}
            <h3 style={{ fontSize: 14, marginTop: 14, color: '#FFD4B0' }}>{f.title}</h3>
            <p style={{ fontSize: 12, color: '#A3826E', lineHeight: 1.55, margin: '8px 0 0' }}>{f.body}</p>
          </div>
        ))}
      </div>

      <section className="ar-pad" style={{ paddingBottom: 'clamp(28px,3.5vw,44px)' }}>
        <div className="ar-row" style={{ justifyContent: 'space-between', marginBottom: 16 }}>
          <div className="ar-row" style={{ gap: 16 }}>
            <h2 style={{ fontSize: 19, color: '#FFD4B0' }}>* WHIPARC TOP 15 *</h2>
            <ProgressRing done={solved} total={CASES.length} size={46} label={`${solved}/${CASES.length}`} />
          </div>
          <ArenaLink href="/arena/challenges" className="ar-mono" style={{ fontSize: 12, color: '#FF6A3D', fontWeight: 700 }}>
            SEE ALL {CASES.length} →
          </ArenaLink>
        </div>
        <div className="ar-card" style={{ overflow: 'hidden' }}>
          {LANDING_PREVIEW.map((c) => (
            <div
              key={c.slug}
              className="ar-row ar-table-row"
              style={{ justifyContent: 'space-between', padding: '13px 20px', borderBottomColor: 'rgba(255,106,61,.18)' }}
            >
              <div className="ar-row" style={{ gap: 14 }}>
                <span style={{ fontSize: 13, fontWeight: 600, color: '#FFD4B0' }}>{c.title}</span>
                <span className="ar-mono ar-hide-narrow" style={{ fontSize: 10, color: '#A3826E', textTransform: 'uppercase' }}>
                  {c.category}
                </span>
              </div>
              <div className="ar-row" style={{ gap: 18 }}>
                <span className="ar-mono" style={{ fontSize: 11, fontWeight: 700, color: DIFFICULTY_COLOR[c.difficulty] }}>
                  {c.difficulty}
                </span>
                <span className="ar-mono" style={{ fontSize: 11, fontWeight: 700, color: '#F59E0B', width: 60, textAlign: 'right' }}>
                  {c.points} pts
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="ar-row" style={{ justifyContent: 'center', paddingBottom: 20, fontSize: 10, color: '#6B4A38' }}>
        <span>▌ CASE ARCHIVE SYNCED — WHIPARC CORE BSL · CLI MIT</span>
      </div>
    </ArenaFrame>
  );
}
