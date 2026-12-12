import { addWishContribution, createWishGoal, withdrawFromWishGoal } from "../services/wish";
import type { Paise, WishGoal } from "../types/contracts";
import { L } from "../ui/labels";

export async function keepForSlowWeek(params: {
  amountPaise: Paise;
  leanWeekGoal: WishGoal | null;
  targetPaise: Paise;
  note?: string;
}): Promise<{ goalId: string; amountPaise: Paise }> {
  const { amountPaise, leanWeekGoal, targetPaise, note = "Kept for slow week" } = params;
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
    throw new Error("Keep amount must be greater than zero.");
  }
  let goalId = leanWeekGoal?.id;
  if (!goalId) {
    const created = await createWishGoal({
      title: L.slowWeekPotTitle.en,
      targetAmountPaise: Math.max(targetPaise, amountPaise, 10000),
      category: "lean_week",
      targetDate: null,
    });
    goalId = created.id;
  }
  await addWishContribution(goalId, {
    amountPaise,
    notes: note,
  });
  return { goalId, amountPaise };
}

/** Creates the slow-week pot with its goal and nothing in it yet (money is only added when the person says they kept it). */
export async function startSlowWeekPot(targetPaise: Paise): Promise<{ goalId: string }> {
  if (!Number.isSafeInteger(targetPaise) || targetPaise <= 0) throw new Error("Goal must be greater than zero.");
  const created = await createWishGoal({
    title: L.slowWeekPotTitle.en,
    targetAmountPaise: Math.max(targetPaise, 10000),
    category: "lean_week",
    targetDate: null,
  });
  return { goalId: created.id };
}

export async function useFromSlowWeek(params: {
  amountPaise: Paise;
  leanWeekGoal: WishGoal;
  note?: string;
}): Promise<{ goalId: string; amountPaise: Paise }> {
  const { amountPaise, leanWeekGoal, note = "Used in short week" } = params;
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
    throw new Error("Use amount must be greater than zero.");
  }
  await withdrawFromWishGoal(leanWeekGoal.id, amountPaise, note);
  return { goalId: leanWeekGoal.id, amountPaise };
}
