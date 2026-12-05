import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  executeFinancialTool,
  FINANCIAL_TOOL_NAMES,
  planFinancialQuery,
  type MoneyAllocationToolData,
} from "../../ai/financialTools";
import {
  appendTurn,
  applyCancelTransition,
  applyConfirmTransition,
  createEmptySession,
  ensureFreshSession,
  resolveConversationalQuery,
  SESSION_IDLE_MS,
  stagePendingTransaction,
  type AssistantSessionState,
} from "../../ai/sessionContext";
import { composeFinancialIntelligence } from "../../app/financialIntelligence";
import type { RunwayInput } from "../../types/contracts";

const TODAY = "2026-12-01";

function makeRunwayInput(overrides: Partial<RunwayInput> = {}): RunwayInput {
  return {
    profile: {
      workProfile: "delivery",
      payoutPattern: "weekly",
      dailyLivingEstimate: 20000, // ₹200/day
      dailyWorkEstimate: 10000, // ₹100/day -> ₹300/day essential
      safeRunwayBuffer: 100000, // ₹1,000
      incomeVariability: "variable",
    },
    latestCheckin: {
      cash: 0,
      bank: 0,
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

function askTurn(
  session: AssistantSessionState,
  text: string,
  runwayInput: RunwayInput,
  snapshot: ReturnType<typeof composeFinancialIntelligence>
): { session: AssistantSessionState; result: ReturnType<typeof resolveConversationalQuery> } {
  const result = resolveConversationalQuery({
    text,
    turns: session.turns,
    userId: session.userId,
    snapshot,
    runwayInput,
    processedRunway: snapshot.runway,
  });
  assert.ok(result, `Expected query resolution for "${text}"`);
  let next = appendTurn(session, {
    role: "user",
    text,
    intent: "financial_query",
    queryType: result.queryType,
  });
  next = appendTurn(next, {
    role: "assistant",
    text: result.answer,
    intent: "financial_query",
    queryType: result.queryType,
  });
  return { session: next, result };
}

describe("Phase 9.3: Conversational Money Allocation Intelligence", () => {
  // A. Tool Integration
  it("A. get_money_allocation is allowlisted, read-only, and passes snapshot to allocateIncomingMoney", () => {
    assert.ok(FINANCIAL_TOOL_NAMES.includes("get_money_allocation"));

    const runwayInput = makeRunwayInput();
    const snapshot = composeFinancialIntelligence({
      runwayInput,
      historyTransactions: [],
      todayISO: TODAY,
    });

    const res = executeFinancialTool(
      "get_money_allocation",
      { amountPaise: 300000, moneySource: "hypothetical_incoming" },
      { userId: "u1", snapshot, runwayInput, todayISO: TODAY }
    );
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.readOnly, true);
      assert.equal(res.unit, "paise");
      assert.equal(res.status, "ready");
      const data = res.data as MoneyAllocationToolData;
      assert.equal(data.status, "allocated");
      assert.equal(data.allocatablePaise, 300000);
      assert.equal(data.buckets.essentials.amountPaise, 210000);
      assert.equal(data.buckets.upcoming_commitments.amountPaise, 50000);
      assert.equal(data.buckets.debt_repayment.amountPaise, 30000);
    }
  });

  // B. Intent Recognition & False-Positive Prevention
  it("B. recognizes allocation intents and avoids false positives on unrelated queries", () => {
    const alloc1 = planFinancialQuery({ text: "I received ₹2,000. How should I divide it?" });
    assert.equal(alloc1?.category, "money_allocation");
    assert.equal(alloc1?.amountPaise, 200000);

    const alloc2 = planFinancialQuery({ text: "How should I manage today's earnings?" });
    assert.equal(alloc2?.category, "money_allocation");
    assert.equal(alloc2?.allocationNeedsClarification, "amount");

    const alloc3 = planFinancialQuery({ text: "How much should I reserve for next week?" });
    assert.equal(alloc3?.category, "money_allocation");

    const alloc4 = planFinancialQuery({ text: "Can I allocate ₹500 for debt?" });
    assert.equal(alloc4?.category, "money_allocation");
    assert.equal(alloc4?.amountPaise, 50000);

    // False-positive checks
    assert.equal(planFinancialQuery({ text: "What's my Safe-to-Spend?" })?.category, "safe_to_spend");
    assert.equal(planFinancialQuery({ text: "How much do I owe?" })?.category, "debt_overview");
    assert.equal(planFinancialQuery({ text: "I spent ₹150 on food" }), null);
  });

  // C. Multi-turn Conversation Context
  it("C. maintains allocation context across follow-ups, overrides, extra expenses, corrections, expiry, and replacement", () => {
    const runwayInput = makeRunwayInput();
    const snapshot = composeFinancialIntelligence({
      runwayInput,
      historyTransactions: [],
      todayISO: TODAY,
    });

    let sess = createEmptySession("u1", "en");

    // 1. Initial allocation: ₹3,000
    const t1 = askTurn(sess, "I received ₹3,000. How should I divide it?", runwayInput, snapshot);
    sess = t1.session;
    assert.equal(t1.result?.status, "CONFIRMED");
    assert.ok(t1.result?.details.some((d) => d.includes("Essentials (living & work): ₹2,100")));
    assert.ok(t1.result?.details.some((d) => d.includes("Recommendation only")));

    // 2. Bucket explanation follow-up: "Why only ₹300 for debt?"
    const t2 = askTurn(sess, "Why only ₹300 for debt?", runwayInput, snapshot);
    sess = t2.session;
    assert.equal(t2.result?.queryType, "money_allocation_followup");
    assert.ok(t2.result?.answer.includes("₹300"));

    // 3. Override follow-up: "What if I save ₹500 instead?"
    const t3 = askTurn(sess, "What if I save ₹500 instead?", runwayInput, snapshot);
    sess = t3.session;
    assert.ok(t3.result?.details.some((d) => d.includes("Low-income safety reserve: ₹500 (your override)")));

    // 4. Unexpected expense follow-up: "I also have a sudden ₹1,000 school fee."
    const t4 = askTurn(sess, "I also have a sudden ₹1,000 school fee.", runwayInput, snapshot);
    sess = t4.session;
    assert.equal(t4.result?.status, "CONFIRMED");

    // 5. Remaining flexible money: "How much is left for me?"
    const t5 = askTurn(sess, "How much is left for me?", runwayInput, snapshot);
    sess = t5.session;
    assert.ok(t5.result?.answer.includes("Flexible money"));

    // 6. Correction of amount: "Actually I received ₹5,000"
    const t6 = askTurn(sess, "Actually I received ₹5,000", runwayInput, snapshot);
    sess = t6.session;
    assert.ok(t6.result?.answer.includes("₹5,000"));

    // 7. Unrelated question after allocation does NOT leak stale allocation context
    const unrelated = askTurn(sess, "What's my Safe-to-Spend?", runwayInput, snapshot);
    assert.equal(unrelated.result?.queryType, "safe_to_spend");

    // 8. New allocation replaces old context
    const replaced = askTurn(unrelated.session, "I received ₹2,000. How should I divide it?", runwayInput, snapshot);
    assert.ok(replaced.result?.answer.includes("₹2,000"));

    // 9. Session expiration clears allocation context
    const expired = ensureFreshSession(sess, "u1", "en", sess.lastActiveAt + SESSION_IDLE_MS + 1000);
    assert.equal(expired.turns.length, 0);
  });

  // D. Financial Safety
  it("D. enforces pending payout block, ambiguous source clarification, borrowed warning, insufficient data, and zero writes", () => {
    const runwayInput = makeRunwayInput({
      latestCheckin: { cash: 300000, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` },
    });
    const snapshot = composeFinancialIntelligence({
      runwayInput,
      historyTransactions: [],
      todayISO: TODAY,
    });

    // Pending payout blocked
    const pendingRes = resolveConversationalQuery({
      text: "How should I divide my ₹2,000 pending payout?",
      turns: [],
      userId: "u1",
      snapshot,
      runwayInput,
      processedRunway: snapshot.runway,
    });
    assert.equal(pendingRes?.status, "INSUFFICIENT_INFORMATION");
    assert.ok(pendingRes?.answer.includes("not confirmed cash yet"));

    // Ambiguous source clarified
    const ambigRes = resolveConversationalQuery({
      text: "Divide ₹2,000 for me",
      turns: [],
      userId: "u1",
      snapshot,
      runwayInput,
      processedRunway: snapshot.runway,
    });
    assert.equal(ambigRes?.status, "INSUFFICIENT_INFORMATION");
    assert.ok(ambigRes?.answer.includes("already included in your confirmed cash"));

    // Borrowed money warning preserved
    const borrowedRes = resolveConversationalQuery({
      text: "I borrowed ₹2,000. How should I divide it?",
      turns: [],
      userId: "u1",
      snapshot,
      runwayInput,
      processedRunway: snapshot.runway,
    });
    assert.ok(
      borrowedRes?.details.some((d) => d.includes("Borrowed money is a liability")) ||
        borrowedRes?.status === "INSUFFICIENT_INFORMATION"
    );

    // Insufficient snapshot data
    const missingInput = makeRunwayInput({ latestCheckin: null });
    const missingSnap = composeFinancialIntelligence({
      runwayInput: missingInput,
      historyTransactions: [],
      todayISO: TODAY,
    });
    const missingRes = resolveConversationalQuery({
      text: "I received ₹2,000. How should I divide it?",
      turns: [],
      userId: "u1",
      snapshot: missingSnap,
      runwayInput: missingInput,
      processedRunway: missingSnap.runway,
    });
    assert.equal(missingRes?.status, "INSUFFICIENT_INFORMATION");

    // Invalid amount rejected
    const badTool = executeFinancialTool(
      "get_money_allocation",
      { amountPaise: -500, moneySource: "hypothetical_incoming" },
      { userId: "u1", snapshot, runwayInput, todayISO: TODAY }
    );
    assert.equal(badTool.ok, false);
  });

  // E. Regression: Transaction Confirmation & Cancellation
  it("E. preserves existing transaction staging, explicit confirmation, and cancellation", async () => {
    let state = createEmptySession("u1", "en");
    state = stagePendingTransaction(state, "cand-93", {
      type: "expense",
      amount: "250",
      category: "fuel",
      expenseType: "work",
      ownership: "mine",
      date: TODAY,
      note: "",
    });
    assert.equal(state.confirmation_status, "awaiting_confirmation");

    let persisted = 0;
    const ambig = await applyConfirmTransition(state, "maybe", async () => {
      persisted++;
    });
    assert.equal(ambig.status, "rejected_ambiguous");
    assert.equal(persisted, 0);

    const ok = await applyConfirmTransition(state, "Yes, save it", async () => {
      persisted++;
    });
    assert.equal(ok.status, "confirmed");
    assert.equal(persisted, 1);

    const cancel = applyCancelTransition(state, "Cancel");
    assert.equal(cancel.cancelled, true);
  });

  // F. Phase 9.5.1 Hardening Regressions
  it("F. handles relative overrides, standalone unexpected fees, future incoming money, and borrowed money", () => {
    const runwayInput = makeRunwayInput();
    const snapshot = composeFinancialIntelligence({
      runwayInput,
      historyTransactions: [],
      todayISO: TODAY,
    });

    // 1. Relative override: essentials ₹2,100 -> "Can I keep ₹200 more for essentials?" -> ₹2,300
    let sess = createEmptySession("u1", "en");
    const t1 = askTurn(sess, "I received ₹3,000. How should I divide it?", runwayInput, snapshot);
    sess = t1.session;
    assert.equal(t1.result?.allocationResult?.buckets.essentials.amountPaise, 210000);

    const tRel = askTurn(sess, "Can I keep ₹200 more for essentials?", runwayInput, snapshot);
    assert.equal(tRel.result?.allocationResult?.status, "allocated");
    assert.equal(tRel.result?.allocationResult?.buckets.essentials.amountPaise, 230000);
    assert.equal(tRel.result?.allocationResult?.buckets.essentials.isOverridden, true);

    // 2. Standalone unexpected school fee
    const unexpectedRes = resolveConversationalQuery({
      text: "I have an unexpected school fee of ₹500.",
      turns: [],
      userId: "u1",
      snapshot,
      runwayInput,
      processedRunway: snapshot.runway,
    });
    assert.ok(unexpectedRes);
    assert.equal(unexpectedRes.queryType, "money_allocation");
    assert.equal(unexpectedRes.status, "INSUFFICIENT_INFORMATION");

    // 3. Future incoming money ("I will receive ₹3,000 tomorrow. Divide it for me.")
    const futureRes = resolveConversationalQuery({
      text: "I will receive ₹3,000 tomorrow. Divide it for me.",
      turns: [],
      userId: "u1",
      snapshot,
      runwayInput,
      processedRunway: snapshot.runway,
    });
    assert.ok(futureRes?.allocationResult);
    assert.equal(futureRes.allocationResult.status, "allocated");
    assert.equal(futureRes.allocationResult.moneySource, "hypothetical_incoming");
    assert.equal(futureRes.allocationResult.isProjection, true);

    // 4. Borrowed money ("I borrowed ₹5,000. How should I allocate it?")
    const borrowedRes = resolveConversationalQuery({
      text: "I borrowed ₹5,000. How should I allocate it?",
      turns: [],
      userId: "u1",
      snapshot,
      runwayInput,
      processedRunway: snapshot.runway,
    });
    assert.ok(borrowedRes?.allocationResult);
    assert.equal(borrowedRes.allocationResult.status, "allocated");
    assert.ok(borrowedRes.details.some((d) => d.includes("Borrowed money is a liability")));
  });
});
