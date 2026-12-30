'use client';

// The sounds that follow from where things are: hums, footsteps, the stamp,
// the cat and the win.

import { useEffect, useRef, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { useArcieStore } from '../../arcieStore';
import type { Actors, Phase } from '../StoryScene';
import { audio, fromEar, hear, hum, play, silence, type Loop } from '../sfx';

const FANS: [number, number][] = [[-14, -0.8], [-9, 19.1], [30, 19.1], [8, 38.1], [20, 51.9], [-4.9, -24.95]];
const TUBE: [number, number] = [-19, 3.3];

export function Soundscape({ actorsRef, phase }: { actorsRef: RefObject<Actors>; phase: Phase }) {
  const soundOn = useArcieStore((s) => s.soundOn);
  const loops = useRef<{ fan: Loop; tube: Loop } | null>(null);
  const was = useRef({ x: 0, z: 0, walked: 0, arcie: 0, pass: -1e9, shake: -1e9, pet: -1e9, phase: 'hub' as Phase });

  // Audio may only start from a click or a key.
  useEffect(() => {
    if (!soundOn) return silence();
    const wake = () => void audio();
    wake();
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
    return () => {
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
    };
  }, [soundOn]);

  useEffect(
    () => () => {
      loops.current?.fan.stop();
      loops.current?.tube.stop();
      loops.current = null;
      silence();
    },
    [],
  );

  useFrame((_, delta) => {
    const a = actorsRef.current;
    const w = was.current;
    hear(a.eye.x, a.eye.z);
    const dt = Math.min(delta, 0.05);
    const moved = Math.hypot(a.eye.x - w.x, a.eye.z - w.z);
    w.x = a.eye.x;
    w.z = a.eye.z;
    // A step every half second of walking; a jump across the floor is not one.
    w.walked = moved > 0.005 && moved < 0.5 ? w.walked + dt : 0.3;
    if (w.walked >= 0.53) {
      w.walked = 0;
      play('step');
    }
    w.arcie = a.arciePath.length > 0 ? w.arcie + dt : 0;
    if (w.arcie >= 0.28) {
      w.arcie = 0;
      play('tick', { at: [a.arcie.x, a.arcie.z], reach: 8 });
    }
    if (a.shakeAt !== w.shake) {
      w.shake = a.shakeAt;
      play('stamp');
    }
    if (a.passAt !== w.pass) {
      w.pass = a.passAt;
      play('stamp');
    }
    if (a.petAt !== w.pet) {
      w.pet = a.petAt;
      play('purr');
    }
    if (phase !== w.phase) {
      w.phase = phase;
      if (phase === 'win') {
        play('fanfare', undefined, 0.4);
        play('applause', undefined, 1.2);
      }
    }
    const ctx = audio();
    if (!ctx) return;
    loops.current ??= { fan: hum(ctx, 62, 'triangle', 0.09), tube: hum(ctx, 100, 'sawtooth', 0.025) };
    loops.current.fan.level(Math.max(...FANS.map((f) => fromEar(f, 6))));
    loops.current.tube.level(fromEar(TUBE, 5) * (a.tube < 1 ? 0 : 1));
  });

  return null;
}
