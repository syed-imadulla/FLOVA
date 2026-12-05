import test from "node:test";
import assert from "node:assert/strict";
import {
  appendTurn,
  applyCancelTransition,
  applyClarifyTransition,
  applyConfirmTransition,
  applyCorrectionTransition,
  applyLanguageContinuity,
  clearAssistantSession,
  createEmptySession,
  ensureFreshSession,
  getAssistantSession,
  MAX_SESSION_TURNS,
  SESSION_IDLE_MS,
  setAssistantSession,
  stagePendingTransaction,
} from "../../ai/sessionContext";
import type { TxDraft } from "../../app/TransactionForm";
import type { VoiceTransactionCandidate } from "../../types/contracts";

const TODAY = "2026-11-28";

function makeDraft(overrides: Partial<TxDraft> = {}): TxDraft {
  return {
    type: "expense",
    amount: "300",
    category: "fuel",
    expenseType: "work",
    ownership: "mine",
    date: TODAY,
    note: "Petrol",
    ...overrides,
  };
}

test("1 & 2. Clarifies missing amount and missing expense type without guessing", () => {
  const t0 = 1_700_000_000_000;
  let s = createEmptySession("user-a", "en", t0);
  s = stagePendingTransaction(s, "cand-1", makeDraft({ amount: "", expenseType: "" }), t0);

  assert.equal(s.confirmation_status, "clarifying");
  assert.deepEqual(s.missing_fields, ["amount", "expenseType"]);

  // Clarify amount only -> still missing expenseType
  const step1 = applyClarifyTransition(s, "350", t0 + 1000);
  assert.equal(step1.status, "still_missing");
  assert.equal(step1.state.pending_action?.draft.amount, "350");
  assert.deepEqual(step1.state.missing_fields, ["expenseType"]);

  // Clarify expenseType -> ready for confirmation
  const step2 = applyClarifyTransition(step1.state, "petrol work", t0 + 2000);
  assert.equal(step2.status, "resolved");
  assert.equal(step2.state.pending_action?.draft.expenseType, "work");
  assert.equal(step2.state.confirmation_status, "awaiting_confirmation");
});

test("3 & 4. Corrects amount or expenseType while preserving all other fields and making zero DB writes", () => {
  const t0 = 1_700_000_000_000;
  let s = createEmptySession("user-a", "en", t0);
  s = stagePendingTransaction(s, "cand-2", makeDraft({ amount: "300", expenseType: "work" }), t0);

  // Correct amount ("Actually, it was ₹400.")
  const corrAmt = applyCorrectionTransition(s, "Actually, it was ₹400.", t0 + 1000);
  assert.deepEqual(corrAmt.updatedFields, ["amount"]);
  assert.equal(corrAmt.state.pending_action?.draft.amount, "400");
  assert.equal(corrAmt.state.pending_action?.draft.category, "fuel");
  assert.equal(corrAmt.state.pending_action?.draft.expenseType, "work");
  assert.equal(corrAmt.state.confirmation_status, "awaiting_confirmation");

  // Correct expenseType ("Actually it was home food")
  const corrType = applyCorrectionTransition(corrAmt.state, "make it living food", t0 + 2000);
  assert.deepEqual(corrType.updatedFields, ["expenseType"]);
  assert.equal(corrType.state.pending_action?.draft.amount, "400");
  assert.equal(corrType.state.pending_action?.draft.expenseType, "living");
  assert.equal(corrType.state.committedCandidateIds.length, 0);
});

test("5. Cancels pending action with zero DB writes", () => {
  const t0 = 1_700_000_000_000;
  let s = createEmptySession("user-a", "en", t0);
  s = stagePendingTransaction(s, "cand-3", makeDraft(), t0);

  const res = applyCancelTransition(s, "Cancel that.", t0 + 1000);
  assert.equal(res.cancelled, true);
  assert.equal(res.state.pending_action, null);
  assert.equal(res.state.pendingClarification, null);
  assert.deepEqual(res.state.missing_fields, []);
  assert.equal(res.state.confirmation_status, "cancelled");
  assert.equal(res.state.committedCandidateIds.length, 0);
});

test("6, 7 & 8. Requires explicit approval, rejects ambiguous confirmation, and prevents duplicate writes", async () => {
  const t0 = 1_700_000_000_000;
  let s = createEmptySession("user-a", "en", t0);
  s = stagePendingTransaction(s, "cand-4", makeDraft(), t0);

  let dbWrites = 0;
  const mockConfirm = async (c: VoiceTransactionCandidate) => {
    dbWrites += 1;
    return { id: `tx-${dbWrites}`, candidateId: c.candidate_id };
  };

  // Ambiguous replies must be rejected
  for (const phrase of ["maybe", "okay", "hmm", "let me check"]) {
    const rej = await applyConfirmTransition(s, phrase, mockConfirm, t0 + 1000);
    assert.equal(rej.status, "rejected_ambiguous");
    assert.equal(dbWrites, 0);
  }

  // Explicit approval succeeds once
  const ok = await applyConfirmTransition(s, "Yes, save it.", mockConfirm, t0 + 2000);
  assert.equal(ok.status, "confirmed");
  assert.equal(ok.state.confirmation_status, "confirmed");
  assert.equal(ok.state.pending_action, null);
  assert.equal(dbWrites, 1);

  // Re-staging same candidateId cannot duplicate write
  const restaged = stagePendingTransaction(ok.state, "cand-4", makeDraft(), t0 + 3000);
  const dup = await applyConfirmTransition(restaged, "Yes, save it.", mockConfirm, t0 + 4000);
  assert.equal(dup.status, "rejected_duplicate");
  assert.equal(dbWrites, 1);
});

test("9, 10, 11 & 12. Enforces user isolation, 6-turn limit, 15-min idle expiry, and sign-out cleanup", () => {
  const t0 = 1_700_000_000_000;
  let s = createEmptySession("user-1", "kn", t0);
  const convId = s.conversation_id;
  assert.ok(convId.length > 0);

  for (let i = 1; i <= 8; i++) {
    s = appendTurn(s, { role: i % 2 === 1 ? "user" : "assistant", text: `m-${i}` }, t0 + i * 1000);
  }
  assert.equal(s.turns.length, MAX_SESSION_TURNS);
  assert.equal(s.turns[0].text, "m-3");

  // Switching users resets conversation_id and state
  const other = ensureFreshSession(s, "user-2", "en", t0 + 9000);
  assert.notEqual(other.conversation_id, convId);
  assert.equal(other.turns.length, 0);

  // 15-min idle expiry clears state
  const expired = ensureFreshSession(s, "user-1", "kn", t0 + 8000 + SESSION_IDLE_MS + 1);
  assert.equal(expired.turns.length, 0);

  // Sign-out cleanup
  setAssistantSession(s);
  assert.equal(getAssistantSession("user-1", "kn", t0 + 9000).turns.length, 6);
  clearAssistantSession();
  assert.equal(getAssistantSession("user-1", "kn", t0 + 9000).turns.length, 0);
});

test("13. Preserves conversation context and pending action on language switch", () => {
  const t0 = 1_700_000_000_000;
  let s = createEmptySession("user-a", "en", t0);
  s = appendTurn(s, { role: "user", text: "What is my safe to spend?" }, t0 + 1000);
  s = stagePendingTransaction(s, "cand-5", makeDraft(), t0 + 2000);

  const switched = applyLanguageContinuity(s, "Tell me in Kannada.", t0 + 3000);
  assert.equal(switched.switchedTo, "kn");
  assert.equal(switched.state.preferred_language, "kn");
  assert.equal(switched.state.language, "kn");
  assert.equal(switched.state.turns.length, 1);
  assert.equal(switched.state.pending_action?.candidateId, "cand-5");
});

test("14. Rejects invalid, incomplete, or expired pending actions", async () => {
  const t0 = 1_700_000_000_000;
  const mockConfirm = async (_c: VoiceTransactionCandidate) => ({ ok: true });

  // No pending action
  const empty = createEmptySession("user-a", "en", t0);
  const noPending = await applyConfirmTransition(empty, "Yes, save it.", mockConfirm, t0 + 1000);
  assert.equal(noPending.status, "rejected_no_pending");

  // Incomplete draft
  const incomplete = stagePendingTransaction(empty, "cand-6", makeDraft({ amount: "" }), t0);
  const incRes = await applyConfirmTransition(incomplete, "Yes, save it.", mockConfirm, t0 + 1000);
  assert.equal(incRes.status, "rejected_incomplete");

  // Expired session
  const valid = stagePendingTransaction(empty, "cand-7", makeDraft(), t0);
  const expRes = await applyConfirmTransition(
    valid,
    "Yes, save it.",
    mockConfirm,
    t0 + SESSION_IDLE_MS + 5
  );
  assert.equal(expRes.status, "rejected_expired");
  assert.equal(expRes.state.pending_action, null);
});
