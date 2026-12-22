// Arcie's behaviour rules, kept free of React and the DOM so they can be tested.
// Timings and lines come from the Arcie spec board of the Arena design canvas.

export type SectionId = 'case' | 'how' | 'top';
export type Place = 'hero' | SectionId;

/** The landing sections Arcie visits, top to bottom. */
export const SECTION_ORDER: SectionId[] = ['case', 'how', 'top'];

export type IdleAction = 'wave' | 'tune' | 'stretch' | 'peek' | 'channel';

export const IDLE_ACTIONS: IdleAction[] = ['wave', 'tune', 'stretch', 'peek', 'channel'];

/** He waves this long on first load. */
export const INTRO_MS = 3000;
/** The cursor has to rest this long before an idle action starts. */
export const IDLE_AFTER_MS = 5000;
/** How long one idle action plays. */
export const IDLE_ACTION_MS = 4000;
/** Part of the channel action spent on test bars before his face returns. */
export const CHANNEL_BARS_MS = 2200;
/** How long a walk between two places takes. */
export const WALK_MS = 1200;
/** About eight walk frames a second. */
export const WALK_FRAME_MS = 125;

const GREETING = "Oh, a visitor. I'm Arcie. Scroll down and I'll show you around.";

export const HERO_LINES: Record<IdleAction | 'watch', string> = {
  watch: GREETING,
  wave: GREETING,
  tune: "Hold on. The signal's a bit fuzzy today.",
  stretch: "Still there? I'll just stretch, then.",
  peek: 'Where did your cursor go?',
  channel: 'Nothing good on. Might as well fix some infra.',
};

export const SECTION_LINES: Record<SectionId, { label: string; text: string }> = {
  case: {
    label: 'ARCIE · CASE PIPELINE-07',
    text: 'This one lets the whole internet in, on every port. Bold. Your job is to close it.',
  },
  how: {
    label: 'ARCIE · HOW IT WORKS',
    text: 'A real sandbox. I check what you actually deployed, not how nicely you describe it.',
  },
  top: {
    label: 'ARCIE · TOP 15',
    text: "Fifteen cases, six closed. Start with the easy ones. I'll try not to laugh.",
  },
};

/** What he says from the phone corner before the first section arrives. */
export const DOCKED_LINE = "Scroll on. I'll be down here if you need me.";

/** A random idle action, never the one that just played. */
export function nextIdleAction(previous: IdleAction | null, random: () => number = Math.random): IdleAction {
  const choices = IDLE_ACTIONS.filter((a) => a !== previous);
  return choices[Math.min(choices.length - 1, Math.floor(random() * choices.length))];
}

/** Blinks come at a random gap of 3 to 6 seconds. */
export function blinkGap(random: () => number = Math.random): number {
  return 3000 + random() * 3000;
}

const clamp = (v: number) => Math.max(-1, Math.min(1, v));

/**
 * Pupil offset toward a point, given its distance from Arcie's face in pixels.
 * The pupils move at most 4 units sideways and 3.5 up or down.
 */
export function gazeToward(dx: number, dy: number, viewWidth: number, viewHeight: number): { x: number; y: number } {
  return {
    x: clamp(dx / Math.max(1, viewWidth * 0.3)) * 4,
    y: clamp(dy / Math.max(1, viewHeight * 0.45)) * 3.5,
  };
}

/**
 * Which place Arcie belongs at. `tops` and `heights` describe each section's
 * spot relative to the top of the visible screen. A section takes over once
 * most of its spot has scrolled into view; the last such one wins, so he also
 * walks back when the page is scrolled up.
 */
export function placeFor(
  scrollTop: number,
  viewHeight: number,
  spots: Array<{ id: SectionId; top: number; height: number }>,
): Place {
  if (scrollTop < 40) return 'hero';
  let place: Place = 'hero';
  for (const spot of spots) {
    if (spot.top + spot.height * 0.65 <= viewHeight) place = spot.id;
  }
  return place;
}

// The other Arena screens have their own, slower idle round.

/** No input for this long before he starts. */
export const SCREEN_IDLE_AFTER_MS = 7000;
/** Then one action this often. */
export const SCREEN_IDLE_STEP_MS = 4500;

/** A line he says once, after this long without input, while his idle actions stay silent. */
export interface Nudge<T> {
  afterMs: number;
  moment: T;
}

/** The latest nudge due after `restedMs` without input, or null before the first. */
export function nudgeAt<T>(restedMs: number, nudges: ReadonlyArray<Nudge<T>> | undefined): number | null {
  if (!nudges) return null;
  let due: number | null = null;
  nudges.forEach((n, i) => {
    if (restedMs >= n.afterMs && (due === null || n.afterMs >= nudges[due].afterMs)) due = i;
  });
  return due;
}

/** How long a nudge stays on screen. */
export const NUDGE_SHOWN_MS = 8000;

/** Which idle action is due after `restedMs` without input, in order; null while not idle. */
export function idleTurn(restedMs: number, count: number): number | null {
  if (count <= 0 || restedMs < SCREEN_IDLE_AFTER_MS) return null;
  return Math.floor((restedMs - SCREEN_IDLE_AFTER_MS) / SCREEN_IDLE_STEP_MS) % count;
}
