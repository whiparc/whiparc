'use client';

import { useEffect, useRef, type ReactNode } from 'react';

// How far the SIGNAL dial turns per pixel scrolled: one full turn per 720px.
const DEG_PER_PX = 0.5;
// How long the dial keeps its "turning" glow after the last scroll event.
const SETTLE_MS = 160;

/**
 * The scrolling surface inside the CRT screen. The bezel stays fixed to the
 * viewport and only this layer scrolls, like a page on a monitor. While it
 * scrolls, it turns every SIGNAL dial on the bezel by writing
 * `--ar-dial-turn` (and `data-dial-turning`) on the enclosing `.ar-bezel`.
 */
export function ArenaScreen({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const screen = ref.current;
    if (!screen) return;
    const bezel = screen.closest<HTMLElement>('.ar-bezel');
    let frame = 0;
    let settle: ReturnType<typeof setTimeout> | undefined;

    const turn = () => {
      frame = 0;
      bezel?.style.setProperty('--ar-dial-turn', `${screen.scrollTop * DEG_PER_PX}deg`);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(turn);
      if (bezel) bezel.dataset.dialTurning = 'true';
      clearTimeout(settle);
      settle = setTimeout(() => {
        if (bezel) delete bezel.dataset.dialTurning;
      }, SETTLE_MS);
    };

    screen.addEventListener('scroll', onScroll, { passive: true });
    // The page itself never scrolls, so give the screen focus: arrow keys,
    // Page Up/Down and Space then scroll it without a click first.
    if (document.activeElement === document.body) screen.focus({ preventScroll: true });

    return () => {
      screen.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
      clearTimeout(settle);
    };
  }, []);

  return (
    <div ref={ref} className="ar-content" tabIndex={0} role="region" aria-label="Screen">
      {children}
    </div>
  );
}
