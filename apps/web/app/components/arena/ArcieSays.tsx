'use client';

import { useMotionValue } from 'framer-motion';
import { Arcie } from './Arcie';
import { composePose, type ArmsName, type FaceName } from './arciePoses';
import './arcieSays.css';

/** Arcie drawn in the page flow, holding still. */
export function ArcieStill({ arms = 'rest', face = 'smile', width = 70 }: { arms?: ArmsName; face?: FaceName; width?: number }) {
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  return (
    <div className="ar-arcie-still" style={{ width }}>
      <Arcie pose={composePose(arms, face, false)} gaze={{ x, y }} label="Arcie" still />
    </div>
  );
}

/** The inline Arcie with a speech bubble beside him. */
export function ArcieSays({
  label,
  line,
  arms = 'rest',
  face = 'talk',
  width = 70,
  bubbleWidth = 300,
}: {
  label: string;
  line: string;
  arms?: ArmsName;
  face?: FaceName;
  width?: number;
  bubbleWidth?: number;
}) {
  return (
    <div className="ar-says">
      <ArcieStill arms={arms} face={face} width={width} />
      <div className="ar-says-bubble" style={{ maxWidth: bubbleWidth }} role="status">
        <b>ARCIE · {label}</b>
        {line}
        <span className="ar-says-tail" aria-hidden="true" />
      </div>
    </div>
  );
}
