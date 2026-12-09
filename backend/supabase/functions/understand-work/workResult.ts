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

