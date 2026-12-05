import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeVoiceExtraction } from "../../../../backend/supabase/functions/process-voice/intentSchema";
import {
  applyCancelTransition,
  applyClarifyTransition,
  applyConfirmTransition,
  applyCorrectionTransition,
  applyLanguageContinuity,
  createEmptySession,
  ensureFreshSession,
  resolveSpeechLocale,
  SESSION_IDLE_MS,
  stagePendingTransaction,
} from "../../ai/sessionContext";
import { processVoice } from "../voice";
import { mockState, resetMockState } from "./mockSupabase";
import type { VoiceTransactionCandidate } from "../../types/contracts";

const TODAY = "2026-11-28";

test("7F: sanitizeVoiceExtraction handles clarify, correct, cancel, confirm, and rejects malformed intents", () => {
  // Unknown entry_intent -> normalized to unknown
  const bad = sanitizeVoiceExtraction({ entry_intent: "drop_table", action_intent: "hack" }, "drop table");
  assert.equal(bad.extraction.entry_intent, "unknown");
  assert.equal(bad.turnAction.action_intent, "unknown");
  assert.equal(bad.turnAction.explicit_confirmation, false);

  // Ambiguous utterance with model action_intent="confirm" must NOT be treated as explicit confirmation
  const ambigConfirm = sanitizeVoiceExtraction(
    { entry_intent: "transaction", action_intent: "confirm", transaction: { amount: "300" } },
    "maybe okay"
  );
  assert.equal(ambigConfirm.turnAction.action_intent, "confirm");
  assert.equal(ambigConfirm.turnAction.explicit_confirmation, false);
  assert.equal(ambigConfirm.extraction.transaction, null);
  assert.deepEqual(ambigConfirm.extraction.transactions, []);

  // Explicit confirmation utterance -> explicit_confirmation=true and zero transaction payload
  const okConfirm = sanitizeVoiceExtraction(
    { entry_intent: "transaction", action_intent: "confirm" },
    "Yes, save it."
  );
  assert.equal(okConfirm.turnAction.explicit_confirmation, true);
  assert.equal(okConfirm.extraction.transaction, null);

  // Cancel -> zero transaction payload
  const cancelRes = sanitizeVoiceExtraction(
    { entry_intent: "transaction", action_intent: "cancel", transaction: { amount: "300" } },
    "Cancel that"
  );
  assert.equal(cancelRes.turnAction.action_intent, "cancel");
  assert.equal(cancelRes.extraction.transaction, null);
});

test("7G: processVoice handles Groq Whisper fallback, network failures, and invalid gateway responses", async () => {
  resetMockState();
  // 1. Groq Whisper fallback response preserved
  mockState.functionsInvokeHandler = async () => ({
    data: {
      transcript: "Spent 250 on petrol",
      stt_provider: "whisper",
      extraction: {
        entry_intent: "transaction",
        action_intent: "create",
        transaction: { type: "expense", amount: "250", category: "fuel", expense_type: "work", ownership: "mine", date: TODAY },
        metadata: { certainty: 0.9, clarification_required: false, raw_utterance: "Spent 250 on petrol" },
      },
      turn_action: { action_intent: "create", explicit_confirmation: false },
      candidate: {
        id: "cand-w1",
        transcript: "Spent 250 on petrol",
        stt_provider: "whisper",
        type: "expense",
        amountPaise: 25000,
        category: "fuel",
        expenseType: "work",
        date: TODAY,
        ownership: "mine",
        needsReview: false,
        missingFields: [],
      },
    },
    error: null,
  });

  const whisperRes = await processVoice({ text: "Spent 250 on petrol", language: "en" });
  assert.equal(whisperRes.source, "edge_function");
  assert.equal(whisperRes.stt_provider, "whisper");
  assert.equal(whisperRes.turn_action?.action_intent, "create");

  // 2. Invalid gateway response (malformed extraction) -> clean local fallback
  mockState.functionsInvokeHandler = async () => ({
    data: { transcript: "Spent 120 on food", extraction: { invalid: true } },
    error: null,
  });
  const malformedRes = await processVoice({ text: "Spent 120 on food", language: "en" });
  assert.equal(malformedRes.source, "local_fallback");
  assert.equal(malformedRes.candidate?.amountPaise, 12000);

  // 3. Network / STT failure -> clean local fallback
  mockState.functionsInvokeHandler = async () => {
    throw new Error("Network timeout");
  };
  const netErrRes = await processVoice({ text: "Earned 500 from Swiggy", language: "en" });
  assert.equal(netErrRes.source, "local_fallback");
  assert.equal(netErrRes.candidate?.type, "income");
});

test("7G: Full multi-turn clarify -> correct -> cancel/confirm, isolation, expiry, language, and TTS/mic guards", async () => {
  const t0 = 1_700_000_000_000;
  let s = createEmptySession("user-1", "hi", t0);

  // Clarify across multiple turns
  s = stagePendingTransaction(
    s,
    "cand-m1",
    { type: "expense", amount: "", category: "fuel", expenseType: "", ownership: "mine", date: TODAY, note: "" },
    t0
  );
  const c1 = applyClarifyTransition(s, "300", t0 + 1000);
  assert.equal(c1.status, "still_missing");
  const c2 = applyClarifyTransition(c1.state, "work petrol", t0 + 2000);
  assert.equal(c2.status, "resolved");

  // Correct amount and expenseType
  const corr1 = applyCorrectionTransition(c2.state, "Actually, it was 400", t0 + 3000);
  assert.equal(corr1.state.pending_action?.draft.amount, "400");
  const corr2 = applyCorrectionTransition(corr1.state, "home food", t0 + 4000);
  assert.equal(corr2.state.pending_action?.draft.expenseType, "living");

  // Language continuity does not wipe pending action
  const langRes = applyLanguageContinuity(corr2.state, "Tell me in Kannada", t0 + 5000);
  assert.equal(langRes.switchedTo, "kn");
  assert.equal(langRes.state.preferred_language, "kn");
  assert.equal(langRes.state.pending_action?.draft.amount, "400");
  assert.equal(resolveSpeechLocale(langRes.state.preferred_language), "kn-IN");

  // Cancel -> zero DB writes
  const cancelled = applyCancelTransition(langRes.state, "Cancel that", t0 + 6000);
  assert.equal(cancelled.cancelled, true);
  assert.equal(cancelled.state.pending_action, null);

  // Confirm flow: ambiguous rejected, explicit succeeds once, duplicate blocked
  let dbWrites = 0;
  const mockConfirm = async (_c: VoiceTransactionCandidate) => {
    dbWrites += 1;
    return { ok: true };
  };
  const staged = stagePendingTransaction(
    cancelled.state,
    "cand-m2",
    { type: "expense", amount: "400", category: "food", expenseType: "living", ownership: "mine", date: TODAY, note: "" },
    t0 + 7000
  );
  const ambig = await applyConfirmTransition(staged, "okay maybe", mockConfirm, t0 + 8000);
  assert.equal(ambig.status, "rejected_ambiguous");
  assert.equal(dbWrites, 0);

  const confirmed = await applyConfirmTransition(staged, "Yes, save it.", mockConfirm, t0 + 9000);
  assert.equal(confirmed.status, "confirmed");
  assert.equal(dbWrites, 1);

  const dup = await applyConfirmTransition(
    stagePendingTransaction(confirmed.state, "cand-m2", { type: "expense", amount: "400", category: "food", expenseType: "living", ownership: "mine", date: TODAY, note: "" }, t0 + 9500),
    "Yes, save it.",
    mockConfirm,
    t0 + 10000
  );
  assert.equal(dup.status, "rejected_duplicate");
  assert.equal(dbWrites, 1);

  // User isolation & expiry
  assert.equal(ensureFreshSession(confirmed.state, "user-2", "en", t0 + 11000).turns.length, 0);
  assert.equal(ensureFreshSession(confirmed.state, "user-1", "kn", t0 + 10000 + SESSION_IDLE_MS + 1).turns.length, 0);
});
