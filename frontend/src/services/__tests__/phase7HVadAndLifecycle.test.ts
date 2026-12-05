import test from "node:test";
import assert from "node:assert/strict";
import { createVadTracker, VAD_SILENCE_STOP_MS } from "../../voice/useAudioRecorder";
import {
  applyCancelTransition,
  applyConfirmTransition,
  applyCorrectionTransition,
  createEmptySession,
  stagePendingTransaction,
} from "../../ai/sessionContext";
import { sanitizeVoiceExtraction } from "../../../../backend/supabase/functions/process-voice/intentSchema";
import type { VoiceTransactionCandidate } from "../../types/contracts";

test("7H VAD: ignores initial silence/noise, survives mid-sentence pause, and auto-stops at 1.6s post-speech silence", () => {
  const vad = createVadTracker(VAD_SILENCE_STOP_MS);
  const t0 = 1_000_000;

  // Initial background noise below speech threshold -> never triggers premature stop
  assert.equal(vad.sample(0.01, t0).shouldStop, false);
  assert.equal(vad.sample(0.02, t0 + 3000).shouldStop, false);

  // User speaks
  const s1 = vad.sample(0.08, t0 + 4000);
  assert.equal(s1.heardSpeech, true);
  assert.equal(s1.shouldStop, false);

  // Mid-sentence pause (1.0s < 1.6s) -> does not stop
  assert.equal(vad.sample(0.005, t0 + 5000).shouldStop, false);

  // User resumes speaking -> resets silence window
  assert.equal(vad.sample(0.06, t0 + 5200).shouldStop, false);
  assert.equal(vad.sample(0.005, t0 + 6200).shouldStop, false);

  // Silence reaches 1.6s after last speech -> triggers auto-stop
  assert.equal(vad.sample(0.005, t0 + 6800).shouldStop, true);
});

test("7H Confirm: covers all 9 confirmation, safety, failure, and corrected-amount cases", async () => {
  const t0 = 1_700_000_000_000;
  let s = createEmptySession("user-7h", "en", t0);

  // 5. Confirmation without pending action -> 0 writes
  let writes = 0;
  const savedAmounts: Array<number | null | undefined> = [];
  const mockConfirm = async (c: VoiceTransactionCandidate) => {
    writes += 1;
    savedAmounts.push(c.amountPaise);
    return { ok: true };
  };
  const noPending = await applyConfirmTransition(s, "Confirm and save it", mockConfirm, t0 + 500);
  assert.equal(noPending.status, "rejected_no_pending");
  assert.equal(writes, 0);

  s = stagePendingTransaction(
    s,
    "cand-7h-1",
    {
      type: "expense",
      amount: "300",
      category: "fuel",
      expenseType: "work",
      ownership: "mine",
      date: "2026-11-29",
      note: "Petrol",
    },
    t0
  );

  // 3 & 4. Ambiguous "Okay" / "Maybe" -> 0 writes
  assert.equal((await applyConfirmTransition(s, "Okay", mockConfirm, t0 + 1000)).status, "rejected_ambiguous");
  assert.equal((await applyConfirmTransition(s, "Maybe", mockConfirm, t0 + 1100)).status, "rejected_ambiguous");
  assert.equal(writes, 0);

  // 6. Cancellation -> 0 writes
  const cancelled = applyCancelTransition(s, "Cancel that", t0 + 1200);
  assert.equal(cancelled.cancelled, true);
  assert.equal(cancelled.state.pending_action, null);
  assert.equal(writes, 0);

  // 9. Corrected pending amount is what actually gets saved
  let s2 = stagePendingTransaction(
    cancelled.state,
    "cand-7h-2",
    {
      type: "expense",
      amount: "300",
      category: "fuel",
      expenseType: "work",
      ownership: "mine",
      date: "2026-11-29",
      note: "Petrol",
    },
    t0 + 1300
  );
  s2 = applyCorrectionTransition(s2, "Actually, it was 400", t0 + 1400).state;
  assert.equal(s2.pending_action?.draft.amount, "400");

  // 8. Failed DB write never produces confirmed status & preserves pending_action
  const failingConfirm = async (_c: VoiceTransactionCandidate) => {
    throw new Error("DB write failed");
  };
  const failed = await applyConfirmTransition(s2, "Confirm and save it", failingConfirm, t0 + 1500);
  assert.equal(failed.status, "persist_failed");
  assert.equal(failed.state.pending_action?.draft.amount, "400");

  // 1. "Confirm and save it" succeeds once with corrected ₹400 (40000 paise)
  const ok1 = await applyConfirmTransition(s2, "Confirm and save it", mockConfirm, t0 + 2000);
  assert.equal(ok1.status, "confirmed");
  assert.equal(writes, 1);
  assert.deepEqual(savedAmounts, [40000]);

  // 7. Duplicate confirmation creates at most 1 transaction
  const restagedDup = stagePendingTransaction(ok1.state, "cand-7h-2", s2.pending_action!.draft, t0 + 2100);
  assert.equal((await applyConfirmTransition(restagedDup, "Confirm and save it", mockConfirm, t0 + 2200)).status, "rejected_duplicate");
  assert.equal(writes, 1);

  // 2. "Yes, save it" triggers confirmation on a fresh candidate
  const s3 = stagePendingTransaction(ok1.state, "cand-7h-3", {
    type: "expense",
    amount: "200",
    category: "food",
    expenseType: "living",
    ownership: "mine",
    date: "2026-11-29",
    note: "Lunch",
  }, t0 + 2300);
  const ok2 = await applyConfirmTransition(s3, "Yes, save it", mockConfirm, t0 + 2400);
  assert.equal(ok2.status, "confirmed");
  assert.equal(writes, 2);

  // Edge schema matches
  const edgeRes = sanitizeVoiceExtraction(
    { entry_intent: "transaction", action_intent: "confirm" },
    "Confirm and save it"
  );
  assert.equal(edgeRes.turnAction.explicit_confirmation, true);

  // Exact 2-turn device bug repro:
  // Turn 1: "I spent 200 rupees on food." -> Turn 2: "Confirm and save." / "confirm and save I have reviewed"
  let twoTurnWrites = 0;
  let twoTurnAmount: number | null | undefined = null;
  const twoTurnConfirm = async (c: VoiceTransactionCandidate) => {
    twoTurnWrites += 1;
    twoTurnAmount = c.amountPaise;
    return { ok: true };
  };
  let sess = createEmptySession("user-repro", "en", t0);
  sess = stagePendingTransaction(
    sess,
    "cand-repro-200",
    {
      type: "expense",
      amount: "200",
      category: "food",
      expenseType: "living",
      ownership: "mine",
      date: "2026-11-29",
      note: "Food",
    },
    t0 + 3000
  );
  const reproRes = await applyConfirmTransition(
    sess,
    "confirm and save I have reviewed",
    twoTurnConfirm,
    t0 + 4000
  );
  assert.equal(reproRes.status, "confirmed");
  assert.equal(twoTurnWrites, 1);
  assert.equal(twoTurnAmount, 20000);
});
