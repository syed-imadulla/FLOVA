// Understand any work a person describes ("mehendi at weddings", "सिलाई का काम") through the
// understand-work edge function: the nearest FLOVA work type, a short name for the work, and two typical
// daily work costs. AI only suggests; the app shows it and the person can change it. Returns null when
// the AI is unreachable, slow or unsure, and the caller keeps the person's own words.
import { supabase } from "../lib/supabase";
import { WORK_PROFILES, type WorkProfile } from "../types/contracts";

export interface WorkUnderstanding {
  category: WorkProfile;
  label: string | null;
  costExamples: string | null;
}

const TIMEOUT_MS = 7000;

export function parseWorkUnderstanding(data: unknown): WorkUnderstanding | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  if (typeof d.category !== "string" || !(WORK_PROFILES as readonly string[]).includes(d.category)) return null;
  const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  return { category: d.category as WorkProfile, label: text(d.label, 40), costExamples: text(d.cost_examples, 60) };
}

export async function understandWork(text: string, language: string): Promise<WorkUnderstanding | null> {
  const clean = text.trim().slice(0, 300);
  if (clean.length < 2) return null;
  try {
    const call = supabase.functions.invoke("understand-work", { body: { text: clean, language } });
    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), TIMEOUT_MS));
    const res = await Promise.race([call, timeout]);
    if (!res || res.error) return null;
    return parseWorkUnderstanding(res.data);
  } catch {
    return null;
  }
}

/**
 * Combine what the phone already understood with the AI's reading. Known words win over an unsure
 * "other"; the AI's name for the work and its cost examples are used when it gives them.
 */
export function mergeWorkUnderstanding(
  current: { work: WorkProfile | null; workLabel: string | null; workCostHint: string | null },
  ai: WorkUnderstanding | null
): { work: WorkProfile | null; workLabel: string | null; workCostHint: string | null } {
  if (!ai) return current;
  const work = ai.category === "other" && current.work && current.work !== "other" ? current.work : ai.category;
  return { work, workLabel: ai.label ?? current.workLabel, workCostHint: ai.costExamples ?? current.workCostHint };
}
