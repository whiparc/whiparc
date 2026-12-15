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

/**
 * The SIGNAL knob on the bezel's chin, from the "SIGNAL dial" board of the
 * Arena design canvas. A raised, solid knob: its ridged edge, smoked amber
 * ring, indicator and matte cap turn together as the screen scrolls
 * (`--ar-dial-turn`, set by ArenaScreen), while its cast shadow and light
 * stay put, so it reads as a physical dial turning under a fixed lamp.
 * Decorative only.
 */
export function SignalDial() {
  return (
    <div className="ar-dial" aria-hidden="true">
      <div className="ar-dial-turn">
        <div className="ar-dial-ring" />
        <span className="ar-dial-mark" />
        <div className="ar-dial-cap" />
      </div>
      <div className="ar-dial-light" />
    </div>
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
        <span className="ar-signal">SIGNAL</span>
        <SignalDial />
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
  shortUnit,
  meta = 'SESSION 0417 · UPTIME 02:14:09',
  shortMeta,
  metaColor,
  monoBody = false,
  footer,
  guide,
  children,
}: {
  unit: string;
  /** Shorter bezel labels for phones. Without them the full label stays. */
  shortUnit?: string;
  meta?: string;
  shortMeta?: string;
  metaColor?: string;
  monoBody?: boolean;
  footer?: ReactNode;
  /** Arcie, drawn over the whole window rather than inside the screen. */
  guide?: ReactNode;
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
              <span className={`ar-mono ar-bezel-label ${shortUnit ? 'ar-not-phone' : ''}`}>WHIPARC {unit}</span>
              {shortUnit && <span className="ar-mono ar-bezel-label ar-phone-only">{shortUnit}</span>}
            </div>
            <span
              className="ar-mono ar-bezel-meta ar-hide-narrow"
              style={metaColor ? { color: metaColor, fontWeight: 700, letterSpacing: '0.1em' } : undefined}
            >
              {meta}
            </span>
            {shortMeta && <span className="ar-mono ar-bezel-meta ar-phone-only">{shortMeta}</span>}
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
      {guide}
    </div>
  );
}
