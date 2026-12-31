// FLOVA's own listening sounds, drawn with Web Audio (no sound files). They replace the speech
// service's stock beeps, which FLOVA mutes while listening (see native/systemSounds.ts).
//   start: "breath in": a soft airy swell with a low hum rising under it (220 → 330 Hz)
//   end:   "breath out": a shorter, darker swell with the hum falling (330 → 220 Hz)
// No clicks or bright notes: every part fades in, and the air is low-passed so nothing is sharp.
import { IS_NATIVE_APP } from "../native/platform";

type Ctx = AudioContext;
let ctx: Ctx | null = null;
let noise: AudioBuffer | null = null;

function audio(): Ctx | null {
  if (typeof window === "undefined") return null;
  const C = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
    ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!C) return null;
  if (!ctx) ctx = new C();
  if (ctx.state === "suspended") void ctx.resume().catch(() => {});
  return ctx;
}

function noiseBuffer(c: Ctx): AudioBuffer {
  if (noise && noise.sampleRate === c.sampleRate) return noise;
  const len = Math.floor(c.sampleRate * 1);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  noise = buf;
  return buf;
}

/** Smooth fade in over `attack`, then a gentle exponential fade out. */
function envelope(g: GainNode, at: number, peak: number, attack: number, decay: number) {
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(peak, at + attack);
  g.gain.setTargetAtTime(0, at + attack, decay);
}

function air(c: Ctx, at: number, opts: { cutoff: number; peak: number; attack: number; decay: number }) {
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c);
  const lp = c.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = opts.cutoff;
  lp.Q.value = 0.5;
  const g = c.createGain();
  envelope(g, at, opts.peak, opts.attack, opts.decay);
  src.connect(lp).connect(g).connect(c.destination);
  src.start(at);
  src.stop(at + opts.attack + opts.decay * 6);
}

function hum(c: Ctx, at: number, opts: { from: number; to: number; glide: number; peak: number; attack: number; decay: number }) {
  const osc = c.createOscillator();
  osc.type = "sine";
  osc.frequency.setValueAtTime(opts.from, at);
  osc.frequency.exponentialRampToValueAtTime(opts.to, at + opts.glide);
  const g = c.createGain();
  envelope(g, at, opts.peak, opts.attack, opts.decay);
  osc.connect(g).connect(c.destination);
  osc.start(at);
  osc.stop(at + opts.attack + opts.decay * 6);
}

export type Earcon = "start" | "end";

/** Plays one of FLOVA's listening sounds. Does nothing on the website or where audio is unavailable. */
export function playEarcon(kind: Earcon): void {
  if (!IS_NATIVE_APP) return;
  try {
    const c = audio();
    if (!c) return;
    const t = c.currentTime + 0.01;
    if (kind === "start") {
      air(c, t, { cutoff: 600, peak: 0.9, attack: 0.12, decay: 0.12 });
      hum(c, t, { from: 220, to: 330, glide: 0.2, peak: 0.22, attack: 0.1, decay: 0.16 });
    } else {
      air(c, t, { cutoff: 380, peak: 0.85, attack: 0.04, decay: 0.14 });
      hum(c, t, { from: 330, to: 220, glide: 0.2, peak: 0.2, attack: 0.04, decay: 0.15 });
    }
  } catch {
    // Sound is a nicety; never break listening for it.
  }
}
