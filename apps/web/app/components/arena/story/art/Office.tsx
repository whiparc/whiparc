'use client';

// Your desk and the corner of the office round it, laid out as on board 1.

import { useMemo } from 'react';
import * as THREE from 'three';
import { DESK_TOP, LEARNINGS_CABINET, DESK_UNIT, HOTSPOTS, type Hotspot, type Vec3 } from '../storyLogic';
import {
  BRASS,
  BRASS_LIGHT,
  Block,
  CRT,
  ContactShadow,
  Glow,
  LIGHT_OAK,
  MANILA,
  MONO,
  OAK,
  OXBLOOD,
  PAPER,
  Sign,
  Spot,
  Surface,
  WALNUT,
} from './parts';
import { Unit } from './Unit';
import { calendarPage, planks, screenWall } from './textures';

const HEIGHT = 3.9;
const RAIL = 1.15;

/** Boards above a brass rail, panelling below it, seen from the front. */
export function PanelledWall({ from, width, turn }: { from: Vec3; width: number; turn: number }) {
  const upper = useMemo(() => planks(OAK, [width / 1.4, 1]), [width]);
  const lower = useMemo(() => planks(WALNUT, [width / 2.4, 1]), [width]);
  const panels = Math.max(1, Math.round(width / 0.95));
  return (
    <group position={from} rotation={[0, turn, 0]}>
      <Surface at={[0, (HEIGHT + RAIL) / 2, 0]} size={[width, HEIGHT - RAIL]} turn={[0, 0, 0]} map={upper} />
      <Surface at={[0, RAIL / 2, 0]} size={[width, RAIL]} turn={[0, 0, 0]} map={lower} />
      <mesh position={[0, RAIL, 0.03]}>
        <boxGeometry args={[width, 0.07, 0.04]} />
        <meshStandardMaterial color={BRASS} emissive={BRASS} emissiveIntensity={0.2} metalness={0.4} roughness={0.35} />
      </mesh>
      {Array.from({ length: panels }, (_, i) => (
        <mesh key={i} position={[-width / 2 + (width / panels) * (i + 0.5), 0.58, 0.012]}>
          <planeGeometry args={[(width / panels) * 0.72, 0.72]} />
          <meshStandardMaterial color="#2E2017" roughness={0.9} />
        </mesh>
      ))}
    </group>
  );
}

function ChapterDoor({ x, chapter, open }: { x: number; chapter: 1 | 2; open: boolean }) {
  return (
    <group position={[x, 0, -2.94]}>
      {/* Brass frame. */}
      <Block at={[-0.55, 1.1, 0]} size={[0.07, 2.2, 0.1]} color={BRASS} />
      <Block at={[0.55, 1.1, 0]} size={[0.07, 2.2, 0.1]} color={BRASS} />
      <Block at={[0, 2.2, 0]} size={[1.17, 0.07, 0.1]} color={BRASS} />
      {open ? (
        <>
          <group position={[-0.51, 0, -0.04]} rotation={[0, 1.62, 0]}>
            <Block at={[0.4, 1.08, 0]} size={[0.8, 2.14, 0.06]} color="#6B4A33" />
            <Block at={[0.4, 1.55, 0.035]} size={[0.5, 0.72, 0.02]} color={OAK} />
            <Block at={[0.4, 0.62, 0.035]} size={[0.5, 0.72, 0.02]} color={OAK} />
            <Block at={[0.7, 1.05, 0.06]} size={[0.07, 0.07, 0.05]} color={BRASS_LIGHT} radius={0.03} />
          </group>
        </>
      ) : (
        <>
          <Block at={[0, 1.08, 0]} size={[1.03, 2.14, 0.06]} color={WALNUT} />
          <Block at={[0, 1.55, 0.035]} size={[0.66, 0.72, 0.02]} color="#33241A" />
          <Block at={[0, 0.62, 0.035]} size={[0.66, 0.72, 0.02]} color="#33241A" />
          {/* Padlock. */}
          <Block at={[0, 1.12, 0.09]} size={[0.2, 0.17, 0.07]} color={BRASS} />
          <mesh position={[0, 1.22, 0.09]}>
            <torusGeometry args={[0.065, 0.018, 8, 20, Math.PI]} />
            <meshStandardMaterial color={BRASS_LIGHT} metalness={0.5} roughness={0.3} />
          </mesh>
        </>
      )}
      <Sign text={`CHAPTER ${chapter}`} at={[0, 2.38, 0.02]} size={[0.82, 0.18]} ink={open ? '#FFB08A' : '#8C7560'} />
    </group>
  );
}

/** A wall across x0..x1 with a doorway cut out of it, facing +z unless turned. */
function DoorWall({ x0, x1, z, back = false }: { x0: number; x1: number; z: number; back?: boolean }) {
  const left = -3;
  const right = -1.9;
  const top = 2.2;
  const map = useMemo(() => planks(OAK, [0.8, 1]), []);
  const turn = back ? Math.PI : 0;
  return (
    <group>
      <PanelledWall from={[(x0 + left) / 2, 0, z]} width={left - x0} turn={turn} />
      <PanelledWall from={[(right + x1) / 2, 0, z]} width={x1 - right} turn={turn} />
      <Surface at={[(left + right) / 2, (HEIGHT + top) / 2, z]} size={[right - left, HEIGHT - top]} turn={[0, turn, 0]} map={map} />
    </group>
  );
}

/** The framed wall of twelve sector monitors, with the ticker above it. */
function Monitors({ restored }: { restored: boolean }) {
  const sheet = useMemo(() => screenWall(restored ? 'restored' : 'alarm', MONO), [restored]);
  const tiles = useMemo(
    () =>
      Array.from({ length: 12 }, (_, i) => {
        const tile = new THREE.PlaneGeometry(0.62, 0.45);
        const uv = tile.getAttribute('uv');
        for (let k = 0; k < uv.count; k += 1) uv.setXY(k, (uv.getX(k) + (i % 4)) / 4, (uv.getY(k) + 2 - Math.floor(i / 4)) / 3);
        return tile;
      }),
    [],
  );
  return (
    <group position={[0, 0, -2.97]}>
      <Block at={[0, 2.37, 0]} size={[3.3, 2.05, 0.08]} color={WALNUT} />
      {[
        [0, 3.39, 3.34, 0.04],
        [0, 1.35, 3.34, 0.04],
        [-1.65, 2.37, 0.04, 2.08],
        [1.65, 2.37, 0.04, 2.08],
      ].map(([x, y, w, h]) => (
        <Block key={`${x}-${y}`} at={[x, y, 0.05]} size={[w, h, 0.04]} color={BRASS} />
      ))}
      {tiles.map((tile, i) => {
        const x = -1.17 + (i % 4) * 0.78;
        const y = 3.0 - Math.floor(i / 4) * 0.63;
        return (
          <group key={i} position={[x, y, 0.06]}>
            <Block at={[0, 0, 0]} size={[0.72, 0.56, 0.08]} color="#241811" radius={0.06} />
            <mesh position={[0, 0, 0.046]} geometry={tile}>
              <meshBasicMaterial map={sheet} toneMapped={false} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

function Desk({ onPick }: { onPick: (id: Hotspot['id']) => void }) {
  return (
    <group>
      <ContactShadow at={[0, 0.012, 2]} size={[4, 2.4]} />
      <Block at={[0, DESK_TOP - 0.05, 2]} size={[2.9, 0.1, 1.15]} color={LIGHT_OAK} radius={0.03} />
      <Block at={[0, 0.39, 2]} size={[2.8, 0.78, 1.02]} color="#4A3222" />
      {[-0.82, 0.82].map((x) => (
        <group key={x}>
          <Block at={[x, 0.56, 2.52]} size={[0.8, 0.22, 0.02]} color={OAK} />
          <Block at={[x, 0.56, 2.545]} size={[0.14, 0.035, 0.03]} color={BRASS_LIGHT} />
        </group>
      ))}
      {/* Leather mat. */}
      <Block at={[0, DESK_TOP + 0.004, 1.98]} size={[1.75, 0.008, 0.86]} color={OXBLOOD} />

      {/* The tray of case files. */}
      <Spot onPick={() => onPick('files')}>
        <Block at={[-0.55, DESK_TOP + 0.04, 2.02]} size={[0.48, 0.07, 0.4]} color={WALNUT} />
        <Block at={[-0.55, DESK_TOP + 0.09, 2.02]} size={[0.43, 0.035, 0.35]} color={MANILA} />
        <Block at={[-0.55, DESK_TOP + 0.12, 2.0]} size={[0.42, 0.025, 0.33]} color={PAPER} turn={0.05} />
        <Sign text="CASES" at={[-0.55, DESK_TOP + 0.045, 2.225]} size={[0.24, 0.06]} ink="#3A2A1E" ground={MANILA} edge={MANILA} />
      </Spot>

      <Spot onPick={() => onPick('unit')}>
        <Unit at={DESK_UNIT} />
      </Spot>

      {/* Brass desk lamp. */}
      <group position={[-1.18, DESK_TOP, 1.85]}>
        <Block at={[0, 0.025, 0]} size={[0.3, 0.05, 0.22]} color={CRT} radius={0.02} />
        <mesh position={[0.05, 0.3, 0]} rotation={[0, 0, -0.18]}>
          <cylinderGeometry args={[0.018, 0.018, 0.55, 8]} />
          <meshStandardMaterial color={BRASS_LIGHT} metalness={0.5} roughness={0.3} />
        </mesh>
        <group position={[0.2, 0.6, 0]} rotation={[0, 0, -0.45]}>
          <mesh>
            <cylinderGeometry args={[0.07, 0.17, 0.16, 16, 1, true]} />
            <meshStandardMaterial color={BRASS} emissive={BRASS} emissiveIntensity={0.25} metalness={0.5} roughness={0.3} side={THREE.DoubleSide} />
          </mesh>
        </group>
        <Glow at={[0.24, 0.52, 0.02]} size={[0.55, 0.4]} strength={0.3} />
        <pointLight position={[0.26, 0.56, 0.08]} intensity={0.5} distance={2.5} color="#FFD9A0" />
      </group>
    </group>
  );
}

/** A filing cabinet of three drawers, the label on the top one. */
export function Cabinet({ at, turn, label }: { at: Vec3; turn: number; label: string }) {
  return (
    <group position={at} rotation={[0, turn, 0]}>
      <ContactShadow at={[0, 0.012, 0]} size={[1.4, 1.2]} />
      <Block at={[0, 0.68, 0]} size={[0.82, 1.36, 0.55]} color="#4A3222" />
      {[1.11, 0.68, 0.25].map((y) => (
        <group key={y}>
          <Block at={[0, y, 0.285]} size={[0.7, 0.38, 0.02]} color={OAK} />
          <Block at={[0, y - 0.05, 0.31]} size={[0.2, 0.045, 0.03]} color={BRASS_LIGHT} />
        </group>
      ))}
      <Sign text={label} at={[0, 1.19, 0.3]} size={[0.46, 0.11]} ink="#3A2A1E" ground={MANILA} edge={BRASS} />
    </group>
  );
}

function Trophy({ at, lit }: { at: Vec3; lit: boolean }) {
  return (
    <group position={at}>
      <Block at={[0, 0.02, 0]} size={[0.13, 0.04, 0.13]} color={WALNUT} />
      <Block at={[0, 0.07, 0]} size={[0.04, 0.07, 0.04]} color={BRASS} />
      <mesh position={[0, 0.17, 0]}>
        <cylinderGeometry args={[0.085, 0.045, 0.14, 12]} />
        <meshStandardMaterial color={BRASS_LIGHT} emissive={BRASS} emissiveIntensity={lit ? 0.6 : 0.1} metalness={0.5} roughness={0.3} />
      </mesh>
    </group>
  );
}

function Badge({ at, lit }: { at: Vec3; lit: boolean }) {
  return (
    <group position={at}>
      <Block at={[0, 0.13, 0]} size={[0.03, 0.24, 0.2]} color={BRASS} />
      <Block at={[-0.018, 0.13, 0]} size={[0.01, 0.19, 0.15]} color={WALNUT} />
      <mesh position={[-0.026, 0.13, 0]} rotation={[0, -Math.PI / 2, 0]}>
        <circleGeometry args={[0.045, 16]} />
        <meshBasicMaterial color={lit ? '#22C55E' : '#D9531E'} toneMapped={false} />
      </mesh>
    </group>
  );
}

function Shelves({ restored }: { restored: boolean }) {
  return (
    <group position={[3.24, 0, -0.75]}>
      {[2.05, 1.38].map((y, row) => (
        <group key={y}>
          <Block at={[0, y, 0]} size={[0.28, 0.06, 1.9]} color={LIGHT_OAK} />
          <Trophy at={[0, y + 0.03, -0.7]} lit={false} />
          <Badge at={[0, y + 0.03, -0.25]} lit={false} />
          <Trophy at={[0, y + 0.03, 0.2]} lit={false} />
          {/* The new badge: case 01's place on the shelf. */}
          {row === 1 || restored ? <Badge at={[0, y + 0.03, 0.66]} lit={restored} /> : null}
        </group>
      ))}
    </group>
  );
}

function Tube() {
  const pipe = useMemo(
    () =>
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(-3.22, 4.1, -0.5),
          new THREE.Vector3(-3.22, 3.0, -0.42),
          new THREE.Vector3(-3.2, 2.35, -0.2),
          new THREE.Vector3(-3.2, 1.9, -0.05),
        ]),
        32,
        0.1,
        12,
      ),
    [],
  );
  return (
    <group>
      <mesh geometry={pipe}>
        <meshStandardMaterial color={BRASS_LIGHT} emissive={BRASS} emissiveIntensity={0.18} metalness={0.55} roughness={0.28} />
      </mesh>
      {[3.35, 2.65].map((y) => (
        <mesh key={y} position={[-3.215, y, y > 3 ? -0.46 : -0.33]} rotation={[0.12, 0, 0]}>
          <cylinderGeometry args={[0.135, 0.135, 0.08, 14]} />
          <meshStandardMaterial color={BRASS} metalness={0.5} roughness={0.35} />
        </mesh>
      ))}
      <Block at={[-3.2, 1.6, -0.05]} size={[0.28, 0.6, 0.52]} color={BRASS} radius={0.04} />
      <mesh position={[-3.055, 1.6, -0.05]} rotation={[0, Math.PI / 2, 0]}>
        <circleGeometry args={[0.11, 20]} />
        <meshStandardMaterial color="#8A3B28" emissive="#8A3B28" emissiveIntensity={0.5} />
      </mesh>
    </group>
  );
}

function PendantLamp({ x }: { x: number }) {
  return (
    <group position={[x, 3.45, -1.35]}>
      <mesh position={[0, 0.3, 0]}>
        <cylinderGeometry args={[0.008, 0.008, 0.5, 6]} />
        <meshStandardMaterial color={WALNUT} />
      </mesh>
      <mesh>
        <cylinderGeometry args={[0.09, 0.24, 0.18, 20, 1, true]} />
        <meshStandardMaterial color={BRASS} emissive={BRASS} emissiveIntensity={0.35} metalness={0.5} roughness={0.3} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, -0.085, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.2, 20]} />
        <meshBasicMaterial color="#FFEBC2" side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
      <Glow at={[0, -0.15, 0.05]} size={[1.1, 0.6]} strength={0.55} />
    </group>
  );
}

export function Office({
  restored,
  streak,
  solved,
  onHotspot,
}: {
  restored: boolean;
  streak: number;
  solved: boolean;
  onHotspot: (h: Hotspot) => void;
}) {
  const pick = (id: Hotspot['id']) => onHotspot(HOTSPOTS.find((h) => h.id === id)!);
  const calendar = useMemo(() => calendarPage(streak, MONO), [streak]);
  const ticker = restored
    ? 'REALITY STATUS · SECTOR 01 RESTORED · ALL SECTORS STEADY'
    : 'REALITY STATUS · 11 SECTORS STEADY · 1 NEEDS A CLERK';
  return (
    <group>
      {/* The back wall is open at the Chapter 1 door, and closed again from the corridor side. */}
      <DoorWall x0={-3.4} x1={3.4} z={-3} />
      <DoorWall x0={-3.7} x1={-1.2} z={-3.02} back />

      <Spot onPick={() => pick('door')}>
        <ChapterDoor x={-2.45} chapter={1} open />
      </Spot>
      <ChapterDoor x={2.45} chapter={2} open={false} />

      <Spot onPick={() => pick('monitors')}>
        <Monitors restored={restored} />
      </Spot>
      <Spot onPick={() => pick('ticker')}>
        <Sign text={ticker} at={[0, 3.62, -2.95]} size={[3.3, 0.24]} />
      </Spot>

      <Spot onPick={() => pick('tube')}>
        <Tube />
      </Spot>
      <Spot onPick={() => pick('cabinet')}>
        <Cabinet at={[-2.75, 0, 1.0]} turn={0.55} label="PLANS" />
      </Spot>
      <Spot onPick={() => pick('learnings')}>
        <Cabinet at={LEARNINGS_CABINET.at} turn={LEARNINGS_CABINET.turn} label="LEARNINGS" />
      </Spot>

      <Spot onPick={() => pick('calendar')}>
        <mesh position={[3.37, 2.85, -1.45]} rotation={[0, -Math.PI / 2, 0]} userData={{ dynamic: true }}>
          <planeGeometry args={[0.62, 0.78]} />
          <meshBasicMaterial map={calendar} toneMapped={false} color="#E8E0D0" />
        </mesh>
      </Spot>
      <Spot onPick={() => pick('shelf')}>
        <Shelves restored={restored || solved} />
      </Spot>

      <Desk onPick={pick} />
      <PendantLamp x={-1.55} />
      <PendantLamp x={1.55} />
      <Glow at={[0, 2.4, -2.8]} size={[4.6, 3]} strength={restored ? 0.1 : 0.16} />
      <Block at={[0, 0.006, -0.3]} size={[2.6, 0.012, 1.7]} color={OXBLOOD} />
    </group>
  );
}
