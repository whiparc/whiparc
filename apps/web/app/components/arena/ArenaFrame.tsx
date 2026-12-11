import type { ReactNode } from 'react';
import { barlowFont, jetBrainsMonoFont, spaceGroteskFont } from '../../fonts';
import { ArenaScreen } from './ArenaScreen';
import './arena.css';

// The stroked "W" drawn on the bezel in the Arena design canvas.
function BezelMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 26 26" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M3 5L8 21L12 9" stroke="#F5F5F6" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M9 21L13 9L17 21" stroke="#FF6A3D" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M13 9L18 21L23 5" stroke="#F5F5F6" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function SignalFooter() {
  return (
    <div
      className="ar-row ar-bezel-bottom"
      style={{ justifyContent: 'space-between' }}
      aria-hidden="true"
    >
      <div className="ar-row" style={{ gap: 12 }}>
        <div className="ar-knob" />
        <div className="ar-knob" />
        <div className="ar-knob" />
      </div>
      <div className="ar-row" style={{ gap: 10 }}>
        <span className="ar-mono" style={{ fontSize: 9, color: '#6B4A38', letterSpacing: '.08em' }}>
          SIGNAL
        </span>
        <div className="ar-dial">
          <i />
        </div>
      </div>
    </div>
  );
}

/**
 * The display-unit bezel and CRT screen every Arena screen sits in. The bezel
 * is pinned to the browser viewport and never scrolls; the page content
 * scrolls inside the screen (see ArenaScreen), and the SIGNAL dial turns
 * with it. `unit` is the label on the bezel (for example "DISPLAY UNIT · WD-01").
 */
export function ArenaFrame({
  unit,
  meta = 'SESSION 0417 · UPTIME 02:14:09',
  metaColor,
  monoBody = false,
  footer,
  children,
}: {
  unit: string;
  meta?: string;
  metaColor?: string;
  monoBody?: boolean;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      className={`ar-root ${monoBody ? 'ar-mono' : ''} ${spaceGroteskFont.variable} ${barlowFont.variable} ${jetBrainsMonoFont.variable}`}
    >
      <div className="ar-wrap">
        <div className="ar-bezel">
          <div className="ar-screw" style={{ left: 12 }} />
          <div className="ar-screw" style={{ right: 12 }} />

          <div className="ar-row ar-bezel-top" style={{ justifyContent: 'space-between', gap: 12 }}>
            <div className="ar-row" style={{ gap: 9 }}>
              <BezelMark />
              <span className="ar-mono ar-bezel-label">WHIPARC {unit}</span>
            </div>
            <span
              className="ar-mono ar-bezel-meta ar-hide-narrow"
              style={metaColor ? { color: metaColor, fontWeight: 700, letterSpacing: '0.1em' } : undefined}
            >
              {meta}
            </span>
          </div>

          <div className="ar-screen">
            <div className="ar-screen-grid" />
            <div className="ar-screen-scan" />
            <div className="ar-screen-vig" />
            <ArenaScreen>{children}</ArenaScreen>
          </div>

          {footer ?? <SignalFooter />}
        </div>
      </div>
    </div>
  );
}
