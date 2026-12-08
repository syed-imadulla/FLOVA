import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { resolveConversationalQuery } from "../../ai/sessionContext";
import { composeFinancialIntelligence } from "../../app/financialIntelligence";
import { buildHomeDashboardModel } from "../../app/homeDashboardModel";
import { allocateIncomingMoney } from "../../app/moneyAllocation";
import type { RunwayInput } from "../../types/contracts";

const TODAY = "2026-12-01";

function makeRunwayInput(overrides: Partial<RunwayInput> = {}): RunwayInput {
  return {
    profile: {
      workProfile: "delivery",
      payoutPattern: "weekly",
      dailyLivingEstimate: 20000, // ₹200/day
      dailyWorkEstimate: 10000, // ₹100/day
      safeRunwayBuffer: 100000, // ₹1,000
      incomeVariability: "variable",
    },
    latestCheckin: {
      cash: 250000, // ₹2,500
      bank: 150000, // ₹1,500 -> ₹4,000 confirmed
      notMine: 0,
      checkedAt: `${TODAY}T08:00:00Z`,
    },
    transactionsSinceCheckin: [],
    payouts: [],
    commitments: [
      { id: "c1", title: "Electricity", amount: 50000, dueDate: "2026-12-04", kind: "bill" },
    ],
    peerDebts: [
      {
        id: "d1",
        personId: "p1",
        personName: "Ravi",
        direction: "you_owe",
        totalAmountPaise: 30000,
        remainingAmountPaise: 30000,
        status: "active",
        dueDate: "2026-12-05",
        createdAt: "2026-11-20T10:00:00Z",
      },
    ],
    debtSettlements: [],
    groupSplits: [],
    ...overrides,
  };
}

describe("Phase 9.4: Money Allocation UI Integration", () => {
  it("1. HomeDashboardModel exposes defaultAllocation with all 5 buckets for confirmed cash", () => {
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput(),
      historyTransactions: [],
      todayISO: TODAY,
    });
    const model = buildHomeDashboardModel(snap);

    assert.ok(model.defaultAllocation);
    assert.equal(model.defaultAllocation.status, "allocated");
    assert.equal(model.defaultAllocation.isProjection, false);
    assert.equal(model.defaultAllocation.orderedBuckets.length, 5);
    assert.equal(model.defaultAllocation.allocatablePaise, 400000);

    const sum = model.defaultAllocation.orderedBuckets.reduce((s, b) => s + b.amountPaise, 0);
    assert.equal(sum, 400000);
  });

  it("2. handles zero confirmed cash and zero-value buckets cleanly", () => {
    const zeroSnap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        latestCheckin: { cash: 0, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` },
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });
    const model = buildHomeDashboardModel(zeroSnap);
    assert.equal(model.defaultAllocation?.status, "allocated");
    assert.equal(model.defaultAllocation?.allocatablePaise, 0);
    assert.equal(model.defaultAllocation?.orderedBuckets.length, 5);
    assert.ok(model.defaultAllocation?.orderedBuckets.every((b) => b.amountPaise === 0));
  });

  it("3. handles insufficient data honestly without fabricating buckets", () => {
    const missingSnap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({ latestCheckin: null }),
      historyTransactions: [],
      todayISO: TODAY,
    });
    const model = buildHomeDashboardModel(missingSnap);
    assert.equal(model.defaultAllocation?.status, "insufficient_data");
    assert.ok((model.defaultAllocation?.missingInputs.length ?? 0) > 0);
  });

  it("4. distinguishes confirmed vs hypothetical incoming money and surfaces override warnings", () => {
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        latestCheckin: { cash: 0, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` },
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });

    const hypothetical = allocateIncomingMoney(200000, snap, {
      moneySource: "hypothetical_incoming",
    });
    assert.equal(hypothetical.status, "allocated");
    assert.equal(hypothetical.isProjection, true);
    // Original snapshot confirmed cash remains ₹0 (never mutated)
    assert.equal(snap.confirmedCashPaise, 0);

    // Override warning when reserving ₹1,500 out of ₹2,000 compromises essentials
    const overridden = allocateIncomingMoney(200000, snap, {
      moneySource: "hypothetical_incoming",
      customOverridesPaise: { low_income_reserve: 150000 },
    });
    assert.equal(overridden.buckets.low_income_reserve.isOverridden, true);
    assert.ok(overridden.warnings.some((w) => w.startsWith("Warning:")));
  });

  it("5. blocks pending payouts with clear warning", () => {
    const snap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput(),
      historyTransactions: [],
      todayISO: TODAY,
    });
    const pending = allocateIncomingMoney(200000, snap, {
      moneySource: "hypothetical_incoming",
      isPendingPayout: true,
    });
    assert.equal(pending.status, "pending_payout_blocked");
    assert.equal(pending.allocatablePaise, 0);
  });

  it("6. VoiceScreen receives structured allocationResult from resolveConversationalQuery", () => {
    const runwayInput = makeRunwayInput({
      latestCheckin: { cash: 0, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` },
    });
    const snap = composeFinancialIntelligence({
      runwayInput,
      historyTransactions: [],
      todayISO: TODAY,
    });

    const res = resolveConversationalQuery({
      text: "I received ₹2,000. How should I divide it?",
      turns: [],
      userId: "u1",
      snapshot: snap,
      runwayInput,
      processedRunway: snap.runway,
    });

    assert.ok(res?.allocationResult);
    assert.equal(res.allocationResult.status, "allocated");
    assert.equal(res.allocationResult.orderedBuckets.length, 5);
    assert.equal(res.allocationResult.isProjection, true);
  });

  it("7. MoneyAllocationCard, HomeScreen, and VoiceScreen wiring preserves safety and no-write guarantees", () => {
    const cardSrc = fs.readFileSync(path.resolve("src/components/MoneyAllocationCard.tsx"), "utf8");
    const homeSrc = fs.readFileSync(path.resolve("src/screens/HomeScreen.tsx"), "utf8");
    const voiceSrc = fs.readFileSync(path.resolve("src/screens/VoiceScreen.tsx"), "utf8");

    assert.match(cardSrc, /Suggestion only — no money is moved automatically/);
    assert.doesNotMatch(cardSrc, /supabase/);
    // Phase 22: the allocation card left Home (redesign); it stays in voice answers.
    assert.doesNotMatch(homeSrc, /supabase/);
    assert.match(voiceSrc, /answer\?\.r\.allocationResult/);
    assert.match(voiceSrc, /MoneyAllocationCard/);
  });
});
