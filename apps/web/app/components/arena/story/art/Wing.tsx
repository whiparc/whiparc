'use client';

// The corridor and sector 01's room, laid out as on boards 2 and 3.

import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { CASE_01, CLUE_SPOTS, SECTOR_UNIT, TABLE_TOP, type Clue, type Point } from '../storyLogic';
import { BRASS, BRASS_LIGHT, Block, CRT, ContactShadow, Floor, Glow, LIGHT_OAK, MONO, OAK, OXBLOOD, PAPER, Sign, Spot, Surface, WALNUT } from './parts';
import { Fan, Papers } from './Ambient';
import { PanelledWall } from './Office';
import { Unit } from './Unit';
import { gaugeFace, planks, screen, type ScreenState } from './textures';

function Corridor({ onFloor }: { onFloor: (p: Point) => void }) {
  const floor = useMemo(() => planks('#33241A', [2, 4]), []);
  const wall = useMemo(() => planks(OAK, [8, 1]), []);
  return (
    <group>
      <Floor x={-2.45} z={-9} width={2.5} depth={12} map={floor} onFloor={onFloor} />
      <mesh position={[-2.45, 3.2, -9]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[2.5, 12]} />
        <meshStandardMaterial color="#1C130D" roughness={1} />
      </mesh>
      {[-1, 1].map((side) => {
        const x = -2.45 + side * 1.25;
        const turn = (-side * Math.PI) / 2;
        return (
          <group key={side}>
            <Surface at={[x, 1.6, -9]} size={[12, 3.2]} turn={[0, turn, 0]} map={wall} />
            <Block at={[x - side * 0.03, 2.75, -9]} size={[0.04, 0.09, 12]} color={BRASS} />
            {[-5, -7.6, -10.2, -12.8].map((z) => (
              <group key={z} position={[x - side * 0.015, 0, z]} rotation={[0, turn, 0]}>
                <Block at={[0, 1.05, 0]} size={[0.95, 2.1, 0.03]} color={WALNUT} />
                <Block at={[0, 1.45, 0.02]} size={[0.62, 0.68, 0.02]} color="#4A3222" />
                <Block at={[0, 0.6, 0.02]} size={[0.62, 0.68, 0.02]} color="#4A3222" />
                <Block at={[0.34, 1.05, 0.04]} size={[0.06, 0.06, 0.04]} color={BRASS_LIGHT} radius={0.028} />
              </group>
            ))}
          </group>
        );
      })}
      {[-7, -11].map((z) => (
        <group key={z}>
          <Block at={[-2.45, 3.14, z]} size={[0.5, 0.05, 0.5]} color={BRASS} />
          <Glow at={[-2.45, 3, z]} size={[1.3, 0.8]} strength={0.45} />
        </group>
      ))}
    </group>
  );
}

const PANEL_X = -1.15;

/** Six screens in a frame. They drop out while broken and relight on the win. */
function SectorScreens({ restored, winning, reducedMotion }: { restored: boolean; winning: boolean; reducedMotion: boolean }) {
  const group = useRef<THREE.Group>(null);
  const clock = useRef(0);
  const maps = useMemo(
    () =>
      Array.from({ length: 6 }, (_, i) => {
        const broken: ScreenState = i === 4 ? 'alarm' : i % 2 === 0 ? 'steady' : 'dark';
        const name = `S01-${i + 1}`;
        return { broken: screen(name, broken, MONO, i + 3), restored: screen(name, 'restored', MONO, i + 3) };
      }),
    [],
  );

  useFrame((_, delta) => {
    clock.current = winning ? clock.current + Math.min(delta, 0.05) : 0;
    group.current?.children.forEach((child, i) => {
      const lit = restored && (!winning || reducedMotion || clock.current > 0.6 + i * 0.3);
      const material = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
      material.map = lit ? maps[i].restored : maps[i].broken;
    });
  });

  return (
    <group>
      <Block at={[PANEL_X, 2.05, -24.95]} size={[4.5, 2.2, 0.08]} color={WALNUT} />
      {[
        [PANEL_X, 3.17, 4.56, 0.05],
        [PANEL_X, 0.93, 4.56, 0.05],
        [PANEL_X - 2.26, 2.05, 0.05, 2.28],
        [PANEL_X + 2.26, 2.05, 0.05, 2.28],
      ].map(([x, y, w, h]) => (
        <Block key={`${x}-${y}`} at={[x, y, -24.9]} size={[w, h, 0.04]} color={BRASS} />
      ))}
      <Sign text="SECTOR 01 · NETWORK" at={[PANEL_X - 1.15, 2.95, -24.89]} size={[1.7, 0.2]} />
      {Array.from({ length: 6 }, (_, i) => (
        <Block key={i} at={[PANEL_X - 1.45 + (i % 3) * 1.45, 2.38 - Math.floor(i / 3) * 0.86, -24.87]} size={[1.34, 0.8, 0.08]} color="#241811" radius={0.07} />
      ))}
      <group ref={group} userData={{ dynamic: true }}>
        {maps.map((map, i) => (
          <mesh key={i} position={[PANEL_X - 1.45 + (i % 3) * 1.45, 2.38 - Math.floor(i / 3) * 0.86, -24.82]}>
            <planeGeometry args={[1.2, 0.68]} />
            <meshBasicMaterial map={map.broken} toneMapped={false} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

function LinkGauge({ restored, winning, reducedMotion }: { restored: boolean; winning: boolean; reducedMotion: boolean }) {
  const needle = useRef<THREE.Group>(null);
  const clock = useRef(0);
  const face = useMemo(() => gaugeFace(MONO), []);
  useFrame((_, delta) => {
    clock.current = winning ? clock.current + Math.min(delta, 0.05) : 0;
    const climbed = !restored ? 0 : !winning || reducedMotion ? 1 : Math.min(1, clock.current / 2.4);
    if (needle.current) needle.current.rotation.z = 1.4 - climbed * 2.5;
  });
  return (
    <group position={[2.0, 2.55, -24.9]}>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.64, 0.64, 0.14, 32]} />
        <meshStandardMaterial color={BRASS} emissive={BRASS} emissiveIntensity={0.15} metalness={0.5} roughness={0.35} />
      </mesh>
      <mesh position={[0, 0, 0.08]}>
        <circleGeometry args={[0.52, 32]} />
        <meshBasicMaterial map={face} toneMapped={false} color="#EDE6D8" />
      </mesh>
      <group ref={needle} position={[0, 0, 0.1]} userData={{ dynamic: true }}>
        <Block at={[0, 0.19, 0]} size={[0.035, 0.42, 0.012]} color={CRT} />
      </group>
      <Block at={[0, 0, 0.11]} size={[0.09, 0.09, 0.03]} color={WALNUT} radius={0.04} />
    </group>
  );
}

function PatchPanel({ restored }: { restored: boolean }) {
  const cable = useMemo(
    () =>
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(
          (restored
            ? [[3.2, 2.35, -24.8], [3.0, 1.75, -24.6], [3.25, 1.7, -24.7], [3.4, 2.0, -24.82]]
            : [[3.2, 2.35, -24.8], [3.05, 1.8, -24.65], [3.25, 1.35, -24.7], [3.3, 0.98, -24.75]]
          ).map((p) => new THREE.Vector3(...(p as [number, number, number]))),
        ),
        40,
        0.028,
        8,
      ),
    [restored],
  );
  return (
    <group>
      <Block at={[3.2, 2.3, -24.93]} size={[1.14, 1.64, 0.1]} color={BRASS} />
      <Block at={[3.2, 2.3, -24.87]} size={[1.04, 1.54, 0.06]} color="#2A1D14" />
      {Array.from({ length: 6 }, (_, row) => (
        <group key={row} position={[3.2, 2.9 - row * 0.24, -24.83]}>
          <Block at={[0, 0, 0]} size={[0.9, 0.15, 0.02]} color={CRT} />
          {[-0.33, -0.11, 0.11, 0.33].map((x, col) => (
            <mesh key={x} position={[x, 0, 0.016]}>
              <circleGeometry args={[0.036, 10]} />
              <meshBasicMaterial color={restored ? '#22C55E' : row === 3 && col === 2 ? '#4A1D16' : '#D9542F'} toneMapped={false} />
            </mesh>
          ))}
        </group>
      ))}
      <mesh geometry={cable}>
        <meshStandardMaterial color="#D9531E" emissive="#D9531E" emissiveIntensity={0.35} roughness={0.6} />
      </mesh>
      {!restored && <Block at={[3.3, 0.94, -24.75]} size={[0.13, 0.1, 0.08]} color={BRASS_LIGHT} />}
    </group>
  );
}

/** The sector room's long table, where Arcie briefs you beside the handler unit. */
function Table({ restored, onUnit }: { restored: boolean; onUnit: () => void }) {
  return (
    <group>
      <ContactShadow at={[0.3, 0.012, -22]} size={[5.6, 2.6]} />
      <Block at={[0.3, TABLE_TOP - 0.05, -22]} size={[4.2, 0.1, 1.5]} color={LIGHT_OAK} radius={0.03} />
      <Block at={[0.3, 0.35, -22]} size={[3.9, 0.7, 1.2]} color="#4A3222" />
      <Block at={[0.3, TABLE_TOP + 0.004, -22]} size={[3.7, 0.008, 1.25]} color={OXBLOOD} />
      <Spot onPick={onUnit}>
        <Unit at={SECTOR_UNIT} restored={restored} />
      </Spot>
    </group>
  );
}

/** Loose paper in the air while the incident runs backwards. */
function Paper({ active }: { active: boolean }) {
  const group = useRef<THREE.Group>(null);
  const clock = useRef(0);
  useFrame((_, delta) => {
    clock.current = active ? clock.current + Math.min(delta, 0.05) : 0;
    const t = clock.current;
    group.current?.children.forEach((sheet, i) => {
      sheet.position.y = 3.6 - ((t * 0.55 + i * 0.23) % 3);
      sheet.rotation.set(t + i, t * 0.7 + i * 2, t * 0.4);
    });
  });
  return (
    <group ref={group} visible={active} userData={{ dynamic: true }}>
      {Array.from({ length: 26 }, (_, i) => (
        <mesh key={i} position={[((i * 37) % 70) / 10 - 3.5, 2, -24 + ((i * 53) % 30) / 10]}>
          <planeGeometry args={[0.13, 0.1]} />
          <meshBasicMaterial color={i % 3 === 0 ? '#E0B45A' : PAPER} side={THREE.DoubleSide} />
        </mesh>
      ))}
    </group>
  );
}

export function Wing({
  restored,
  winning,
  reducedMotion,
  found,
  onClue,
  onUnit,
  onFloor,
}: {
  restored: boolean;
  winning: boolean;
  reducedMotion: boolean;
  found: ReadonlySet<Clue['id']>;
  onClue: (id: Clue['id']) => void;
  onUnit: () => void;
  onFloor: (p: Point) => void;
}) {
  const floor = useMemo(() => planks('#2A1D14', [10, 2]), []);
  return (
    <group>
      <Corridor onFloor={onFloor} />

      <Floor x={0} z={-20} width={18} depth={10} map={floor} onFloor={onFloor} />
      <mesh position={[0, 3.9, -20]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[18, 10]} />
        <meshStandardMaterial color="#1C130D" roughness={1} />
      </mesh>
      <PanelledWall from={[0, 0, -25]} width={18} turn={0} />
      <PanelledWall from={[-9, 0, -20]} width={10} turn={Math.PI / 2} />
      <PanelledWall from={[9, 0, -20]} width={10} turn={-Math.PI / 2} />
      {/* The wall you came through, either side of the sector door. */}
      <PanelledWall from={[-6.35, 0, -15]} width={5.3} turn={Math.PI} />
      <PanelledWall from={[3.9, 0, -15]} width={10.2} turn={Math.PI} />
      <Block at={[-3.13, 1.25, -15]} size={[0.1, 2.5, 0.2]} color={BRASS} />
      <Block at={[-1.77, 1.25, -15]} size={[0.1, 2.5, 0.2]} color={BRASS} />
      <Block at={[-2.45, 2.5, -15]} size={[1.46, 0.1, 0.2]} color={BRASS} />
      <Block at={[-2.45, 3.22, -15.05]} size={[1.7, 1.34, 0.06]} color={WALNUT} />
      <Sign text="SECTOR 01" at={[-2.45, 2.75, -14.97]} size={[0.9, 0.2]} />
      <Fan at={[-4.9, 2.9, -24.95]} still={reducedMotion} />

      <SectorScreens restored={restored} winning={winning} reducedMotion={reducedMotion} />
      <Spot onPick={() => onClue('gauge')}>
        <LinkGauge restored={restored} winning={winning} reducedMotion={reducedMotion} />
      </Spot>
      <Spot onPick={() => onClue('panel')}>
        <PatchPanel restored={restored} />
      </Spot>
      <Table restored={restored} onUnit={onUnit} />
      <Papers at={[1.9, TABLE_TOP + 0.02, -21.7]} turn={-0.3} still={reducedMotion} />

      {/* Clue glows, hidden once the sector is whole again. */}
      {!restored &&
        CASE_01.clues.map((clue) => (
          <Glow key={clue.id} at={CLUE_SPOTS[clue.id]} size={[0.55, 0.55]} strength={found.has(clue.id) ? 0.15 : 0.6} />
        ))}
      <Glow at={[PANEL_X, 2.1, -24.6]} size={[5.4, 3]} strength={restored ? 0.08 : 0.14} />
      <Paper active={winning && !reducedMotion} />
    </group>
  );
}
