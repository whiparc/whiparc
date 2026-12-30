'use client';

import { saveArcie, useArcieLive } from './arcieLive';
import { useArcieStore } from './arcieStore';

/** The mute button. Bubbles always show; the voice is off until turned on. */
export function ArcieSound({ className, name = "Turn Arcie's voice on or off" }: { className: string; name?: string }) {
  const soundOn = useArcieStore((s) => s.soundOn);
  return (
    <button
      type="button"
      className={className}
      onClick={() => {
        useArcieStore.setState({ soundOn: !soundOn });
        // Signed in, the choice is kept with the account.
        if (useArcieLive.getState().token) void saveArcie({ voice_on: !soundOn });
      }}
      aria-pressed={soundOn}
      aria-label={name}
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke={soundOn ? '#FF6A3D' : '#FFD4B0'}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M11 5L6 9H3v6h3l5 4z" />
        <path d={soundOn ? 'M15.5 8.5a5 5 0 010 7M19 5a10 10 0 010 14' : 'M22 9l-6 6M16 9l6 6'} />
      </svg>
      <span>{soundOn ? 'SOUND ON' : 'SOUND OFF'}</span>
    </button>
  );
}
