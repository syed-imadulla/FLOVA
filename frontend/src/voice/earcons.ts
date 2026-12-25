// FLOVA's own listening sounds, drawn with Web Audio (no sound files). They replace the speech
// service's stock beeps, which FLOVA mutes while listening (see native/systemSounds.ts).
//   start: a soft wooden tap followed by a warm bell, rising (G4 → G5)
//   end:   one gentle note gliding down (E5 → B4)
// Quiet on purpose: they confirm, they do not announce.
import { IS_NATIVE_APP } from "../native/platform";

type Ctx = AudioContext;
let ctx: Ctx | null = null;

function audio(): Ctx | null {
  if (typeof window === "undefined") return null;
  const C = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
    ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!C) return null;
  if (!ctx) ctx = new C();
  if (ctx.state === "suspended") void ctx.resume().catch(() => {});
  return ctx;
}

function tone(c: Ctx, at: number, freq: number, opts: { type?: OscillatorType; gain: number; attack: number; decay: number; glideTo?: number }) {
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = opts.type ?? "sine";
  osc.frequency.setValueAtTime(freq, at);
  if (opts.glideTo) osc.frequency.exponentialRampToValueAtTime(opts.glideTo, at + opts.attack + opts.decay * 0.6);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(opts.gain, at + opts.attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + opts.attack + opts.decay);
  osc.connect(g).connect(c.destination);
  osc.start(at);
  osc.stop(at + opts.attack + opts.decay + 0.05);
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
      tone(c, t, 392, { type: "triangle", gain: 0.09, attack: 0.004, decay: 0.06 }); // wooden tap
      tone(c, t + 0.07, 784, { gain: 0.11, attack: 0.006, decay: 0.32 }); // warm bell
      tone(c, t + 0.07, 1176, { gain: 0.03, attack: 0.006, decay: 0.2 }); // its soft overtone
    } else {
      tone(c, t, 659, { gain: 0.09, attack: 0.008, decay: 0.26, glideTo: 494 });
      tone(c, t, 1318, { gain: 0.02, attack: 0.008, decay: 0.14, glideTo: 988 });
    }
  } catch {
    // Sound is a nicety; never break listening for it.
  }
}
