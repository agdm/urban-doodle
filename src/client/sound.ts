import { useSyncExternalStore } from 'react';

// Short UI sounds, synthesized with the Web Audio API: no audio files to ship.
// Browsers only let audio start after a tap, so the context is created (or
// resumed) on the first pointer or key press, and every sound before that is
// skipped. Sound is on by default in the expanded game; the header's speaker
// button mutes it, remembered per browser. The feed card never plays sound.

export type SoundName = 'tap' | 'lock' | 'win' | 'loss' | 'error';

const STORAGE_KEY = 'highball:sound';

type Tone = {
  freq: number;
  // Seconds after the sound starts.
  start: number;
  duration: number;
  type?: OscillatorType;
  gain?: number;
  // Glide to this frequency over the tone's duration.
  slideTo?: number;
};

const SOUNDS: Record<SoundName, ReadonlyArray<Tone>> = {
  // A soft tick for small presses.
  tap: [{ freq: 1200, start: 0, duration: 0.04, type: 'triangle', gain: 0.12 }],
  // Your call locks in: a low thunk and a higher click.
  lock: [
    {
      freq: 220,
      start: 0,
      duration: 0.09,
      type: 'sine',
      gain: 0.35,
      slideTo: 140,
    },
    { freq: 880, start: 0.06, duration: 0.08, type: 'triangle', gain: 0.18 },
  ],
  // A good day: a rising major arpeggio.
  win: [
    { freq: 523.25, start: 0, duration: 0.14, type: 'triangle', gain: 0.22 },
    { freq: 659.25, start: 0.09, duration: 0.14, type: 'triangle', gain: 0.22 },
    { freq: 783.99, start: 0.18, duration: 0.14, type: 'triangle', gain: 0.22 },
    { freq: 1046.5, start: 0.27, duration: 0.32, type: 'sine', gain: 0.2 },
  ],
  // A down day: two soft, neutral notes. Not a buzzer.
  loss: [
    { freq: 392, start: 0, duration: 0.16, type: 'sine', gain: 0.2 },
    { freq: 329.63, start: 0.13, duration: 0.26, type: 'sine', gain: 0.18 },
  ],
  error: [
    { freq: 260, start: 0, duration: 0.12, type: 'square', gain: 0.06 },
    { freq: 200, start: 0.1, duration: 0.16, type: 'square', gain: 0.06 },
  ],
};

const readEnabled = (): boolean => {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
};

let enabled = readEnabled();
const listeners = new Set<() => void>();

let context: AudioContext | null = null;

const unlock = () => {
  try {
    if (!context) context = new AudioContext();
    if (context.state === 'suspended') void context.resume();
  } catch {
    context = null;
  }
};

let unlockInstalled = false;
// Call once from the game's entry: unlocks audio on the first press.
export const installSoundUnlock = () => {
  if (unlockInstalled || typeof window === 'undefined') return;
  unlockInstalled = true;
  window.addEventListener('pointerdown', unlock, { capture: true });
  window.addEventListener('keydown', unlock, { capture: true });
};

export const playSound = (name: SoundName) => {
  if (!enabled) return;
  // Play from inside a press as well, in case this is the first one.
  unlock();
  const ctx = context;
  if (!ctx || ctx.state !== 'running') return;
  const t0 = ctx.currentTime + 0.01;
  const master = ctx.createGain();
  master.gain.value = 0.6;
  master.connect(ctx.destination);
  for (const tone of SOUNDS[name]) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = tone.type ?? 'sine';
    const start = t0 + tone.start;
    const end = start + tone.duration;
    osc.frequency.setValueAtTime(tone.freq, start);
    if (tone.slideTo)
      osc.frequency.exponentialRampToValueAtTime(tone.slideTo, end);
    // A quick attack and an exponential tail, so nothing clicks.
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(tone.gain ?? 0.2, start + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    osc.connect(gain);
    gain.connect(master);
    osc.start(start);
    osc.stop(end + 0.02);
  }
};

// A short buzz where the device supports it (Android; iOS ignores it).
export const buzz = (ms = 12) => {
  if (!enabled) return;
  try {
    navigator.vibrate?.(ms);
  } catch {
    // Some webviews throw instead of ignoring it.
  }
};

export const setSoundEnabled = (on: boolean) => {
  enabled = on;
  try {
    window.localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off');
  } catch {
    // Storage can be unavailable in the iframe; the setting lasts this visit.
  }
  listeners.forEach((l) => l());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useSoundEnabled = (): boolean =>
  useSyncExternalStore(subscribe, () => enabled);
