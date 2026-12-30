'use client';

// Case Archives: walls of binders two catwalks high, ladders, a spiral stair,
// card catalogues, reading desks and a clerk's cart.

import { useMemo } from 'react';
import { Fan, Papers, TubeLight } from '../Ambient';
import { ConeLamp, Cyl, IRON, Ladder, Many, Pipe, Shell, SpiralStair, type Bit } from '../kit';
import { BRASS, BRASS_LIGHT, Block, LIGHT_OAK, MANILA, OAK, PAPER, Sign, WALNUT } from '../parts';
import { Balcony, Chair, Crt, Desk, DeskLamp, PaperStack } from '../props';
import { Static } from '../Static';
import { Lines, PI, mid, solids, type SpaceProps } from './common';

const BINDERS = ['#7A3B26', '#8A5A34', '#5E2A22', '#A8793A', '#6B5438', '#4A3222', '#9A6A48'];

/** Shelves full of binders along one wall, leaving the named stretches bare. */
function wallOfBooks(axis: 'x' | 'z', at: number, from: number, to: number, tops: number[], bare: Array<[number, number]>) {
  const books: Bit[] = [];
  const boards: Bit[] = [];
  const put = (along: number, y: number, size: [number, number, number], color: string, list: Bit[]) =>
    list.push(axis === 'x' ? { at: [along, y, at], size, color } : { at: [at, y, along], size: [size[2], size[1], size[0]], color });
  for (const base of tops) {
    for (let row = 0; row < 4; row += 1) {
      const y = base + row * 0.5;
      for (let p = from + 0.2, i = 0; p < to - 0.2; p += 0.15, i += 1) {
        // Above head height a doorway no longer matters.
        if (y < 3 && bare.some(([a, b]) => p > a && p < b)) continue;
        const seed = (i * 7 + row * 13 + Math.floor(base * 3)) % 11;
        const h = 0.34 + (seed % 3) * 0.035;
        if (i % 9 === 0) put(p, y + 0.22, [0.05, 0.5, 0.28], OAK, boards);
        else put(p, y + h / 2, [0.11, h, 0.22], BINDERS[(seed + row) % BINDERS.length], books);
        if (i % 4 === 0) put(p + 0.2, y - 0.03, [0.62, 0.05, 0.3], '#3B2A1E', boards);
      }
    }
  }
  return [books, boards];
}

export function Archives({ data, actorsRef, still, onFloor }: SpaceProps) {
  const s = solids('archives');
  const done = data.cases.filter((c) => c.status === 'solved').slice(0, 7);
  const walls = useMemo(() => {
    const tiers = [0.9, 3.4, 5];
    return [
      wallOfBooks('x', -0.82, -31, -13, tiers, [[-30, -26.8], [-21.6, -16.4]]),
      wallOfBooks('x', 12.82, -31, -13, tiers, [[-24.6, -21.4]]),
      wallOfBooks('z', -30.82, -1, 13, tiers, []),
      wallOfBooks('z', -13.18, -1, 13, tiers, [[4.4, 7.6]]),
    ];
  }, []);
  const books = useMemo(() => walls.flatMap((w) => w[0]), [walls]);
  const boards = useMemo(() => walls.flatMap((w) => w[1]), [walls]);
  const cabinets = [s.catalogue, s.stackNorth, s.stackSouth];
  const drawers = useMemo(() => {
    const out: Bit[] = [];
    const knobs: Bit[] = [];
    const { catalogue, stackNorth, stackSouth } = solids('archives');
    for (const r of [catalogue, stackNorth, stackSouth]) {
      const high = r === catalogue ? 1.3 : 1.75;
      for (let x = r.x0 + 0.22; x < r.x1 - 0.15; x += 0.34) {
        for (let y = 0.24; y < high - 0.1; y += 0.24) {
          for (const [z, out1] of [[r.z0 - 0.01, -0.02], [r.z1 + 0.01, 0.02]]) {
            out.push({ at: [x, y, z], size: [0.3, 0.2, 0.02], color: (Math.round(x * 7) + Math.round(y * 9)) % 6 === 0 ? '#8A6A44' : '#7A4E32' });
            knobs.push({ at: [x, y, z + out1], size: [0.11, 0.04, 0.02], color: '#E0B45A' });
          }
        }
      }
    }
    return [...out, ...knobs];
  }, []);
  const table = mid(s.table);
  const reading = mid(s.reading);
  const stair = mid(s.stair);
  return (
    <group>
      <Static>
        <Shell room="archives" floor="#3A2718" wall="#4A3022" onFloor={onFloor} />
        {cabinets.map((r) => {
          const m = mid(r);
          const high = r === s.catalogue ? 1.3 : 1.75;
          return (
            <group key={`${r.x0}-${r.z0}`}>
              <Block at={[m.x, high / 2, m.z]} size={[m.w, high, m.d]} color={WALNUT} radius={0.06} />
              <Block at={[m.x, high + 0.03, m.z]} size={[m.w + 0.1, 0.07, m.d + 0.1]} color={LIGHT_OAK} radius={0.03} />
              <PaperStack at={[m.x - m.w * 0.3, high + 0.07, m.z]} n={7} />
              <PaperStack at={[m.x + m.w * 0.25, high + 0.07, m.z]} n={4} />
            </group>
          );
        })}
        {/* Two catwalks round the upper shelves. */}
        {[2.9, 4.9].map((y) => (
          <group key={y}>
            <Balcony from={[-30.6, -1]} to={[-13.4, -1]} y={y} side={1} depth={0.9} />
            <Balcony from={[-30.6, 13]} to={[-13.4, 13]} y={y} side={-1} depth={0.9} />
            <Balcony from={[-31, -0.8]} to={[-31, 12.8]} y={y} side={-1} depth={0.9} />
          </group>
        ))}
        <SpiralStair at={[stair.x, 0, stair.z]} height={5} />
        <Cyl at={[stair.x, 5.4, stair.z]} r={0.16} h={0.8} color={BRASS} />
        <Ladder at={[-26.6, 0, -0.1]} height={3.3} />
        <Ladder at={[-30.1, 0, 6]} height={3.3} turn={PI / 2} />
        <Ladder at={[-18.5, 0, 12.1]} height={3.3} turn={PI} />
        <Ladder at={[-27, 2.9, -0.1]} height={2} />
        {/* The overhead file rail. */}
        {[-25, -19].map((x) => (
          <group key={x}>
            {[-0.25, 0.25].map((dx) => (
              <Block key={dx} at={[x + dx, 6.45, 6]} size={[0.07, 0.07, 13.6]} color={BRASS} />
            ))}
            {Array.from({ length: 22 }, (_, i) => (
              <Block key={i} at={[x, 6.4, -0.4 + i * 0.6]} size={[0.6, 0.04, 0.08]} color={IRON} />
            ))}
            {[1.5, 6.5, 10].map((z) => (
              <Block key={z} at={[x, 6.6, z + (x % 2)]} size={[0.42, 0.26, 0.5]} color="#8A6A44" radius={0.03} />
            ))}
          </group>
        ))}
        <Pipe points={[[-30.8, 6.3, 3], [-22, 6.6, 3.6], [-13.2, 6.3, 3]]} r={0.2} />
        <Pipe points={[[-30.8, 6.1, 9], [-22, 6.4, 8.4], [-13.2, 6.1, 9]]} r={0.14} />
        <Desk x={table.x} z={table.z} w={table.w} d={table.d} />
        <Desk x={reading.x} z={reading.z} w={reading.w} d={reading.d} />
        <Chair at={[reading.x + 0.4, 0, reading.z + 0.95]} turn={PI} />
        <Crt at={[reading.x - 0.6, 1.06, reading.z]} w={0.6} turn={0.3} color="#C9A87A" />
        <DeskLamp at={[table.x - 1.2, 0.82, table.z - 0.3]} turn={-0.4} />
        <DeskLamp at={[reading.x + 0.7, 0.82, reading.z - 0.2]} turn={2.4} />
        <PaperStack at={[table.x + 1.1, 0.82, table.z]} n={11} />
        <PaperStack at={[reading.x + 0.1, 0.82, reading.z]} n={6} />
        <Sign text="CASES" at={[table.x - 0.9, 0.55, s.table.z0 - 0.02]} turn={PI} size={[0.6, 0.16]} ground="#F4E8D0" ink="#2A1D14" />
        <Sign text="SECTOR 01" at={[table.x + 0.9, 0.55, s.table.z0 - 0.02]} turn={PI} size={[0.6, 0.16]} ground="#F4E8D0" ink="#2A1D14" />
        {done.map((c, i) => (
          <Block key={c.num} at={[table.x - 0.6 + (i % 4) * 0.42, 0.85, table.z - 0.2 + Math.floor(i / 4) * 0.4]} size={[0.32, 0.05, 0.26]} color={MANILA} turn={(i % 3) * 0.12} />
        ))}
        {/* The clerk's cart, two shelves of files. */}
        <group position={[-19.8, 0, 8.8]}>
          {[0.35, 0.85].map((y) => (
            <group key={y}>
              <Block at={[0, y, 0]} size={[1.1, 0.05, 0.6]} color={IRON} />
              {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                <Block key={i} at={[-0.42 + i * 0.14, y + 0.17, 0]} size={[0.1, 0.28 - (i % 3) * 0.03, 0.42]} color={i % 2 ? PAPER : MANILA} />
              ))}
            </group>
          ))}
          {[-0.54, 0.54].flatMap((x) => [-0.28, 0.28].map((z) => <Cyl key={`${x}${z}`} at={[x, 0.55, z]} r={0.02} h={0.95} color={BRASS_LIGHT} sides={8} />))}
          {[-0.5, 0.5].flatMap((x) => [-0.3, 0.3].map((z) => <Cyl key={`${x}${z}w`} at={[x, 0.09, z]} r={0.09} h={0.07} color={IRON} turn={[PI / 2, 0, 0]} />))}
        </group>
      </Static>
      <Many bits={books} />
      <Many bits={boards} />
      <Many bits={drawers} />
      <Lines title="OLD LEARNINGS" lines={done.length ? done.map((c) => `${String(c.num).padStart(2, '0')}  ${c.title}`) : ['Nothing filed yet.', 'Solve a case and it lands here.']} at={[-19, 1.95, -0.66]} turn={0} size={[2.2, 1.65]} />
      <Papers at={[-18, 0.84, 3.4]} still={still} />
      <TubeLight at={[-19, 3.9, 3.3]} still={still} actorsRef={actorsRef} />
      <Fan at={[-14, 2.3, -0.5]} still={still} />
      {[
        [-27, 6],
        [-19, 2],
        [-19, 9.5],
        [-24.5, 10.5],
      ].map(([x, z]) => (
        <ConeLamp key={`${x}-${z}`} at={[x, 3.7, z]} drop={3.1} shaft={2.2} />
      ))}
    </group>
  );
}
