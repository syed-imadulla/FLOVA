import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  appendTurn,
  createEmptySession,
  resolveConversationalQuery,
} from "../../ai/sessionContext";
import { composeFinancialIntelligence } from "../../app/financialIntelligence";
import { buildHomeDashboardModel } from "../../app/homeDashboardModel";
import type { RunwayInput } from "../../types/contracts";

const TODAY = "2026-12-01";

function makeRunwayInput(overrides: Partial<RunwayInput> = {}): RunwayInput {
  return {
    profile: {
      workProfile: "delivery",
      payoutPattern: "weekly",
      dailyLivingEstimate: 20000,
      dailyWorkEstimate: 10000,
      safeRunwayBuffer: 100000,
      incomeVariability: "variable",
    },
    latestCheckin: {
      cash: 380000, // ₹3,800
      bank: 0,
      notMine: 0,
      checkedAt: `${TODAY}T08:00:00Z`,
    },
    transactionsSinceCheckin: [],
    payouts: [],
    commitments: [],
    peerDebts: [],
    debtSettlements: [],
    groupSplits: [],
    ...overrides,
  };
}

describe("Phase 10.3: Upcoming Expense Experience & Conversational Integration", () => {
  it("1-5. HomeDashboardModel exposes overdue, today, upcoming, empty, and insufficient-data states", () => {
    // Populated with overdue, today, upcoming
    const populatedSnap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        commitments: [
          { id: "c-over", title: "Old fee", amount: 50000, dueDate: "2026-11-28", kind: "bill" },
          { id: "c-today", title: "Electricity", amount: 100000, dueDate: TODAY, kind: "bill" },
          { id: "c-3d", title: "Rent", amount: 300000, dueDate: "2026-12-04", kind: "bill" },
        ],
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });
    const m1 = buildHomeDashboardModel(populatedSnap);
    assert.ok(m1.upcomingExpenses);
    assert.equal(m1.upcomingExpenses.windows.overdue.length, 1);
    assert.equal(m1.upcomingExpenses.windows.due_today.length, 1);
    assert.equal(m1.upcomingExpenses.windows.due_within_3_days.length, 1);

    // Empty obligations
    const emptySnap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({ commitments: [] }),
      historyTransactions: [],
      todayISO: TODAY,
    });
    const m2 = buildHomeDashboardModel(emptySnap);
    assert.equal(m2.upcomingExpenses?.items.length, 0);

    // Insufficient data (missing check-in)
    const missingSnap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        latestCheckin: null,
        commitments: [{ id: "c1", title: "Rent", amount: 200000, dueDate: "2026-12-04", kind: "bill" }],
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });
    const m3 = buildHomeDashboardModel(missingSnap);
    assert.equal(m3.upcomingExpenses?.coverage.within7Days.status, "insufficient_data");
    assert.ok((m3.upcomingExpenses?.missingInputs.length ?? 0) > 0);
  });

  it("6-10. Coverage states, horizons, conflicts, unknown dates, and paid commitments behave accurately", () => {
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        latestCheckin: { cash: 380000, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` },
        commitments: [
          { id: "c1", title: "Rent", amount: 300000, dueDate: "2026-12-04", kind: "bill" },
          { id: "c2", title: "Gas", amount: 150000, dueDate: "2026-12-04", kind: "bill" }, // total 4,500 > 3,800
        ],
        peerDebts: [
          {
            id: "d-unknown",
            personId: "p1",
            personName: "Ravi",
            direction: "you_owe",
            totalAmountPaise: 50000,
            remainingAmountPaise: 50000,
            status: "active",
            dueDate: null,
            createdAt: "2026-11-20T10:00:00Z",
          },
          {
            id: "d-settled",
            personId: "p2",
            direction: "you_owe",
            totalAmountPaise: 90000,
            remainingAmountPaise: 0,
            status: "settled",
            dueDate: "2026-11-25",
            createdAt: "2026-11-10T10:00:00Z",
          },
        ],
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });

    const ue = snap.upcomingExpenses;
    assert.equal(ue.coverage.within7Days.status, "partially_covered");
    assert.equal(ue.coverage.within7Days.requiredPaise, 450000);
    assert.equal(ue.coverage.within7Days.shortfallPaise, 70000);
    assert.equal(ue.windows.overdue.length, 0); // unknown date is NOT overdue
    assert.equal(ue.windows.unknown_date.length, 1);
    assert.ok(!ue.items.some((i) => i.id === "d-settled"));
    assert.ok(ue.conflicts.some((c) => c.kind === "same_day_cluster"));
  });

  it("11-16. Voice timeline, coverage, overdue, conflict, and follow-up queries resolve and preserve context", () => {
    const runwayInput = makeRunwayInput({
      latestCheckin: { cash: 380000, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` },
      commitments: [
        { id: "c-over", title: "Old fine", amount: 50000, dueDate: "2026-11-28", kind: "bill" },
        { id: "c-today", title: "Phone", amount: 50000, dueDate: TODAY, kind: "bill" },
        { id: "c-rent", title: "Rent", amount: 350000, dueDate: "2026-12-04", kind: "bill" },
      ],
    });
    const snap = composeFinancialIntelligence({
      runwayInput,
      historyTransactions: [],
      todayISO: TODAY,
    });

    // Timeline: week
    const weekRes = resolveConversationalQuery({
      text: "What payments do I have this week?",
      turns: [],
      userId: "u1",
      snapshot: snap,
      runwayInput,
      processedRunway: snap.runway,
    });
    assert.equal(weekRes?.queryType, "upcoming_expenses");
    assert.ok(weekRes?.answer.includes("₹4,500"));
    assert.ok(weekRes?.answer.includes("₹700"));

    // Overdue
    const lateRes = resolveConversationalQuery({
      text: "What am I late on?",
      turns: [],
      userId: "u1",
      snapshot: snap,
      runwayInput,
      processedRunway: snap.runway,
    });
    assert.ok(lateRes?.answer.includes("₹500"));

    // Due today
    const todayRes = resolveConversationalQuery({
      text: "What is due today?",
      turns: [],
      userId: "u1",
      snapshot: snap,
      runwayInput,
      processedRunway: snap.runway,
    });
    assert.ok(todayRes?.answer.includes("₹500"));

    // Coverage
    const covRes = resolveConversationalQuery({
      text: "Can my current money cover my upcoming bills?",
      turns: [],
      userId: "u1",
      snapshot: snap,
      runwayInput,
      processedRunway: snap.runway,
    });
    assert.ok(covRes?.answer.includes("₹700"));

    // Follow-up: "Which payment is the biggest?"
    let sess = createEmptySession("u1", "en");
    sess = appendTurn(sess, { role: "user", text: "What payments do I have this week?", queryType: "upcoming_expenses" });
    sess = appendTurn(sess, { role: "assistant", text: weekRes!.answer, queryType: "upcoming_expenses" });

    const biggestRes = resolveConversationalQuery({
      text: "Which payment is the biggest?",
      turns: sess.turns,
      userId: "u1",
      snapshot: snap,
      runwayInput,
      processedRunway: snap.runway,
    });
    assert.equal(biggestRes?.queryType, "upcoming_expenses");
    assert.ok(biggestRes?.answer.includes("Rent"));
    assert.ok(biggestRes?.answer.includes("₹3,500"));

    // Unrelated query does not leak upcoming_expenses
    const stsRes = resolveConversationalQuery({
      text: "What's my Safe-to-Spend?",
      turns: sess.turns,
      userId: "u1",
      snapshot: snap,
      runwayInput,
      processedRunway: snap.runway,
    });
    assert.equal(stsRes?.queryType, "safe_to_spend");
  });

  it("17 & 18. Pending payouts and hypothetical income never inflate confirmed coverage", () => {
    const runwayInput = makeRunwayInput({
      latestCheckin: { cash: 100000, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` }, // ₹1,000
      payouts: [
        {
          id: "p1",
          kind: "platform_payout",
          expected: 500000,
          received: 0,
          expectedDate: "2026-12-03",
          status: "scheduled",
        },
      ],
      commitments: [{ id: "c1", title: "Rent", amount: 250000, dueDate: "2026-12-04", kind: "bill" }],
    });
    const snap = composeFinancialIntelligence({
      runwayInput,
      historyTransactions: [],
      todayISO: TODAY,
    });

    const hypRes = resolveConversationalQuery({
      text: "What if I receive ₹3,000 tomorrow?",
      turns: [],
      userId: "u1",
      snapshot: snap,
      runwayInput,
      processedRunway: snap.runway,
    });
    assert.equal(hypRes?.queryType, "upcoming_expenses");
    assert.ok(hypRes?.answer.includes("short by ₹1,500"));
    assert.ok(hypRes?.details.some((d) => d.includes("not guaranteed")));
    // Confirmed cash remains ₹1,000
    assert.equal(snap.confirmedCashPaise, 100000);
  });

  it("19 & 20. UpcomingExpensesCard and HomeScreen use snapshot directly without duplicate fetches", () => {
    const cardSrc = fs.readFileSync(path.resolve("src/components/UpcomingExpensesCard.tsx"), "utf8");
    const allocCardSrc = fs.readFileSync(path.resolve("src/components/MoneyAllocationCard.tsx"), "utf8");
    const homeSrc = fs.readFileSync(path.resolve("src/screens/HomeScreen.tsx"), "utf8");

    assert.doesNotMatch(cardSrc, /supabase/);
    assert.match(cardSrc, /min-h-\[44px\]/);
    assert.match(allocCardSrc, /min-h-\[44px\]/);
    // Phase 22: Home shows the next bill as a tile, read straight from the shared snapshot.
    assert.match(homeSrc, /model\.upcomingExpenses/);
  });

  it("21. Phase 10.4 QA regressions: month need, bill coverage, standalone biggest, and attention follow-up", () => {
    const runwayInput = makeRunwayInput({
      latestCheckin: { cash: 380000, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` },
      commitments: [
        { id: "c-over", title: "Old fine", amount: 50000, dueDate: "2026-11-28", kind: "bill" },
        { id: "c-rent", title: "Rent", amount: 350000, dueDate: "2026-12-04", kind: "bill" },
      ],
    });
    const snap = composeFinancialIntelligence({
      runwayInput,
      historyTransactions: [],
      todayISO: TODAY,
    });

    const monthNeed = resolveConversationalQuery({
      text: "How much do I need this month?",
      turns: [],
      userId: "u1",
      snapshot: snap,
      runwayInput,
      processedRunway: snap.runway,
    });
    assert.equal(monthNeed?.queryType, "upcoming_expenses");
    assert.ok(monthNeed?.answer.includes("30-day"));

    const coverBills = resolveConversationalQuery({
      text: "Can my current money cover my bills?",
      turns: [],
      userId: "u1",
      snapshot: snap,
      runwayInput,
      processedRunway: snap.runway,
    });
    assert.equal(coverBills?.queryType, "upcoming_expenses");
    assert.ok(coverBills?.answer.includes("short by ₹200"));

    const standaloneBiggest = resolveConversationalQuery({
      text: "Which payment is the biggest?",
      turns: [],
      userId: "u1",
      snapshot: snap,
      runwayInput,
      processedRunway: snap.runway,
    });
    assert.equal(standaloneBiggest?.queryType, "upcoming_expenses");
    assert.ok(standaloneBiggest?.answer.includes("Rent"));

    const attentionFollow = resolveConversationalQuery({
      text: "Which one should I pay attention to?",
      turns: [
        { role: "user", text: "What payments do I have this week?", queryType: "upcoming_expenses", ts: 1 },
        { role: "assistant", text: "You have 2 recorded payments...", queryType: "upcoming_expenses", ts: 2 },
      ],
      userId: "u1",
      snapshot: snap,
      runwayInput,
      processedRunway: snap.runway,
    });
    assert.equal(attentionFollow?.queryType, "upcoming_expenses");
  });
});
