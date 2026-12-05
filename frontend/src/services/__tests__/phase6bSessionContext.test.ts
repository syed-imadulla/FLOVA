import test from "node:test";
import assert from "node:assert/strict";
import {
  appendTurn,
  clearAssistantSession,
  createEmptySession,
  ensureFreshSession,
  getAssistantSession,
  MAX_SESSION_TURNS,
  resolveClarificationReply,
  resolveConversationalQuery,
  resolveSpeechLocale,
  SESSION_IDLE_MS,
  setAssistantSession,
  type PendingClarification,
} from "../../ai/sessionContext";
import { composeFinancialIntelligence } from "../../app/financialIntelligence";
import type { RunwayInput } from "../../types/contracts";

const TODAY = "2026-11-28";

function makeSnapshot() {
  const runwayInput: RunwayInput = {
    profile: {
      workProfile: "delivery",
      dailyLivingEstimate: 30000,
      dailyWorkEstimate: 15000,
      safeRunwayBuffer: 100000,
      payoutPattern: "weekly",
      handlesCod: true,
    },
    latestCheckin: {
      cash: 200000,
      bank: 500000,
      notMine: 0,
      checkedAt: "2026-11-28T08:00:00Z",
    },
    transactionsSinceCheckin: [],
    payouts: [],
    commitments: [
      { id: "c-1", title: "Room Rent", amount: 200000, dueDate: "2026-11-29", kind: "bill" },
    ],
    peerDebts: [],
    groupSplits: [],
    groupSettlements: [],
  };
  const snapshot = composeFinancialIntelligence({ runwayInput, todayISO: TODAY });
  return { runwayInput, snapshot };
}

test("Enforces 6-turn limit, 15-minute expiry, sign-out cleanup, and user isolation", () => {
  const t0 = 1_700_000_000_000;
  let s = createEmptySession("user-1", "hi", t0);

  // 8 turns appended -> capped at MAX_SESSION_TURNS (6)
  for (let i = 1; i <= 8; i++) {
    s = appendTurn(s, { role: i % 2 === 1 ? "user" : "assistant", text: `turn-${i}` }, t0 + i * 1000);
  }
  assert.equal(s.turns.length, MAX_SESSION_TURNS);
  assert.equal(s.turns[0].text, "turn-3");
  assert.equal(s.turns[5].text, "turn-8");

  // User isolation: switching to user-2 clears turns & pending clarification
  const switched = ensureFreshSession(s, "user-2", "en", t0 + 10_000);
  assert.equal(switched.userId, "user-2");
  assert.equal(switched.turns.length, 0);
  assert.equal(switched.pendingClarification, null);

  // 15-minute inactivity expiry clears stale state
  const expired = ensureFreshSession(s, "user-1", "hi", t0 + 8000 + SESSION_IDLE_MS + 1);
  assert.equal(expired.turns.length, 0);

  // Sign-out cleanup clears in-memory session
  setAssistantSession(s);
  assert.equal(getAssistantSession("user-1", "hi", t0 + 9000).turns.length, 6);
  clearAssistantSession();
  assert.equal(getAssistantSession("user-1", "hi", t0 + 9000).turns.length, 0);
});

test("Clarification loop resolves missing amount and living/work without guessing, and yields to fresh intent", () => {
  const basePending: PendingClarification = {
    intent: "transaction",
    candidateId: "cand-1",
    draft: {
      type: "expense",
      amount: "",
      category: "food",
      expenseType: "",
      ownership: "mine",
      date: TODAY,
      note: "Lunch",
    },
    missingFields: ["amount", "expenseType"],
    prompt: "How much and was it living or work?",
    createdAt: Date.now(),
  };

  // Ambiguous reply does not guess
  const unclear = resolveClarificationReply(basePending, "okay");
  assert.equal(unclear.status, "still_missing");

  // Step 1: supply amount (with Devanagari digits)
  const amountOnly: PendingClarification = { ...basePending, missingFields: ["amount"] };
  const gotAmt = resolveClarificationReply(amountOnly, "१५०");
  assert.equal(gotAmt.status, "resolved");
  if (gotAmt.status === "resolved") assert.equal(gotAmt.draft.amount, "150");

  // Step 2: supply living/work classification
  const typeOnly: PendingClarification = {
    ...basePending,
    draft: { ...basePending.draft, amount: "150" },
    missingFields: ["expenseType"],
  };
  const gotType = resolveClarificationReply(typeOnly, "living");
  assert.equal(gotType.status, "resolved");
  if (gotType.status === "resolved") assert.equal(gotType.draft.expenseType, "living");

  // Fresh financial question replaces stale clarification
  const fresh = resolveClarificationReply(typeOnly, "What is my safe to spend?");
  assert.equal(fresh.status, "new_intent");
});

test("Multi-turn follow-up queries use Phase 6A deterministic tools and locale-bound TTS", () => {
  const { runwayInput, snapshot } = makeSnapshot();
  const q1 = resolveConversationalQuery({
    text: "What's my Safe-to-Spend?",
    turns: [],
    userId: "user-1",
    snapshot,
    runwayInput,
    processedRunway: snapshot.runway,
  });
  assert(q1 && q1.queryType === "safe_to_spend" && q1.status === "CONFIRMED");

  // Follow-up "why?" uses previous assistant turn context
  const followUp = resolveConversationalQuery({
    text: "why?",
    turns: [{ role: "assistant", text: q1.answer, intent: "financial_query", queryType: "safe_to_spend", ts: Date.now() }],
    userId: "user-1",
    snapshot,
    runwayInput,
    processedRunway: snapshot.runway,
  });
  assert(followUp && followUp.queryType === "safe_to_spend" && followUp.details.length > 0);

  // Bills query
  const bills = resolveConversationalQuery({
    text: "Any bills due soon?",
    turns: [],
    userId: "user-1",
    snapshot,
    runwayInput,
    processedRunway: snapshot.runway,
  });
  assert(bills && bills.queryType === "commitment_check" && bills.answer.includes("1 upcoming bill"));

  // TTS locale binding across Indian locales + auto
  assert.equal(resolveSpeechLocale("hi"), "hi-IN");
  assert.equal(resolveSpeechLocale("kn"), "kn-IN");
  assert.equal(resolveSpeechLocale("ta"), "ta-IN");
  assert.equal(resolveSpeechLocale("auto", "te-IN"), "te-IN");
  assert.equal(resolveSpeechLocale("auto", "en-US"), "en-IN");
});
