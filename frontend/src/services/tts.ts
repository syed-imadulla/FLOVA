// =====================================================================
// FLOVA 2.0 | Phase 7D: Multilingual TTS Service & Fallback Hierarchy
// Hierarchy: server voice (speak-tts Edge: Sarvam Bulbul, else Bhashini) -> Android Native TTS -> Browser Speech -> Text-only
// Zero API keys in frontend. Prevents overlapping playback and silent language swaps.
// =====================================================================

import { Capacitor } from "@capacitor/core";
import { supabase } from "../lib/supabase";
import { resolveSpeechLocale } from "../ai/sessionContext";

export type TtsProvider = "server_voice" | "android_native" | "browser_speech" | "text_only";

export interface TtsSpeakResult {
  played: boolean;
  provider: TtsProvider;
  locale: string;
  interrupted?: boolean;
  error?: string;
}

export type TtsTier = "answer" | "prompt";

const INDIC_LETTER = /[\u0900-\u0D7F]/;
const LATIN_LETTER = /[A-Za-z]/;
const HINGLISH_WORD = /\b(hai|hain|kya|aap|aapne|aapka|mein|main|maine|ka|ki|ke|ko|nahi|nahin|kar|karo|diya|diye|liya|rupaye|rupay|paisa|paise|aaj|kal|bacha|kharch|wapas|bolo|bataiye)\b/gi;

/** Speak in the script the text is written in: plain English text gets an English voice even when Hindi is chosen.
 *  Same rule as speak-tts (spokenLanguage in ttsConfig.ts). */
export function spokenLanguage(text: string, chosen: string): string {
  const base = chosen.trim().toLowerCase().split(/[-_]/)[0];
  if (base === "en" || base === "hinglish" || base === "auto") return chosen;
  if (INDIC_LETTER.test(text) || !LATIN_LETTER.test(text)) return chosen;
  const hinglish = (text.match(HINGLISH_WORD) ?? []).length;
  return base === "hi" && hinglish >= 2 ? "hinglish" : "en";
}

// "FLOVA" in capitals is spelt out letter by letter by the voices. Say it as one word, in the text's script.
const BRAND_SPOKEN: Record<string, string> = {
  hi: "फ्लोवा", mr: "फ्लोवा", kn: "ಫ್ಲೋವಾ", te: "ఫ్లోవా", ta: "ஃப்ளோவா", ml: "ഫ്ലോവ", gu: "ફ્લોવા", pa: "ਫਲੋਵਾ",
};

/** Writes FLOVA so it is spoken as one word ("Flowva", "फ्लोवा"), never as letters. */
export function speakableBrand(text: string, language: string): string {
  const base = language.trim().toLowerCase().split(/[-_]/)[0];
  // "Flova" in English is read "Flah-va"; "Flowva" sounds like the name (Flo-va).
  const word = BRAND_SPOKEN[base] ?? "Flowva";
  return text.replace(/(?<![A-Za-z])FLOVA(?![A-Za-z])/gi, word);
}

export interface TtsDeps {
  /** tier "answer" may use the paid voice (Sarvam); "prompt" (FLOVA's own questions) uses the free one (Bhashini). */
  invokeServerVoice?: (text: string, language: string, tier?: TtsTier) => Promise<{ audioBase64: string; mimeType?: string } | null>;
  playAudioDataUrl?: (dataUrl: string, signal: AbortSignal) => Promise<void>;
  androidSpeak?: (text: string, locale: string) => Promise<void>;
  androidStop?: () => Promise<void>;
  browserSpeak?: (text: string, locale: string, signal: AbortSignal) => Promise<void>;
  browserStop?: () => void;
  isAndroidNative?: () => boolean;
}

export const SUPPORTED_TTS_LANGUAGES = new Set([
  "auto",
  "kn",
  "hi",
  "te",
  "ta",
  "ml",
  "en",
  "mr",
  "gu",
  "pa",
  "hinglish",
]);

export function isSupportedTtsLanguage(lang: string): boolean {
  const norm = lang.trim().toLowerCase().replace(/-in$/, "");
  return SUPPORTED_TTS_LANGUAGES.has(norm);
}

function defaultIsAndroidNative(): boolean {
  try {
    return typeof Capacitor !== "undefined" && Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
  } catch {
    return false;
  }
}

// When the voice server says no for a reason that will not fix itself in seconds (key refused,
// FLOVA's own per-person limit), stop asking for a while: each reply then starts at once in the
// phone's voice instead of waiting on a call that will fail again.
export const SERVER_VOICE_PAUSE_MS = 10 * 60_000;
let serverVoicePausedUntil = 0;

/** True when the speak-tts answer means "do not retry soon". */
export function isLastingTtsFailure(status: number | undefined, body: unknown): boolean {
  const b = (body ?? {}) as { retryable?: unknown; code?: unknown };
  if (status === 429 || b.code === "RATE_LIMITED") return true;
  return b.retryable === false;
}

async function defaultInvokeServerVoice(text: string, language: string, tier: TtsTier = "prompt") {
  if (Date.now() < serverVoicePausedUntil) return null;
  const { data, error } = await supabase.functions.invoke("speak-tts", {
    body: { text, language, tier },
    timeout: 15_000, // a late voice is worse than the phone's own: fall back
  });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") {
      const body = await ctx.json().catch(() => null);
      if (isLastingTtsFailure(ctx.status, body)) serverVoicePausedUntil = Date.now() + SERVER_VOICE_PAUSE_MS;
    }
    return null;
  }
  if (!data || typeof data.audioBase64 !== "string" || !data.audioBase64) {
    return null;
  }
  return { audioBase64: data.audioBase64, mimeType: data.mimeType || "audio/wav" };
}

let ttsAudioContext: AudioContext | null = null;

/**
 * Plays the server voice through Web Audio. On some Android WebViews an <audio> element "ends" at 0.00 s
 * without a sound (seen on a phone on 2027-01-01) while Web Audio, which the listening sound uses, plays fine.
 */
async function playWithWebAudio(dataUrl: string, signal: AbortSignal): Promise<void> {
  const Ctx = (globalThis as any).AudioContext ?? (globalThis as any).webkitAudioContext;
  if (!Ctx) throw new Error("Web Audio unavailable.");
  if (!ttsAudioContext || ttsAudioContext.state === "closed") ttsAudioContext = new Ctx() as AudioContext;
  const ctx = ttsAudioContext;
  if (ctx.state !== "running") {
    // Without a recent tap the context may stay suspended: give up quickly and let the caller fall back.
    await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 1500))]);
    if ((ctx.state as string) !== "running") throw new Error("Audio is not allowed to start yet.");
  }
  const b64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const buffer = await ctx.decodeAudioData(bytes.buffer);
  if (signal.aborted) throw new Error("INTERRUPTED");
  await new Promise<void>((resolve, reject) => {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);
    const onAbort = () => {
      try {
        src.stop();
      } catch {
        /* already stopped */
      }
      reject(new Error("INTERRUPTED"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    src.onended = () => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    };
    src.start();
  });
}

async function defaultPlayAudioDataUrl(dataUrl: string, signal: AbortSignal): Promise<void> {
  try {
    await playWithWebAudio(dataUrl, signal);
    return;
  } catch (err) {
    if (err instanceof Error && err.message === "INTERRUPTED") throw err;
    // In the app the <audio> element can end silently, so fall back to the phone's own voice instead.
    if (Capacitor.isNativePlatform()) throw err;
  }
  return playWithAudioElement(dataUrl, signal);
}

function playWithAudioElement(dataUrl: string, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof Audio === "undefined") {
      reject(new Error("HTMLAudioElement unavailable."));
      return;
    }
    const audio = new Audio(dataUrl);
    const onAbort = () => {
      audio.pause();
      audio.src = "";
      reject(new Error("INTERRUPTED"));
    };
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener("abort", onAbort, { once: true });
    audio.onended = () => {
      signal.removeEventListener("abort", onAbort);
      audio.src = "";
      resolve();
    };
    audio.onerror = () => {
      signal.removeEventListener("abort", onAbort);
      audio.src = "";
      reject(new Error("Audio playback error."));
    };
    void audio.play().catch((err) => {
      signal.removeEventListener("abort", onAbort);
      audio.src = "";
      reject(err);
    });
  });
}

async function defaultAndroidSpeak(text: string, locale: string): Promise<void> {
  const plugin = (Capacitor as any)?.Plugins?.FlovaTts;
  if (!plugin || typeof plugin.speak !== "function") {
    throw new Error("FlovaTts plugin unavailable.");
  }
  await plugin.speak({ text, locale });
}

async function defaultAndroidStop(): Promise<void> {
  try {
    const plugin = (Capacitor as any)?.Plugins?.FlovaTts;
    if (plugin && typeof plugin.stop === "function") {
      await plugin.stop();
    }
  } catch {
    /* ignore */
  }
}

function defaultBrowserSpeak(text: string, locale: string, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      reject(new Error("Browser speechSynthesis unavailable."));
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = locale;
    const onAbort = () => {
      window.speechSynthesis.cancel();
      reject(new Error("INTERRUPTED"));
    };
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener("abort", onAbort, { once: true });
    utter.onend = () => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    };
    utter.onerror = () => {
      signal.removeEventListener("abort", onAbort);
      reject(new Error("Browser TTS error."));
    };
    window.speechSynthesis.speak(utter);
  });
}

function defaultBrowserStop(): void {
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}

/**
 * Stateful TTS controller guaranteeing single active playback, immediate interruption,
 * deterministic fallback hierarchy, and full resource cleanup.
 */
export function createTtsController(deps: TtsDeps = {}) {
  let seq = 0;
  let activeAbort: AbortController | null = null;

  const invokeServerVoice = deps.invokeServerVoice ?? defaultInvokeServerVoice;
  const playAudioDataUrl = deps.playAudioDataUrl ?? defaultPlayAudioDataUrl;
  const androidSpeak = deps.androidSpeak ?? defaultAndroidSpeak;
  const androidStop = deps.androidStop ?? defaultAndroidStop;
  const browserSpeak = deps.browserSpeak ?? defaultBrowserSpeak;
  const browserStop = deps.browserStop ?? defaultBrowserStop;
  const isAndroidNative = deps.isAndroidNative ?? defaultIsAndroidNative;

  function stop(): void {
    seq += 1;
    if (activeAbort) {
      activeAbort.abort();
      activeAbort = null;
    }
    browserStop();
    void androidStop();
  }

  async function speak(text: string, language = "auto", tier: TtsTier = "prompt"): Promise<TtsSpeakResult> {
    const clean = text.trim();
    if (!clean) {
      return { played: false, provider: "text_only", locale: "en-IN", error: "Empty text." };
    }

    stop();
    const mySeq = seq;
    const controller = new AbortController();
    activeAbort = controller;

    // Speak FLOVA's name as one word in the language the text is written in.
    const said = speakableBrand(clean, spokenLanguage(clean, language));

    if (!isSupportedTtsLanguage(language)) {
      return {
        played: false,
        provider: "text_only",
        locale: language,
        error: `Unsupported language '${language}'. Showing text response instead.`,
      };
    }

    const locale = resolveSpeechLocale(
      spokenLanguage(clean, language),
      typeof navigator !== "undefined" ? navigator.language : undefined
    );

    // 1. Primary: server voice for the language (Sarvam Bulbul, Bhashini as its backup)
    try {
      const voice = await invokeServerVoice(said, language, tier);
      if (mySeq !== seq || controller.signal.aborted) {
        return { played: false, provider: "server_voice", locale, interrupted: true };
      }
      if (voice?.audioBase64) {
        const mime = voice.mimeType || "audio/wav";
        await playAudioDataUrl(`data:${mime};base64,${voice.audioBase64}`, controller.signal);
        return { played: true, provider: "server_voice", locale };
      }
    } catch (err) {
      if (mySeq !== seq || controller.signal.aborted || (err instanceof Error && err.message === "INTERRUPTED")) {
        return { played: false, provider: "server_voice", locale, interrupted: true };
      }
    }

    // 2. Fallback: Android Native TextToSpeech
    if (isAndroidNative()) {
      try {
        await androidSpeak(said, locale);
        if (mySeq !== seq || controller.signal.aborted) {
          return { played: false, provider: "android_native", locale, interrupted: true };
        }
        return { played: true, provider: "android_native", locale };
      } catch (err) {
        if (mySeq !== seq || controller.signal.aborted || (err instanceof Error && err.message === "INTERRUPTED")) {
          return { played: false, provider: "android_native", locale, interrupted: true };
        }
      }
    }

    // 3. Secondary Fallback: Browser Web Speech API
    try {
      await browserSpeak(said, locale, controller.signal);
      if (mySeq !== seq || controller.signal.aborted) {
        return { played: false, provider: "browser_speech", locale, interrupted: true };
      }
      return { played: true, provider: "browser_speech", locale };
    } catch (err) {
      if (mySeq !== seq || controller.signal.aborted || (err instanceof Error && err.message === "INTERRUPTED")) {
        return { played: false, provider: "browser_speech", locale, interrupted: true };
      }
    }

    // 4. Text-only fallback
    return {
      played: false,
      provider: "text_only",
      locale,
      error: "Voice playback unavailable on this device. Showing text response.",
    };
  }

  return { speak, stop, cleanup: stop };
}
