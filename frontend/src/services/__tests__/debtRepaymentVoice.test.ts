import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeVoiceExtraction } from "../../../../backend/supabase/functions/process-voice/intentSchema";
import {
  confirmDebtRepayment,
  matchOwedDebtByName,
  prepareDebtRepaymentOffer,
} from "../../stability/debtRepaymentVoice";
import type { DebtSettlement, PeerDebt, Person } from "../../types/contracts";

function makePerson(id: string, name: string): Person {
  return {
    id,
    user_id: "u1",
    name,
    phone: null,
    upi_id: null,
    relationship: null,
    is_favorite: false,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
  };
}

function makeDebt(id: string, personId: string, remainingPaise: number, direction: PeerDebt["direction"] = "you_owe"): PeerDebt {
  return {
    id,
    user_id: "u1",
    person_id: personId,
    direction,
    total_amount_paise: remainingPaise,
    remaining_amount_paise: remainingPaise,
    reason: null,
    status: "active",
    due_date: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
  };
}

test("debt_repayment intent validation: valid, bounds, and never income/expense", () => {
  const okRes = sanitizeVoiceExtraction(
    {
      entry_intent: "debt_repayment",
      action_intent: "create",
      debt_repayment_action: { amount: 700, person_name: "Anil bhai" },
    },
    "Paid back 700 to Anil bhai"
  );
  assert.equal(okRes.extraction.entry_intent, "debt_repayment");
  assert.equal(okRes.extraction.debt_repayment_action.amount, 700);
  assert.equal(okRes.extraction.debt_repayment_action.person_name, "Anil bhai");
  assert.equal(okRes.extraction.transaction, null);
  assert.deepEqual(okRes.extraction.transactions, []);

  const zeroRes = sanitizeVoiceExtraction(
    { entry_intent: "debt_repayment", action_intent: "create", debt_repayment_action: { amount: 0, person_name: "Anil" } },
    "Paid back 0"
  );
  assert.equal(zeroRes.extraction.entry_intent, "unknown");

  const hugeRes = sanitizeVoiceExtraction(
    { entry_intent: "debt_repayment", action_intent: "create", debt_repayment_action: { amount: 1500000, person_name: "Anil" } },
    "Paid back 1500000"
  );
  assert.equal(hugeRes.extraction.entry_intent, "unknown");
});

test("matchOwedDebtByName: exact, partial, none, several, and owes nobody", () => {
  const people = [
    makePerson("p1", "Anil bhai"),
    makePerson("p2", "Anil Kumar"),
    makePerson("p3", "Ramesh"),
  ];
  const debts = [
    makeDebt("d1", "p1", 120000, "you_owe"),
    makeDebt("d2", "p2", 80000, "you_owe"),
    makeDebt("d3", "p3", 50000, "they_owe"), // ignored
  ];

  // Exact (case/space-insensitive)
  const exact = matchOwedDebtByName("  anil   bhai ", debts, people);
  assert.equal(exact.status, "matched");
  if (exact.status === "matched") assert.equal(exact.match.debt.id, "d1");

  // Partial starts-with (single match vs several)
  const several = matchOwedDebtByName("Anil", debts, people);
  assert.equal(several.status, "ambiguous");
  assert.equal(several.candidates.length, 2);

  const singlePartial = matchOwedDebtByName("Anil K", debts, people);
  assert.equal(singlePartial.status, "matched");
  if (singlePartial.status === "matched") assert.equal(singlePartial.match.debt.id, "d2");

  // No match -> picker with owed candidates
  const none = matchOwedDebtByName("Suresh", debts, people);
  assert.equal(none.status, "no_match");
  assert.equal(none.candidates.length, 2);

  // Owes nobody
  const owesNobody = matchOwedDebtByName("Ramesh", [makeDebt("d3", "p3", 50000, "they_owe")], people);
  assert.equal(owesNobody.status, "owes_nobody");
});

test("prepareDebtRepaymentOffer caps at remaining and confirmDebtRepayment records once", async () => {
  const debt = makeDebt("d1", "p1", 50000, "you_owe"); // ₹500 remaining
  const offer = prepareDebtRepaymentOffer(70000, debt, "Anil bhai"); // requested ₹700
  assert.equal(offer.amountPaise, 50000);
  assert.equal(offer.cappedFromPaise, 70000);

  let calls = 0;
  let recordedAmount = 0;
  await confirmDebtRepayment(offer, async (d, input) => {
    calls += 1;
    recordedAmount = input.amountPaise;
    assert.equal(d.id, "d1");
    assert.equal(input.direction, "repayment_out");
    assert.equal(input.notes, "Recorded by voice");
    return {
      id: "s1",
      user_id: "u1",
      debt_id: d.id,
      direction: input.direction,
      amount_paise: input.amountPaise,
      payment_mode: null,
      reference_id: null,
      settled_at: input.settledAt,
      notes: input.notes,
      created_at: input.settledAt,
    } satisfies DebtSettlement;
  });

  assert.equal(calls, 1);
  assert.equal(recordedAmount, 50000);
});

test("paying back by voice records cash or bank as the payment mode (asked on the card, never guessed)", async () => {
  const debt = makeDebt("d2", "p2", 5000, "you_owe");
  const offer = { ...prepareDebtRepaymentOffer(5000, debt, "उदय"), method: "bank" as const };
  let mode: string | null | undefined;
  await confirmDebtRepayment(offer, async (d, input) => {
    mode = input.paymentMode;
    return { id: "s2", user_id: "u1", debt_id: d.id, direction: input.direction, amount_paise: input.amountPaise, payment_mode: input.paymentMode ?? null, reference_id: null, settled_at: input.settledAt, notes: input.notes, created_at: input.settledAt };
  });
  assert.equal(mode, "bank");
});
