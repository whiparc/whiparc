'use client';

// The rooms off the office: old learnings, the streak, the top scorers, your
// personnel file and the map of cases. Everything on their walls comes from the
// player's own data.

import { useMemo, type ReactNode, type RefObject } from 'react';
import type { Actors } from '../StoryScene';
import { ROOMS, type Point, type RoomId, type Target } from '../storyLogic';
import { Cat, Fan, Papers, TubeLight } from './Ambient';
import { Cabinet, PanelledWall } from './Office';
import { BRASS, BRASS_LIGHT, Block, ContactShadow, Floor, LIGHT_OAK, MANILA, MONO, OXBLOOD, PAPER, Sign, Surface } from './parts';
import { Static } from './Static';
import { noticeBoard, planks, streakBoard } from './textures';

export interface OfficeRecords {
  handle: string;
  points: number;
  rank: number | null;
  solved: number;
  badges: number;
  plan: string;
  streak: { current: number; best: number; week: boolean[] };
  activity: number[];
  cases: Array<{ num: number; title: string; status: 'solved' | 'current' | 'locked' }>;
  scorers: Array<{ rank: number; handle: string; points: number }> | null;
}

/** What you can walk up to and use in these rooms. */
export const ROOM_TARGETS: Array<Target & { room: RoomId; prompt: string }> = [
  { id: 'records', room: 'records', at: [-7, 1.95, 1.25], reach: 5, size: 1.1, prompt: 'Read the old learnings' },
  { id: 'cat', room: 'records', at: [-9.95, 1.52, 4.4], reach: 2.6, prompt: 'Pet the cat' },
  { id: 'streak', room: 'streak', at: [10.35, 2.0, 4.4], reach: 5.5, size: 1.4, prompt: 'Check your streak' },
  { id: 'scorers', room: 'scorers', at: [0, 2.3, 14.55], reach: 6, size: 1.4, prompt: 'Look at the top scorers' },
  { id: 'profile', room: 'profile', at: [-10.95, 2.0, 11.1], reach: 5, size: 1.1, prompt: 'Open your personnel file' },
  { id: 'map', room: 'map', at: [7.5, 0.95, 11.1], reach: 3.2, prompt: 'Study the case map' },
  { id: 'map-wall', room: 'map', at: [10.95, 2.1, 11.1], reach: 6, size: 1.3, prompt: 'Study the case map' },
];

const HEIGHT = 3.9;
const PI = Math.PI;

/** A wall along one axis, with a doorway cut in it where `gap` says. */
function Wall({ axis, at, from, to, turn, gap }: { axis: 'x' | 'z'; at: number; from: number; to: number; turn: number; gap?: [number, number] }) {
  const map = useMemo(() => planks('#5A3E2B', [0.9, 1]), []);
  const place = (along: number, y = 0): [number, number, number] => (axis === 'x' ? [along, y, at] : [at, y, along]);
  const spans: Array<[number, number]> = gap ? [[from, gap[0]], [gap[1], to]] : [[from, to]];
  const top = 2.3;
  return (
    <group>
      {spans.map(([a, b]) => (
        <PanelledWall key={a} from={place((a + b) / 2)} width={b - a} turn={turn} />
      ))}
      {gap && (
        <Surface at={place((gap[0] + gap[1]) / 2, (HEIGHT + top) / 2)} size={[gap[1] - gap[0], HEIGHT - top]} turn={[0, turn, 0]} map={map} />
      )}
    </group>
  );
}

/** A brass frame round a doorway, with the room's name over each side. */
function Frame({ x, z, across, names }: { x: number; z: number; across: boolean; names: [string, string] }) {
  const width = across ? 1.2 : 1.4;
  return (
    <group position={[x, 0, z]} rotation={[0, across ? PI / 2 : 0, 0]}>
      <Block at={[-width / 2, 1.15, 0]} size={[0.08, 2.3, 0.14]} color={BRASS} />
      <Block at={[width / 2, 1.15, 0]} size={[0.08, 2.3, 0.14]} color={BRASS} />
      <Block at={[0, 2.3, 0]} size={[width + 0.08, 0.08, 0.14]} color={BRASS} />
      <Sign text={names[0]} at={[0, 2.52, -0.08]} turn={PI} size={[1.1, 0.2]} />
      <Sign text={names[1]} at={[0, 2.52, 0.08]} size={[1.1, 0.2]} />
    </group>
  );
}

/** Floor and ceiling of a room, wall to wall. */
export function Shell({ id, onFloor }: { id: RoomId; onFloor: (p: Point) => void }) {
  const { x0, x1, z0, z1 } = ROOMS[id].rect;
  const floor = useMemo(() => planks('#2A1D14', [(x1 - x0) / 1.4, 1.6]), [x0, x1]);
  return (
    <group>
      <Floor x={(x0 + x1) / 2} z={(z0 + z1) / 2} width={x1 - x0} depth={z1 - z0} map={floor} onFloor={onFloor} />
      <mesh position={[(x0 + x1) / 2, HEIGHT, (z0 + z1) / 2]} rotation={[PI / 2, 0, 0]}>
        <planeGeometry args={[x1 - x0, z1 - z0]} />
        <meshStandardMaterial color="#1C130D" roughness={1} />
      </mesh>
    </group>
  );
}

/** A painted board on a wall, in a brass frame. */
function Board({ at, turn, size, map }: { at: [number, number, number]; turn: number; size: [number, number]; map: import('three').Texture }) {
  const [w, h] = size;
  return (
    <group position={at} rotation={[0, turn, 0]}>
      <Block at={[0, 0, 0]} size={[w + 0.14, h + 0.14, 0.06]} color={BRASS} />
      <mesh position={[0, 0, 0.04]} userData={{ dynamic: true }}>
        <planeGeometry args={size} />
        <meshBasicMaterial map={map} toneMapped={false} color="#E8E0D0" />
      </mesh>
    </group>
  );
}

function Table({ at, width, depth, cloth = OXBLOOD }: { at: [number, number]; width: number; depth: number; cloth?: string }) {
  const [x, z] = at;
  return (
    <group>
      <ContactShadow at={[x, 0.012, z]} size={[width * 1.4, depth * 1.7]} />
      <Block at={[x, 0.79, z]} size={[width, 0.09, depth]} color={LIGHT_OAK} radius={0.03} />
      <Block at={[x, 0.37, z]} size={[width - 0.2, 0.74, depth - 0.2]} color="#4A3222" />
      <Block at={[x, 0.838, z]} size={[width - 0.3, 0.008, depth - 0.24]} color={cloth} />
    </group>
  );
}

const mark = { solved: '✓', current: '▶', locked: '✕' };

function Records({ data, actorsRef, still }: { data: OfficeRecords; actorsRef: RefObject<Actors>; still: boolean }) {
  const done = data.cases.filter((c) => c.status === 'solved');
  const lines = done.slice(0, 7).map((c) => `${String(c.num).padStart(2, '0')}  ${c.title}`);
  const key = lines.join('|') || 'Nothing filed yet.|Solve a case and it lands here.';
  // eslint-disable-next-line react-hooks/preserve-manual-memoization -- a string, so it cannot change under us
  const board = useMemo(() => noticeBoard('OLD LEARNINGS', key.split('|'), MONO), [key]);
  return (
    <>
      <Board at={[-7, 1.95, 1.24]} turn={0} size={[2.2, 1.65]} map={board} />
      <Table at={[-7, 3.5]} width={2.8} depth={1.2} />
      {/* One folder on the table for each case you have closed. */}
      {done.slice(0, 8).map((c, i) => (
        <Block key={c.num} at={[-8.1 + (i % 4) * 0.72, 0.87 + Math.floor(i / 4) * 0.04, 3.3 + Math.floor(i / 4) * 0.3]} size={[0.36, 0.04, 0.26]} color={MANILA} turn={(i % 3) * 0.1 - 0.1} />
      ))}
      {[3.5, 4.4, 5.3].map((z, i) => (
        <Cabinet key={z} at={[-9.95, 0, z]} turn={PI / 2} label={['A - F', 'G - P', 'Q - Z'][i]} />
      ))}
      <Cat at={[-9.95, 1.36, 4.4]} actorsRef={actorsRef} />
      <Papers at={[-6.2, 0.85, 3.8]} still={still} />
      <TubeLight at={[-7, 3.4, 3.5]} still={still} actorsRef={actorsRef} />
      <Fan at={[-4.5, 2.85, 1.25]} still={still} />
    </>
  );
}

function StreakHall({ data }: { data: OfficeRecords }) {
  const { current, best, week } = data.streak;
  const key = `${current}|${best}|${week.join()}|${data.activity.join()}`;
  const board = useMemo(
    () => streakBoard(current, best, week, data.activity, MONO),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for all four
    [key],
  );
  return (
    <>
      <Board at={[10.34, 2.05, 4.4]} turn={-PI / 2} size={[3, 2]} map={board} />
      {/* The lamp that stays lit while the streak does. */}
      <Block at={[9.6, 0.4, 2.2]} size={[0.5, 0.8, 0.5]} color="#4A3222" />
      <Block at={[9.6, 0.86, 2.2]} size={[0.3, 0.1, 0.3]} color={BRASS} />
      <mesh position={[9.6, 1.1, 2.2]}>
        <coneGeometry args={[0.1, 0.38, 10]} />
        <meshBasicMaterial color={current > 0 ? '#FF9A3D' : '#3B2A1E'} toneMapped={false} />
      </mesh>
    </>
  );
}

function Scorers({ data }: { data: OfficeRecords }) {
  const lines =
    data.scorers === null
      ? ['Fetching the board...']
      : data.scorers.length === 0
        ? ['Nobody is on the board yet.', 'It could be you.']
        : data.scorers.map((r) => `${r.rank}. ${r.handle.padEnd(16)} ${r.points}`);
  const key = lines.join('|');
  const board = useMemo(() => noticeBoard('TOP SCORERS · THIS SEASON', key.split('|'), MONO, { width: 768, height: 448 }), [key]);
  return (
    <>
      <Board at={[0, 2.35, 14.55]} turn={PI} size={[3, 1.75]} map={board} />
      {(
        [
          [0, 0.62],
          [0.75, 0.42],
          [-0.75, 0.3],
        ] as const
      ).map(([x, h]) => (
        <group key={x}>
          <Block at={[x, h / 2, 14]} size={[0.7, h, 0.7]} color="#4A3222" />
          <Block at={[x, h + 0.05, 14]} size={[0.14, 0.1, 0.14]} color={BRASS} />
          <mesh position={[x, h + 0.2, 14]}>
            <cylinderGeometry args={[0.12, 0.06, 0.2, 12]} />
            <meshStandardMaterial color={BRASS_LIGHT} emissive={BRASS} emissiveIntensity={0.25} metalness={0.5} roughness={0.3} />
          </mesh>
        </group>
      ))}
    </>
  );
}

function Personnel({ data, still }: { data: OfficeRecords; still: boolean }) {
  const lines = [
    `Handle   ${data.handle}`,
    `Points   ${data.points}`,
    `Rank     ${data.rank ?? 'not ranked yet'}`,
    `Solved   ${data.solved}`,
    `Badges   ${data.badges}`,
    `Plan     ${data.plan}`,
  ];
  const key = lines.join('|');
  const board = useMemo(() => noticeBoard('PERSONNEL FILE', key.split('|'), MONO), [key]);
  return (
    <>
      <Board at={[-10.94, 2.0, 11.1]} turn={PI / 2} size={[2.2, 1.65]} map={board} />
      <Table at={[-7.9, 11.1]} width={2} depth={1.2} />
      <Block at={[-8.3, 0.86, 11]} size={[0.5, 0.04, 0.36]} color={MANILA} />
      <Block at={[-7.4, 0.9, 11.3]} size={[0.3, 0.12, 0.3]} color="#2A1D14" />
      <Papers at={[-7.7, 0.85, 10.8]} turn={0.4} still={still} />
      {[8.6, 13.6].map((z) => (
        <Cabinet key={z} at={[-10.55, 0, z]} turn={PI / 2} label="STAFF" />
      ))}
    </>
  );
}

function MapRoom({ data, still }: { data: OfficeRecords; still: boolean }) {
  const lines = data.cases.map((c) => `${mark[c.status]} ${String(c.num).padStart(2, '0')}  ${c.status === 'locked' ? 'Sealed case' : c.title}`);
  const key = lines.join('|');
  const wall = useMemo(() => noticeBoard('CASES: PAST, PRESENT, SEALED', key.split('|'), MONO, { width: 768, height: 768 }), [key]);
  const story = useMemo(
    () =>
      noticeBoard(
        'THE STORY SO FAR',
        ['The building keeps the world running.', 'Each sector is one system.', 'When one breaks, a file drops.', 'Chapter 1: the network wing.', 'Chapter 2: sealed.'],
        MONO,
        { width: 768, height: 448 },
      ),
    [],
  );
  return (
    <>
      <Board at={[10.94, 2.1, 11.1]} turn={-PI / 2} size={[2.6, 2.6]} map={wall} />
      <Table at={[7.5, 11.1]} width={2.8} depth={1.8} cloth="#2A1D14" />
      <mesh position={[7.5, 0.85, 11.1]} rotation={[-PI / 2, 0, -PI / 2]} userData={{ dynamic: true }}>
        <planeGeometry args={[1.45, 0.85]} />
        <meshBasicMaterial map={story} toneMapped={false} color="#E8E0D0" />
      </mesh>
      {/* One pin for each case: brass for closed, red for the one open. */}
      {data.cases.map((c, i) => (
        <Block
          key={c.num}
          at={[6.5 + (i % 3) * 0.14, 0.9, 10.55 + Math.floor(i / 3) * 0.27]}
          size={[0.07, 0.09, 0.07]}
          color={c.status === 'solved' ? BRASS_LIGHT : c.status === 'current' ? '#D9531E' : '#4A3222'}
          radius={0.03}
        />
      ))}
      <Papers at={[8.6, 0.85, 11.6]} turn={-0.5} still={still} />
      <Sign text="CHAPTER 2 · SEALED" at={[7.5, 2.4, 14.56]} turn={PI} size={[1.4, 0.22]} ink="#8C7560" />
      <Block at={[7.5, 1.1, 14.56]} size={[1.1, 2.2, 0.05]} color="#3B2A1E" />
      <Block at={[7.5, 1.15, 14.5]} size={[0.22, 0.18, 0.07]} color={BRASS} />
      <Block at={[7.5, 2.25, 14.54]} size={[1.2, 0.08, 0.08]} color={PAPER} />
      <Fan at={[7.5, 3.1, 7.66]} still={still} />
    </>
  );
}

/** The five side rooms, their walls and doorways. Only those in sight are drawn. */
export function SideRooms({
  seen,
  data,
  actorsRef,
  still,
  onFloor,
}: {
  seen: ReadonlySet<RoomId>;
  data: OfficeRecords;
  actorsRef: RefObject<Actors>;
  still: boolean;
  onFloor: (p: Point) => void;
}) {
  const room = (id: RoomId, walls: ReactNode, contents: ReactNode) => (
    <group visible={seen.has(id)}>
      <Static>
        <Shell id={id} onFloor={onFloor} />
        {walls}
      </Static>
      {/* Boards and folders follow your data, so these stay as they are. */}
      {contents}
    </group>
  );
  const door: [number, number] = [4.3, 5.5];
  const hall: [number, number] = [-0.7, 0.7];
  const wing: [number, number] = [10.5, 11.7];
  return (
    <>
      {room(
        'records',
        <>
          <Wall axis="z" at={-3.42} from={1.2} to={7.6} turn={-PI / 2} gap={door} />
          <Wall axis="z" at={-10.4} from={1.2} to={7.6} turn={PI / 2} />
          <Wall axis="x" at={1.2} from={-10.4} to={-3.4} turn={0} />
          <Wall axis="x" at={7.58} from={-10.4} to={-3.4} turn={PI} />
          <Frame x={-3.41} z={4.9} across names={['RECORDS', 'CASE OFFICE']} />
        </>,
        <Records data={data} actorsRef={actorsRef} still={still} />,
      )}
      {room(
        'streak',
        <>
          <Wall axis="z" at={3.42} from={1.2} to={7.6} turn={PI / 2} gap={door} />
          <Wall axis="z" at={10.4} from={1.2} to={7.6} turn={-PI / 2} />
          <Wall axis="x" at={1.2} from={3.4} to={10.4} turn={0} />
          <Wall axis="x" at={7.58} from={3.4} to={10.4} turn={PI} />
          <Frame x={3.41} z={4.9} across names={['CASE OFFICE', 'STREAK']} />
        </>,
        <StreakHall data={data} />,
      )}
      {room(
        'scorers',
        <>
          <Wall axis="x" at={7.62} from={-4} to={4} turn={0} gap={hall} />
          <Wall axis="z" at={-4} from={7.6} to={14.6} turn={PI / 2} gap={wing} />
          <Wall axis="z" at={4} from={7.6} to={14.6} turn={-PI / 2} gap={wing} />
          <Wall axis="x" at={14.6} from={-4} to={4} turn={PI} />
          <Frame x={0} z={7.61} across={false} names={['CASE OFFICE', 'TOP SCORERS']} />
        </>,
        <Scorers data={data} />,
      )}
      {room(
        'profile',
        <>
          <Wall axis="z" at={-4.02} from={7.6} to={14.6} turn={-PI / 2} gap={wing} />
          <Wall axis="z" at={-11} from={7.6} to={14.6} turn={PI / 2} />
          <Wall axis="x" at={7.62} from={-11} to={-4} turn={0} />
          <Wall axis="x" at={14.6} from={-11} to={-4} turn={PI} />
          <Frame x={-4.01} z={11.1} across names={['PERSONNEL', 'TOP SCORERS']} />
        </>,
        <Personnel data={data} still={still} />,
      )}
      {room(
        'map',
        <>
          <Wall axis="z" at={4.02} from={7.6} to={14.6} turn={PI / 2} gap={wing} />
          <Wall axis="z" at={11} from={7.6} to={14.6} turn={-PI / 2} />
          <Wall axis="x" at={7.62} from={4} to={11} turn={0} />
          <Wall axis="x" at={14.6} from={4} to={11} turn={PI} />
          <Frame x={4.01} z={11.1} across names={['TOP SCORERS', 'CASE MAP']} />
        </>,
        <MapRoom data={data} still={still} />,
      )}
    </>
  );
}

/** The office's own side and back walls, open where the rooms lead off. */
export function OfficeWalls() {
  return (
    <>
      <Wall axis="z" at={-3.4} from={-3} to={7.6} turn={PI / 2} gap={[4.3, 5.5]} />
      <Wall axis="z" at={3.4} from={-3} to={7.6} turn={-PI / 2} gap={[4.3, 5.5]} />
      <Wall axis="x" at={7.6} from={-3.4} to={3.4} turn={PI} gap={[-0.7, 0.7]} />
    </>
  );
}