'use client';

import { useEffect, useRef, type ReactNode } from 'react';

// SIGNAL dial turn, from the "SIGNAL dial" board of the Arena design canvas:
// it rests at -135deg and turns 0.4deg per pixel scrolled (one full turn per
// 900px), easing toward that angle each frame so it feels weighty.
const REST_DEG = -135;
const DEG_PER_PX = 0.4;
const EASE = 0.2;
// Close enough to stop animating, in degrees.
const SETTLED = 0.05;

/**
 * The scrolling surface inside the CRT screen. The bezel stays fixed to the
 * viewport and only this layer scrolls, like a page on a monitor. While it
 * scrolls, it turns every SIGNAL dial on the bezel by writing
 * `--ar-dial-turn` on the enclosing `.ar-bezel`.
 */
export function ArenaScreen({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const screen = ref.current;
    if (!screen) return;
    const bezel = screen.closest<HTMLElement>('.ar-bezel');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const targetAngle = () => REST_DEG + screen.scrollTop * DEG_PER_PX;

    let angle = targetAngle();
    let frame = 0;
    const apply = () => bezel?.style.setProperty('--ar-dial-turn', `${angle}deg`);

    const step = () => {
      const target = targetAngle();
      angle += (target - angle) * EASE;
      if (Math.abs(target - angle) < SETTLED) angle = target;
      apply();
      frame = angle === target ? 0 : requestAnimationFrame(step);
    };
    const onScroll = () => {
      if (reducedMotion.matches) {
        angle = targetAngle();
        apply();
      } else if (!frame) {
        frame = requestAnimationFrame(step);
      }
    };

    // Start at the angle for wherever the screen is already scrolled to.
    apply();
    screen.addEventListener('scroll', onScroll, { passive: true });
    // The page itself never scrolls, so give the screen focus: arrow keys,
    // Page Up/Down and Space then scroll it without a click first.
    if (document.activeElement === document.body) screen.focus({ preventScroll: true });

    return () => {
      screen.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div ref={ref} className="ar-content" tabIndex={0} role="region" aria-label="Screen">
      {children}
    </div>
  );
}
