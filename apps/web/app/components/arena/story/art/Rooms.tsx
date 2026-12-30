'use client';

// The twelve spaces. Each one is built only while you are in it or next door.
// Still scenery is welded by Static; boards painted from your own data and
// anything that moves sit outside it. Furniture stands on the SOLIDS in
// world.ts, so what you see is what stops you.

import type { ReactNode } from 'react';
import type { FaceName } from '../../arciePoses';
import { DOORS, type RoomId } from '../storyLogic';
import { Gallery, Shell } from './kit';
import { Atrium } from './spaces/Atrium';
import { Canteen } from './spaces/Canteen';
import { Archives } from './spaces/Archives';
import { Incident } from './spaces/Incident';
import { Intake } from './spaces/Intake';
import { Observatory } from './spaces/Observatory';
import { Quarantine } from './spaces/Quarantine';
import { Repair } from './spaces/Repair';
import { Review } from './spaces/Review';
import { Sorting } from './spaces/Sorting';
import { Theater } from './spaces/Theater';
import { Transit } from './spaces/Transit';
import type { SpaceProps } from './spaces/common';
import { Static } from './Static';

export type { OfficeRecords } from './spaces/common';

const SPACES: Partial<Record<RoomId, (props: SpaceProps) => ReactNode>> = {
  archives: Archives,
  theater: Theater,
  transit: Transit,
  intake: Intake,
  repair: Repair,
  canteen: Canteen,
  sorting: Sorting,
  quarantine: Quarantine,
  review: Review,
  observatory: Observatory,
};

/** Every space and gallery that needs building while you are where you are. */
export function Spaces({
  seen,
  face,
  ...props
}: SpaceProps & { seen: ReadonlySet<RoomId>; face: FaceName }) {
  // Welded scenery holds your cases, so a change in them builds it again.
  const cases = props.data.cases.map((c) => c.status).join();
  return (
    <>
      {seen.has('office') && (
        <group>
          <Static>
            {/* Its north wall is the office's own, with the monitors and doors. */}
            <Shell room="office" floor="#2A1D14" wall="#6B4A33" onFloor={props.onFloor} skip={['n']} />
          </Static>
          <Atrium face={face} still={props.still} />
        </group>
      )}
      {seen.has('wing') && <Incident still={props.still} />}
      {(Object.keys(SPACES) as RoomId[])
        .filter((id) => seen.has(id))
        .map((id) => {
          const Space = SPACES[id]!;
          return <Space key={`${id}-${cases}`} {...props} />;
        })}
      {DOORS.filter((d) => seen.has(d.a) || seen.has(d.b)).map((d) => (
        <Static key={`${d.a}-${d.b}`}>
          <Gallery door={d} onFloor={props.onFloor} />
        </Static>
      ))}
    </>
  );
}
