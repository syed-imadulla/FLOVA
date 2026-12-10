import test from "node:test";
import assert from "node:assert/strict";
import { L } from "../../ui/labels";
import {
  DEFAULT_REMINDER_PREFS,
  REMINDER_COPY,
  buildReminderPlan,
  planSundayStabilityReminder,
  resolveReminderLang,
  type ReminderPlanInput,
} from "../../notifications/reminderPlan";
import {
  executeFinancialTool,
  formatSlowWeekAnswer,
  planFinancialQuery,
  type SlowWeekStatusToolData,
} from "../../ai/financialTools";
import { composeFinancialIntelligence } from "../../app/financialIntelligence";
import { sanitizeVoiceExtraction } from "../../../../backend/supabase/functions/process-voice/intentSchema";
import type { RunwayInput, WishGoal } from "../../types/contracts";

// Wednesday 2026-12-09 10:00 IST -> next Sunday is 2026-12-13 19:00
const NOW_WED = new Date(2026, 11, 9, 10, 0, 0);

const baseRunwayInput: RunwayInput = {
  profile: {
    workProfile: "service",
    payoutPattern: "variable",
    dailyLivingEstimate: 25000,
    dailyWorkEstimate: 15000,
    incomeVariability: "variable",
    handlesCod: false,
  },
  latestCheckin: {
    cash: 600000,
    bank: 200000,
    notMine: 0,
    checkedAt: "2026-12-09T08:00:00Z",
  },
  transactionsSinceCheckin: [],
  payouts: [],
  commitments: [],
  peerDebts: [],
};

const threeCompletedWeeks = [
  { type: "income" as const, amount: "3000.00" as const, ownership: "mine" as const, inflow_category: "earned" as const, transaction_date: "2026-11-16" },
  { type: "income" as const, amount: "3000.00" as const, ownership: "mine" as const, inflow_category: "earned" as const, transaction_date: "2026-11-23" },
  { type: "income" as const, amount: "3000.00" as const, ownership: "mine" as const, inflow_category: "earned" as const, transaction_date: "2026-11-30" },
];

test("Phase 3: Hindi labels exist for all 4 StabilityCard states and resolveReminderLang works", () => {
  assert.equal(resolveReminderLang("hi"), "hi");
  assert.equal(resolveReminderLang("en"), "en");
  assert.equal(resolveReminderLang(null), "en");
  assert.ok(L.stabilityLearning.hi.length > 0);
  assert.ok(L.stabilityGoodPrompt.hi.length > 0);
  assert.ok(L.stabilityLeanPrompt.hi.length > 0);
  assert.ok(L.stabilityProgress.hi.length > 0);
});

test("Phase 3: Sunday stability reminder schedules on Sunday 19:00, skips when kept/nothing/pref off", () => {
  const goodTxs = [
    ...threeCompletedWeeks,
    { type: "income" as const, amount: "5800.00" as const, ownership: "mine" as const, inflow_category: "earned" as const, transaction_date: "2026-12-08" },
  ];

  const basePlanInput: ReminderPlanInput = {
    language: "en",
    runwayInput: baseRunwayInput,
    commitments: [],
    payouts: [],
    peerDebts: [],
    hasActivityToday: true,
    stabilityContext: {
      transactions: goodTxs,
      wishGoals: [],
      debtSettlements: [],
    },
  };

  // Good week -> 1 stability reminder on Sunday 2026-12-13 at 19:00
  const sun = planSundayStabilityReminder(basePlanInput, NOW_WED);
  assert.ok(sun);
  assert.equal(sun.type, "stability");
  assert.equal(sun.fireAt.getDay(), 0); // Sunday
  assert.equal(sun.fireAt.getHours(), 19);
  assert.equal(sun.fireAt.getMinutes(), 0);
  assert.ok(sun.body.includes("₹1,400"));

  // Already kept ₹1,400 this week -> none
  const keptGoal: WishGoal = {
    id: "g1",
    user_id: "u1",
    title: "Slow-week money",
    target_amount: "2800.00",
    saved_amount: "1400.00",
    category: "lean_week",
    status: "active",
    created_at: "2026-12-08T00:00:00Z",
    updated_at: "2026-12-08T00:00:00Z",
    contributions: [
      { id: "c1", goal_id: "g1", user_id: "u1", amount: "1400.00", contributed_at: "2026-12-08", created_at: "2026-12-08T10:00:00Z" },
    ],
  };
  assert.equal(
    planSundayStabilityReminder(
      { ...basePlanInput, stabilityContext: { transactions: goodTxs, wishGoals: [keptGoal], debtSettlements: [] } },
      NOW_WED
    ),
    null
  );

  // Nothing to do (normal week) -> none
  assert.equal(
    planSundayStabilityReminder(
      { ...basePlanInput, stabilityContext: { transactions: threeCompletedWeeks, wishGoals: [], debtSettlements: [] } },
      NOW_WED
    ),
    null
  );

  // Pref off -> none in buildReminderPlan
  const planOff = buildReminderPlan(basePlanInput, { ...DEFAULT_REMINDER_PREFS, stability: false }, NOW_WED);
  assert.equal(planOff.some((r) => r.type === "stability"), false);

  // All 5 languages have stability copy
  for (const lang of ["en", "hi", "kn", "ta", "te"] as const) {
    assert.ok(REMINDER_COPY[lang].stabilityKeepOnly("₹1,000").length > 0);
  }
});

test("Phase 3: get_slow_week_status tool, routing, and en/hi answers (including empty pot and no debt)", () => {
  const snapshot = composeFinancialIntelligence({
    runwayInput: baseRunwayInput,
    todayISO: "2026-12-09",
    horizonDays: 7,
  });

  const pot: WishGoal = {
    id: "g1",
    user_id: "u1",
    title: "Slow-week money",
    target_amount: "2800.00",
    saved_amount: "2450.00",
    category: "lean_week",
    status: "active",
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    contributions: [],
  };

  const res = executeFinancialTool(
    "get_slow_week_status",
    {},
    {
      snapshot,
      runwayInput: baseRunwayInput,
      todayISO: "2026-12-09",
      transactions: threeCompletedWeeks.map((t, i) => ({
        ...t,
        id: `t${i}`,
        user_id: "u1",
        category: "service",
        description: null,
        expense_type: null,
        ownership: "mine",
        payout_id: null,
        source: "manual",
        created_at: `${t.transaction_date}T10:00:00Z`,
        updated_at: `${t.transaction_date}T10:00:00Z`,
      })),
      wishGoals: [pot],
      peerDebts: [],
      debtSettlements: [
        { id: "s1", user_id: "u1", debt_id: "d1", direction: "repayment_out", amount_paise: 150000, payment_mode: "upi", reference_id: null, settled_at: "2026-12-05T10:00:00Z", notes: null, created_at: "2026-12-05T10:00:00Z" },
      ],
    }
  );

  assert.equal(res.ok, true);
  if (res.ok) {
    const d = res.data as SlowWeekStatusToolData;
    assert.equal(d.status, "ready");
    assert.equal(d.savedPaise, 245000);
    assert.equal(d.coverDays, 6); // floor(2450 / 400) = 6
    assert.equal(d.debtNetChangePaise, 150000);
    const enAns = formatSlowWeekAnswer(d, "en");
    const hiAns = formatSlowWeekAnswer(d, "hi");
    assert.ok(enAns.includes("₹2,450"));
    assert.ok(enAns.includes("gave back ₹1,500"));
    assert.ok(hiAns.includes("₹2,450"));
  }

  // Empty pot + learning state
  const learningRes = formatSlowWeekAnswer(
    {
      status: "learning",
      savedPaise: 0,
      coverDays: 0,
      targetPaise: 280000,
      percentReached: 0,
      normalWeekPaise: 0,
      thisWeekEarnedPaise: 0,
      goodWeek: false,
      leanWeek: false,
      debtNetChangePaise: 0,
      debtOwedNowPaise: 0,
    },
    "en"
  );
  assert.ok(learningRes.includes("still learning"));

  // Query routing
  const plan1 = planFinancialQuery({ text: "am I ready for a slow week?" });
  assert.equal(plan1?.calls[0].tool, "get_slow_week_status");
  const plan2 = planFinancialQuery({ text: "agla hafta kam kamai hua toh" });
  assert.equal(plan2?.calls[0].tool, "get_slow_week_status");
});

test("Phase 3: process-voice schema validates slow_week_keep and slow_week_use", () => {
  const validKeep = sanitizeVoiceExtraction(
    { entry_intent: "slow_week_keep", action_intent: "create", slow_week_action: { action: "keep", amount: 1000 } },
    "Keep 1000 for slow week"
  );
  assert.equal(validKeep.extraction.entry_intent, "slow_week_keep");
  assert.equal(validKeep.extraction.slow_week_action.amount, 1000);

  const validUse = sanitizeVoiceExtraction(
    { entry_intent: "slow_week_use", action_intent: "create", slow_week_action: { action: "use", amount: 500 } },
    "Use 500 from slow week money"
  );
  assert.equal(validUse.extraction.entry_intent, "slow_week_use");
  assert.equal(validUse.extraction.slow_week_action.amount, 500);

  // Invalid amounts rejected
  const zeroKeep = sanitizeVoiceExtraction(
    { entry_intent: "slow_week_keep", action_intent: "create", slow_week_action: { action: "keep", amount: 0 } },
    "Keep 0 for slow week"
  );
  assert.equal(zeroKeep.extraction.entry_intent, "unknown");

  const hugeKeep = sanitizeVoiceExtraction(
    { entry_intent: "slow_week_keep", action_intent: "create", slow_week_action: { action: "keep", amount: 2000000 } },
    "Keep 2000000 for slow week"
  );
  assert.equal(hugeKeep.extraction.entry_intent, "unknown");
});

test("Phase 3 fix: Sunday reminder stays in its own Mon–Sun week (never carries old amounts)", () => {
  const weekTxs = (date: string) => [
    ...threeCompletedWeeks,
    { type: "income" as const, amount: "5800.00" as const, ownership: "mine" as const, inflow_category: "earned" as const, transaction_date: date },
  ];
  const input = (date: string): ReminderPlanInput => ({
    language: "en",
    runwayInput: baseRunwayInput,
    commitments: [],
    payouts: [],
    peerDebts: [],
    hasActivityToday: true,
    stabilityContext: { transactions: weekTxs(date), wishGoals: [], debtSettlements: [] },
  });

  // Sunday 18:00 -> today at 19:00
  const sun18 = planSundayStabilityReminder(input("2026-12-08"), new Date(2026, 11, 13, 18, 0, 0));
  assert.ok(sun18);
  assert.equal(sun18.fireAt.getDate(), 13);
  assert.equal(sun18.fireAt.getHours(), 19);

  // Sunday 19:30 -> this week's reminder time has passed; do NOT roll to next Sunday
  assert.equal(planSundayStabilityReminder(input("2026-12-08"), new Date(2026, 11, 13, 19, 30, 0)), null);

  // Monday -> the coming Sunday, 6 days ahead
  const mon = planSundayStabilityReminder(input("2026-12-07"), new Date(2026, 11, 7, 10, 0, 0));
  assert.ok(mon);
  assert.equal(mon.fireAt.getDate(), 13);
  assert.equal(mon.fireAt.getDay(), 0);
});

test("Phase 3 fix: slow-week answer uses 8 weeks of history and this month's udhaar repayments", () => {
  // 8 completed weeks of ₹3,000 (Mondays 12 Oct .. 30 Nov) — matches Home's 63-day window.
  const mondays = ["2026-10-12", "2026-10-19", "2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30"];
  const txs = mondays.map((d, i) => ({
    id: `t${i}`,
    type: "income" as const,
    amount: (i % 2 === 0 ? "2000.00" : "4000.00") as "2000.00",
    ownership: "mine" as const,
    inflow_category: "earned" as const,
    transaction_date: d,
  }));
  const debt = {
    id: "d1", user_id: "u1", person_id: "p1", direction: "you_owe" as const,
    total_amount_paise: 300000, remaining_amount_paise: 150000, reason: null,
    status: "partially_settled" as const, due_date: null,
    created_at: "2026-11-02T10:00:00Z", updated_at: "2026-12-05T10:00:00Z",
  };
  const settlement = {
    id: "s1", user_id: "u1", debt_id: "d1", direction: "repayment_out" as const,
    amount_paise: 150000, payment_mode: null, reference_id: null,
    settled_at: "2026-12-05T12:00:00Z", notes: null, created_at: "2026-12-05T12:00:00Z",
  };
  const res = executeFinancialTool("get_slow_week_status", {}, {
    snapshot: null,
    runwayInput: baseRunwayInput,
    todayISO: "2026-12-09",
    transactions: txs as never,
    wishGoals: [],
    peerDebts: [debt as never],
    debtSettlements: [settlement as never],
  });
  assert.ok(res.ok);
  const d = res.data as SlowWeekStatusToolData;
  assert.equal(d.status, "ready");
  assert.equal(d.normalWeekPaise, 300000); // median of 4×₹2,000 and 4×₹4,000 over all 8 weeks
  assert.equal(d.debtNetChangePaise, 150000);
  assert.match(formatSlowWeekAnswer(d, "en"), /gave back ₹1,500/);
  assert.doesNotMatch(formatSlowWeekAnswer(d, "en"), /Debt this month/);
  assert.match(formatSlowWeekAnswer(d, "hi"), /लौटाया/);
});
