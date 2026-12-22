'use client';

import { useState } from 'react';
import { ArenaFrame } from './ArenaFrame';
import { ArenaNav } from './ArenaNav';
import { HandleForm, type HandleMoment } from './HandleForm';
import { HandleArcie } from './screenGuides';
import { SKIP_KEY } from './handleLogic';
import { useArenaMe } from './arenaApi';

/** Remember "Not now" for this visit, so the gate lets the player into the case file. */
export function skipHandleForNow() {
  try {
    window.sessionStorage.setItem(SKIP_KEY, '1');
  } catch {
    // Private mode: the form simply shows again next time.
  }
}

export function handleWasSkipped(): boolean {
  try {
    return window.sessionStorage.getItem(SKIP_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * First visit: pick a public handle before the first case opens. It is the
 * "Pick your handle" screen of the design canvas. The Arcie lane sits on the
 * left, as drawn, and the form on the right.
 */
export function ArenaHandle() {
  const me = useArenaMe((s) => s.me);
  const [moment, setMoment] = useState<HandleMoment>('pick');

  return (
    <ArenaFrame unit="DISPLAY UNIT · WD-02" guide={<HandleArcie moment={moment} />}>
      <ArenaNav active="archive" variant="player" stats={{ streak: me?.streak.current ?? 0, points: me?.points.season ?? 0 }} />
      <div
        className="ar-pad"
        style={{ display: 'flex', justifyContent: 'center', padding: 'clamp(28px,4vw,56px) clamp(16px,3vw,40px) clamp(32px,4vw,56px)' }}
      >
        <div style={{ flex: '0 1 560px', minWidth: 0 }}>
          <HandleForm
            mode="pick"
            me={me}
            rankLabel="—"
            pointsLabel="0 PTS"
            onMoment={setMoment}
            onSkip={skipHandleForNow}
          />
        </div>
      </div>
    </ArenaFrame>
  );
}
