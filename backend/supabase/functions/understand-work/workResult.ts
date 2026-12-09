// What understand-work may return to the app. Pure, so it is tested without the server.

export const WORK_TYPES = [
  "delivery", "driver", "service", "freelancer", "independent_business",
  "small_vendor", "daily_wage", "seasonal_worker", "other",
] as const;
type WorkType = (typeof WORK_TYPES)[number];

/** Keeps only what the app can use; anything unexpected becomes a safe default. */
export function cleanResult(raw: unknown): { category: WorkType; label: string | null; cost_examples: string | null } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const cat = typeof r.category === "string" ? r.category.trim().toLowerCase() : "";
  const category = (WORK_TYPES as readonly string[]).includes(cat) ? (cat as WorkType) : "other";
  const tidy = (v: unknown, max: number) =>
    typeof v === "string" && v.trim() ? v.replace(/[\r\n"<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : null;
  return { category, label: tidy(r.label, 40), cost_examples: tidy(r.cost_examples, 60) };
}


/** Preferred Groq chat models, best first. Groq retires models, so the live list decides. */
export const PREFERRED_MODELS = ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b", "llama-3.3-70b-versatile"];

/** Models to try: a pinned one (GROQ_CHAT_MODEL), preferred ones Groq offers, then other chat models. */
export function pickModels(listed: string[], pinned?: string | null, max = 3): string[] {
  const chat = listed.filter((id) => !/whisper|tts|guard|playai|orpheus|distil|compound|allam|vision|safeguard/i.test(id));
  const ordered = [
    ...(pinned ? [pinned] : []),
    ...PREFERRED_MODELS.filter((m) => listed.includes(m)),
    ...chat,
    ...(listed.length ? [] : PREFERRED_MODELS),
  ];
  return [...new Set(ordered)].slice(0, max);
}

/** Extra request fields some model families need (reasoning models think briefly, answer in JSON). */
export function modelOptions(model: string): Record<string, unknown> {
  if (/gpt-oss/i.test(model)) return { reasoning_effort: "low", max_tokens: 600 };
  if (/qwen/i.test(model)) return { reasoning_format: "hidden", max_tokens: 600 };
  return { max_tokens: 200 };
}
