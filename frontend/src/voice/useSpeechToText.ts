// Speech → text in the user's chosen language using the browser's speech recognition
// (Chrome / Android / Edge / iOS Safari 14.5+). Gives a live transcript while speaking and works
// even when the AI Edge Function is unavailable. The transcript is then sent for understanding.
import { useCallback, useEffect, useRef, useState } from "react";
import { playEarcon } from "./earcons";
import { quietSystemSounds } from "../native/systemSounds";

/** App language code → BCP-47 locale used by the recogniser. */
export const SPEECH_LOCALES: Record<string, string> = {
  en: "en-IN",
  hi: "hi-IN",
  kn: "kn-IN",
  ta: "ta-IN",
  te: "te-IN",
  mr: "mr-IN",
  ml: "ml-IN",
  gu: "gu-IN",
  pa: "pa-IN",
  hinglish: "hi-IN",
};

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((e: any) => void) | null;
  onerror: ((e: any) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
};

function getCtor(): (new () => Recognition) | null {
  if (typeof window === "undefined") return null;
  const w = window as any;
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export type SpeechStatus = "idle" | "listening" | "done" | "error";

export function useSpeechToText() {
  const Ctor = getCtor();
  const [status, setStatus] = useState<SpeechStatus>("idle");
  const [finalText, setFinalText] = useState("");
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  const recRef = useRef<Recognition | null>(null);
  const finalRef = useRef("");
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noSpeechTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
    silenceTimerRef.current = null;
    if (noSpeechTimerRef.current) clearTimeout(noSpeechTimerRef.current);
    noSpeechTimerRef.current = null;
  };

  useEffect(
    () => () => {
      clearTimer();
      recRef.current?.abort();
      quietSystemSounds(false, 800);
    },
    []
  );

  const start = useCallback(
    (lang: string, opts?: { silenceMs?: number; maxSeconds?: number; noSpeechMs?: number; quiet?: boolean }) => {
      if (!Ctor) return;
      const silenceMs = opts?.silenceMs ?? 1600;
      const maxSeconds = opts?.maxSeconds ?? 45;
      const noSpeechMs = opts?.noSpeechMs;
      const quiet = opts?.quiet === true;
      let heard = false;
      recRef.current?.abort();
      finalRef.current = "";
      setFinalText("");
      setInterim("");
      setError(null);
      setSeconds(0);

      const rec = new Ctor();
      rec.lang = lang === "auto" ? (navigator.language?.endsWith("-IN") ? navigator.language : "en-IN") : SPEECH_LOCALES[lang] ?? "en-IN";
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      rec.onstart = () => {
        listening = true;
        setStatus("listening");
        const t0 = Date.now();
        clearTimer();
        timerRef.current = setInterval(() => {
          const s = Math.floor((Date.now() - t0) / 1000);
          setSeconds(s);
          if (s >= maxSeconds) rec.stop(); // keep notes short and bounded
        }, 250);
        if (noSpeechMs && noSpeechMs > 0) {
          noSpeechTimerRef.current = setTimeout(() => {
            if (!finalRef.current && !heard) {
              try {
                rec.stop();
              } catch {
                /* ignore */
              }
            }
          }, noSpeechMs);
        }
      };
      rec.onresult = (e: any) => {
        if (noSpeechTimerRef.current) {
          clearTimeout(noSpeechTimerRef.current);
          noSpeechTimerRef.current = null;
        }
        let live = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) finalRef.current = `${finalRef.current} ${r[0].transcript}`.trim();
          else live += r[0].transcript;
        }
        if (finalRef.current || live) heard = true;
        setFinalText(finalRef.current);
        setInterim(live);
        if (finalRef.current || live) {
          if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
          silenceTimerRef.current = setTimeout(() => {
            try {
              rec.stop();
            } catch {
              /* ignore */
            }
          }, silenceMs);
        }
      };
      rec.onerror = (e: any) => {
        const code = e?.error as string;
        if (code === "aborted") return;
        if (quiet && code === "no-speech") return;
        const msg =
          code === "not-allowed" || code === "service-not-allowed"
            ? "Microphone access is blocked. Allow it in your browser's site settings and try again."
            : code === "no-speech"
              ? "Didn't hear anything. Tap the mic and speak a little louder."
              : code === "network"
                ? "Speech recognition needs an internet connection."
                : code === "language-not-supported"
                  ? "This language isn't supported for speech on this phone. Try another language or type."
                  : `Speech recognition stopped (${code}).`;
        setError(msg);
      };
      rec.onend = () => {
        // A session replaced by a newer one (start() aborts the old) must not touch the new one.
        if (recRef.current !== rec) return;
        if (listening) playEarcon("end");
        quietSystemSounds(false, 800);
        clearTimer();
        setInterim("");
        recRef.current = null;
        if (finalRef.current) {
          setStatus("done");
        } else if (quiet) {
          setStatus("idle");
        } else {
          setStatus("error");
          setError((cur) => cur ?? "Didn't catch that. Tap the mic and try again.");
        }
      };

      recRef.current = rec;
      // FLOVA's own sound, and the stock beeps silenced for the session.
      let listening = false;
      quietSystemSounds(true);
      playEarcon("start");
      try {
        rec.start();
      } catch {
        quietSystemSounds(false);
        setError("Couldn't start the microphone. Please try again.");
        setStatus("error");
      }
    },
    [Ctor]
  );

  const stop = useCallback(() => recRef.current?.stop(), []);
  const reset = useCallback(() => {
    recRef.current?.abort();
    finalRef.current = "";
    setFinalText("");
    setInterim("");
    setError(null);
    setStatus("idle");
  }, []);

  return { supported: !!Ctor, status, finalText, interim, error, seconds, start, stop, reset };
}
