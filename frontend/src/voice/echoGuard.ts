// =====================================================================
// Flova | Echo guard
// The phone's microphone can hear Flova's own voice. Speech that mostly
// repeats something Flova said in the last few seconds is treated as an
// echo and ignored, so Flova never acts on (or confirms) its own words.
// =====================================================================

export interface SpokenLine {
  text: string;
  at: number;
}

const ECHO_WINDOW_MS = 30_000;
const ECHO_OVERLAP = 0.6;

function words(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length > 0);
}

/** True when most of the heard words appear in something Flova said recently. */
export function isEchoOfAssistant(heard: string, spoken: SpokenLine[], now = Date.now()): boolean {
  const heardWords = words(heard);
  // Short replies ("yes save it", "work cost") are real answers to Flova's question, never echoes.
  if (heardWords.length < 4) return false;
  for (const line of spoken) {
    if (now - line.at > ECHO_WINDOW_MS) continue;
    const said = new Set(words(line.text));
    if (said.size === 0) continue;
    const shared = heardWords.filter((w) => said.has(w)).length;
    // An echo repeats most of Flova's sentence. An answer reuses only part of it: "यह काम के लिए था" to
    // "घर के लिए या काम के लिए?" shares most of its own words but covers little of the question.
    const covered = new Set(heardWords.filter((w) => said.has(w))).size / said.size;
    if (shared / heardWords.length >= ECHO_OVERLAP && covered >= ECHO_OVERLAP) return true;
  }
  return false;
}

/** Keeps the last few lines Flova spoke, newest last. */
export function rememberSpoken(list: SpokenLine[], text: string, now = Date.now()): SpokenLine[] {
  return [...list.filter((l) => now - l.at <= ECHO_WINDOW_MS), { text, at: now }].slice(-6);
}
