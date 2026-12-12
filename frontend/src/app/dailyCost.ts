// FLOVA | One rule for the person's usual daily costs, used by every screen.
// - A cost of ₹0 is known: the person said zero / nothing.
// - A missing cost (null) is unknown: skipped, "don't know", or left empty.
// The usual daily cost is known only when BOTH home and work costs are known. Nothing is guessed:
// an unknown cost is never treated as ₹0.
import type { Paise } from "../types/contracts";

export interface DailyCostProfile {
  dailyLivingEstimate: Paise | null;
  dailyWorkEstimate: Paise | null;
}

/** Home + work per day when both are known (₹0 counts as known); null when either is unknown. */
export function usualDailyCostPaise(p: DailyCostProfile | null | undefined): Paise | null {
  if (!p || p.dailyLivingEstimate === null || p.dailyWorkEstimate === null) return null;
  if (p.dailyLivingEstimate === undefined || p.dailyWorkEstimate === undefined) return null;
  return p.dailyLivingEstimate + p.dailyWorkEstimate;
}

export type MissingDailyCost = "home" | "work" | "both" | null;

/** Which daily cost is still unknown. */
export function missingDailyCost(p: DailyCostProfile | null | undefined): MissingDailyCost {
  if (!p) return "both";
  const home = p.dailyLivingEstimate === null || p.dailyLivingEstimate === undefined;
  const work = p.dailyWorkEstimate === null || p.dailyWorkEstimate === undefined;
  return home && work ? "both" : home ? "home" : work ? "work" : null;
}

/** One plain ask for the missing cost ("Add your daily home cost (food, rent, family)…"). */
export function addDailyCostAsk(missing: MissingDailyCost): string | null {
  if (missing === null) return null;
  const what =
    missing === "home"
      ? "your daily home cost (food, rent, family)"
      : missing === "work"
        ? "your daily work cost (fuel, phone, tools)"
        : "your daily home and work costs";
  return `Add ${what} in Profile. Put 0 if it is nothing.`;
}

/** Same answer from the runway's missing-input list (which already counts learned costs). */
export function missingDailyCostFromInputs(missingInputs: readonly string[] | null | undefined): MissingDailyCost {
  const list = missingInputs ?? [];
  const home = list.some((m) => /daily living estimate/i.test(m));
  const work = list.some((m) => /daily work estimate/i.test(m));
  return home && work ? "both" : home ? "home" : work ? "work" : null;
}
