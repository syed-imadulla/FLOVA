import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  learnDailyEssentials,
  learnedEssentialsChanged,
  resolveDailyEssentials,
  type EssentialsTx,
} from "../../engine/spendingIntelligence";
import { learnInflowRhythm, type StabilityTx } from "../../stability/weekPattern";
import { loadRunwayInput, refreshLearnedEssentials } from "../data";
import { mockState, resetMockState } from "./mockSupabase";
import type { Profile } from "../../types/contracts";

const TODAY = "2026-12-31";

function dayISO(daysAgo: number): string {
  const t = new Date(Date.UTC(2026, 11, 31) - daysAgo * 86_400_000);
  return t.toISOString().slice(0, 10);
}

/** One home expense of `paise` on each of the last `days` days (1 = yesterday). */
function dailyHome(days: number, paise: number, extra: Partial<EssentialsTx> = {}): EssentialsTx[] {
  return Array.from({ length: days }, (_, i) => ({
    type: "expense" as const, amountPaise: paise, date: dayISO(i + 1), ownership: "mine" as const, expenseType: "living" as const, category: "food", ...extra,
  }));
}

describe("Learning daily home and work spending", () => {
  it("is not ready with fewer than 14 days of history", () => {
    const r = learnDailyEssentials(dailyHome(10, 9000), TODAY);
    assert.equal(r.ready, false);
    assert.equal(r.livingPaise, null);
    assert.equal(r.observedDays, 10);
  });

  it("learns the average per calendar day once 14+ days are covered", () => {
    const r = learnDailyEssentials(dailyHome(20, 9000), TODAY);
    assert.equal(r.ready, true);
    assert.equal(r.livingPaise, 9000);
    assert.equal(r.workPaise, 0);
  });

  it("days with no spending count, so the average is per day, not per spending day", () => {
    // Spending every other day over 20 days: ₹100 on 10 days → ₹50 a day.
    const txs = dailyHome(20, 10000).filter((_, i) => i % 2 === 1); // days 2, 4 … 20
    const r = learnDailyEssentials(txs, TODAY);
    assert.equal(r.ready, true);
    assert.equal(r.livingPaise, 5000);
  });

  it("needs at least 7 days with entries", () => {
    const sparse: EssentialsTx[] = [dailyHome(20, 9000)[19], ...dailyHome(3, 9000)];
    const r = learnDailyEssentials(sparse, TODAY);
    assert.equal(r.observedDays, 20);
    assert.equal(r.ready, false);
  });

  it("splits home and work by the entry's own type", () => {
    const txs = [...dailyHome(15, 8000), ...dailyHome(15, 3000, { expenseType: "work", category: "fuel" })];
    const r = learnDailyEssentials(txs, TODAY);
    assert.equal(r.livingPaise, 8000);
    assert.equal(r.workPaise, 3000);
  });

  it("leaves out customer money, monthly bills, income and today", () => {
    const txs = [
      ...dailyHome(15, 8000),
      { type: "expense" as const, amountPaise: 500000, date: dayISO(2), ownership: "not_mine" as const, expenseType: "living" as const },
      { type: "expense" as const, amountPaise: 300000, date: dayISO(3), ownership: "mine" as const, expenseType: "living" as const, category: "rent" },
      { type: "expense" as const, amountPaise: 200000, date: dayISO(4), ownership: "mine" as const, expenseType: "living" as const, category: "emi" },
      { type: "income" as const, amountPaise: 900000, date: dayISO(5), ownership: "mine" as const },
      { type: "expense" as const, amountPaise: 999900, date: TODAY, ownership: "mine" as const, expenseType: "living" as const },
    ];
    assert.equal(learnDailyEssentials(txs, TODAY).livingPaise, 8000);
  });

  it("one unusually large day counts as at most 3 normal days", () => {
    const txs = [...dailyHome(20, 10000), { type: "expense" as const, amountPaise: 1500000, date: dayISO(5), ownership: "mine" as const, expenseType: "living" as const, category: "other" }];
    const r = learnDailyEssentials(txs, TODAY);
    // Day 5 becomes ₹100 + capped extra: the day total is capped at 3 × ₹100.
    assert.equal(r.livingPaise, Math.round((19 * 10000 + 30000) / 20));
  });

  it("only looks at the last 30 completed days", () => {
    const old = { type: "expense" as const, amountPaise: 9_000_000, date: dayISO(45), ownership: "mine" as const, expenseType: "living" as const };
    const r = learnDailyEssentials([old, ...dailyHome(20, 9000)], TODAY);
    assert.equal(r.livingPaise, 9000);
  });
});

describe("Which daily cost FLOVA uses", () => {
  const stated = { livingPaise: 10000, workPaise: null };
  const learned = { livingPaise: 9200, workPaise: 0 };

  it("auto: learned once ready, else the person's answer", () => {
    assert.deepEqual(resolveDailyEssentials({ stated, learned, prefer: "auto" }), { livingPaise: 9200, workPaise: 0, livingFrom: "learned", workFrom: "learned" });
    assert.deepEqual(resolveDailyEssentials({ stated, learned: null, prefer: "auto" }), { livingPaise: 10000, workPaise: null, livingFrom: "stated", workFrom: null });
  });

  it("mine: the person's answer, falling back to learned only where they gave none", () => {
    assert.deepEqual(resolveDailyEssentials({ stated, learned, prefer: "mine" }), { livingPaise: 10000, workPaise: 0, livingFrom: "stated", workFrom: "learned" });
  });

  it("skipped onboarding and nothing learned stays unknown, never 0", () => {
    const r = resolveDailyEssentials({ stated: { livingPaise: null, workPaise: null }, learned: { livingPaise: null, workPaise: null }, prefer: "auto" });
    assert.equal(r.livingPaise, null);
    assert.equal(r.workPaise, null);
  });

  it("stores again only on a 5% move or a change in readiness", () => {
    assert.equal(learnedEssentialsChanged({ livingPaise: 10000, workPaise: 0 }, { livingPaise: 10400, workPaise: 0 }), false);
    assert.equal(learnedEssentialsChanged({ livingPaise: 10000, workPaise: 0 }, { livingPaise: 10500, workPaise: 0 }), true);
    assert.equal(learnedEssentialsChanged({ livingPaise: null, workPaise: null }, { livingPaise: 9000, workPaise: 0 }), true);
    assert.equal(learnedEssentialsChanged({ livingPaise: 9000, workPaise: 0 }, { livingPaise: null, workPaise: null }), true);
  });
});

describe("When money usually comes in", () => {
  const income = (daysAgo: number, cat: string | null = "earned"): StabilityTx => ({
    type: "income", amount: "100.00", ownership: "mine", transaction_date: dayISO(daysAgo), inflow_category: cat as StabilityTx["inflow_category"],
  });

  it("before history, the payout answer is the starting guess", () => {
    const daily = learnInflowRhythm({ transactions: [], todayISO: TODAY, payoutPattern: "daily" });
    assert.deepEqual([daily.typicalGapDays, daily.source, daily.daysUntilNext], [1, "answer", 1]);
    const weekly = learnInflowRhythm({ transactions: [income(2)], todayISO: TODAY, payoutPattern: "weekly" });
    assert.deepEqual([weekly.typicalGapDays, weekly.source, weekly.daysUntilNext], [7, "answer", 5]);
  });

  it("per job / variable answers give no date rather than a guess", () => {
    for (const p of ["per_job", "milestone", "variable"]) {
      const r = learnInflowRhythm({ transactions: [], todayISO: TODAY, payoutPattern: p });
      assert.equal(r.typicalGapDays, null);
      assert.equal(r.nextExpectedISO, null);
    }
  });

  it("learns the usual gap from history, which replaces the answer", () => {
    const txs = [income(12), income(9), income(6), income(3)];
    const r = learnInflowRhythm({ transactions: txs, todayISO: TODAY, payoutPattern: "daily" });
    assert.equal(r.source, "history");
    assert.equal(r.typicalGapDays, 3);
    assert.equal(r.nextExpectedISO, TODAY);
    assert.equal(r.daysUntilNext, 0);
    assert.equal(r.overdue, false);
  });

  it("pocket money and family support count; gifts and customer money do not", () => {
    const txs = [income(8, "pocket_money"), income(6, "family_support"), income(4, "pocket_money"), income(2, "pocket_money"), income(1, "gift"),
      { ...income(1), ownership: "not_mine" as const }];
    const r = learnInflowRhythm({ transactions: txs, todayISO: TODAY, payoutPattern: "variable" });
    assert.equal(r.inflowDays, 4);
    assert.equal(r.typicalGapDays, 2);
    assert.equal(r.lastInflowISO, dayISO(2));
  });

  it("marks money that is later than usual", () => {
    const txs = [income(20), income(19), income(18), income(17)];
    const r = learnInflowRhythm({ transactions: txs, todayISO: TODAY });
    assert.equal(r.typicalGapDays, 1);
    assert.equal(r.overdue, true);
    assert.equal(r.daysUntilNext, 0);
  });
});

describe("Stored learning on the profile", () => {
  const baseProfile = (over: Partial<Profile> = {}): Profile => ({
    id: "test-user-id", display_name: "Asha", work_profile: "other", payout_pattern: "daily", income_variability: "variable",
    handles_cod: false, safe_runway_buffer: null, preferred_language: "en", daily_living_estimate: "100.00", daily_work_estimate: null,
    onboarding_completed: true, created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z",
    learned_daily_living: null, learned_daily_work: null, learned_days: null, learned_at: null, essentials_source: "auto",
    ...over,
  });

  beforeEach(() => resetMockState());

  function seedHome(days: number, rupees: string) {
    for (let i = 1; i <= days; i += 1) {
      mockState.transactions.push({
        id: `t${i}`, user_id: "test-user-id", type: "expense", amount: rupees, category: "food", description: null, expense_type: "living",
        ownership: "mine", payout_id: null, transaction_date: dayISO(i), source: "manual", created_at: `${dayISO(i)}T10:00:00Z`, updated_at: `${dayISO(i)}T10:00:00Z`,
      } as any);
    }
  }

  it("learns and stores without touching the onboarding answer", async () => {
    seedHome(20, "92.00");
    mockState.profile = baseProfile() as any;
    const learned = await refreshLearnedEssentials(baseProfile(), TODAY);
    assert.equal(learned?.livingPaise, 9200);
    const stored = mockState.profile as any;
    assert.equal(stored.learned_daily_living, "92.00");
    assert.equal(stored.daily_living_estimate, "100.00");
    assert.equal(stored.learned_days, 20);
  });

  it("reuses today's stored values without recomputing", async () => {
    seedHome(20, "92.00");
    const p = baseProfile({ learned_daily_living: "80.00", learned_daily_work: "0.00", learned_days: 20, learned_at: `${TODAY}T05:00:00` });
    const learned = await refreshLearnedEssentials(p, TODAY);
    assert.equal(learned?.livingPaise, 8000);
  });

  it("does nothing before the learning columns exist", async () => {
    const { essentials_source: _drop, ...old } = baseProfile();
    assert.equal(await refreshLearnedEssentials(old as Profile, TODAY), null);
  });

  it("runway input carries the effective value and keeps the person's own answer beside it", async () => {
    mockState.profile = baseProfile({ learned_daily_living: "92.00", learned_daily_work: "0.00", learned_days: 20, learned_at: new Date().toISOString() }) as any;
    const input = await loadRunwayInput();
    assert.equal(input.profile.dailyLivingEstimate, 9200);
    assert.equal(input.profile.statedDailyLivingEstimate, 10000);
    assert.equal(input.profile.essentialsFrom?.living, "learned");

    mockState.profile = { ...(mockState.profile as any), essentials_source: "mine" };
    const mine = await loadRunwayInput();
    assert.equal(mine.profile.dailyLivingEstimate, 10000);
    assert.equal(mine.profile.essentialsFrom?.living, "stated");
  });
});
