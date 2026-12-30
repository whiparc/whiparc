// Every sound in the story is made here from oscillators and noise, so there
// are no audio files and nothing to license. Silent until sound is turned on.

import { useArcieStore } from '../arcieStore';

export type Sound = 'step' | 'tick' | 'stamp' | 'whoosh' | 'thunk' | 'zap' | 'rustle' | 'purr' | 'fanfare' | 'applause' | 'drawer' | 'page';

const ear = { x: 0, z: 0 };

export function hear(x: number, z: number) {
  ear.x = x;
  ear.z = z;
}

/** Full at the source, gone at `reach` metres. */
export function loudness(distance: number, reach: number): number {
  const k = Math.max(0, 1 - distance / reach);
  return k * k;
}

export function fromEar(at: [number, number], reach: number): number {
  return loudness(Math.hypot(at[0] - ear.x, at[1] - ear.z), reach);
}

let context: AudioContext | null = null;
let noise: AudioBuffer | null = null;

/** The browser only starts audio after a click or a key, so this is safe to call often. */
export function audio(): AudioContext | null {
  if (typeof window === 'undefined' || !window.AudioContext || !useArcieStore.getState().soundOn) return null;
  if (!context) {
    context = new AudioContext();
    noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  }
  if (context.state === 'suspended') void context.resume();
  return context;
}

export function silence() {
  if (context) void context.suspend();
}

/** A gain that rises quickly from `when` and dies away over `seconds`. */
function envelope(ctx: AudioContext, when: number, peak: number, attack: number, seconds: number) {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, when);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), when + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, when + seconds);
  gain.connect(ctx.destination);
  return gain;
}

function tone(ctx: AudioContext, type: OscillatorType, from: number, to: number, when: number, seconds: number, peak: number, attack = 0.008) {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from, when);
  if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, when + seconds);
  osc.connect(envelope(ctx, when, peak, attack, seconds));
  osc.start(when);
  osc.stop(when + seconds + 0.02);
}

function hiss(ctx: AudioContext, filter: BiquadFilterType, from: number, to: number, when: number, seconds: number, peak: number, attack = 0.005) {
  const source = ctx.createBufferSource();
  source.buffer = noise;
  source.loop = true;
  const band = ctx.createBiquadFilter();
  band.type = filter;
  band.frequency.setValueAtTime(from, when);
  band.frequency.exponentialRampToValueAtTime(to, when + seconds);
  source.connect(band);
  band.connect(envelope(ctx, when, peak, attack, seconds));
  source.start(when, Math.random() * 0.5);
  source.stop(when + seconds + 0.02);
}

const MADE: Record<Sound, (ctx: AudioContext, t: number, v: number) => void> = {
  step: (c, t, v) => {
    hiss(c, 'lowpass', 500, 180, t, 0.09, 0.18 * v);
    tone(c, 'sine', 95, 55, t, 0.08, 0.1 * v);
  },
  tick: (c, t, v) => hiss(c, 'bandpass', 1900, 1400, t, 0.035, 0.09 * v),
  stamp: (c, t, v) => {
    tone(c, 'sine', 150, 45, t, 0.16, 0.5 * v);
    hiss(c, 'lowpass', 2500, 300, t, 0.09, 0.3 * v);
  },
  whoosh: (c, t, v) => hiss(c, 'bandpass', 250, 1800, t, 0.4, 0.3 * v, 0.2),
  thunk: (c, t, v) => {
    tone(c, 'triangle', 190, 70, t, 0.13, 0.3 * v);
    tone(c, 'triangle', 160, 70, t + 0.25, 0.1, 0.14 * v);
  },
  zap: (c, t, v) => {
    tone(c, 'sawtooth', 100, 96, t, 0.09, 0.09 * v);
    hiss(c, 'highpass', 4000, 3000, t, 0.06, 0.05 * v);
  },
  rustle: (c, t, v) => {
    for (const [at, level] of [[0, 1], [0.12, 0.6], [0.34, 0.4], [0.55, 0.25]]) hiss(c, 'highpass', 2200, 3800, t + at, 0.11, 0.09 * level * v, 0.03);
  },
  purr: (c, t, v) => {
    for (let i = 0; i < 40; i += 1) tone(c, 'sawtooth', 52, 46, t + i * 0.045 + (i >= 20 ? 0.3 : 0), 0.035, 0.11 * v);
  },
  fanfare: (c, t, v) => {
    const notes: [number, number, number][] = [[392, 0, 0.18], [523, 0.18, 0.18], [659, 0.36, 0.18], [784, 0.54, 0.7]];
    for (const [f, at, long] of notes) {
      tone(c, 'sawtooth', f, f, t + at, long, 0.09 * v, 0.02);
      tone(c, 'triangle', f / 2, f / 2, t + at, long, 0.14 * v, 0.02);
    }
  },
  applause: (c, t, v) => {
    for (let i = 0; i < 110; i += 1) {
      const at = Math.random() * 2.2;
      hiss(c, 'bandpass', 1500 + Math.random() * 1200, 1200, t + at, 0.03, 0.1 * v * Math.sin(((at + 0.1) / 2.4) * Math.PI));
    }
  },
  drawer: (c, t, v) => {
    hiss(c, 'bandpass', 350, 600, t, 0.38, 0.22 * v, 0.1);
    tone(c, 'triangle', 140, 80, t + 0.38, 0.09, 0.25 * v);
  },
  page: (c, t, v) => hiss(c, 'highpass', 1500, 5000, t, 0.3, 0.14 * v, 0.12),
};

/** One sound, now or a little later. Give it a place and it fades with distance. */
export function play(name: Sound, from?: { at: [number, number]; reach: number }, delay = 0) {
  const volume = from ? fromEar(from.at, from.reach) : 1;
  if (volume < 0.01) return;
  const ctx = audio();
  if (ctx) MADE[name](ctx, ctx.currentTime + delay, volume);
}

export interface Loop {
  level: (volume: number) => void;
  stop: () => void;
}

/** A steady hum: two close low notes, for the fan and the tube light. */
export function hum(ctx: AudioContext, frequency: number, type: OscillatorType, peak: number): Loop {
  const gain = ctx.createGain();
  gain.gain.value = 0;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = frequency * 4;
  filter.connect(gain);
  gain.connect(ctx.destination);
  const oscillators = [frequency, frequency * 1.013].map((f) => {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = f;
    osc.connect(filter);
    osc.start();
    return osc;
  });
  return {
    level: (volume) => gain.gain.setTargetAtTime(volume * peak, ctx.currentTime, 0.1),
    stop: () => {
      oscillators.forEach((o) => o.stop());
      gain.disconnect();
    },
  };
}
