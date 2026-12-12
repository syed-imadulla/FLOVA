import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { findOpenBillForPayment, readBillAnswer } from "../../voice/billPayment";
import { nextBatchAsk } from "../../voice/batchFollowUp";
import { batchAskLine } from "../../voice/voiceMessages";
import type { RunwayInput } from "../../types/contracts";

const TODAY = "2026-12-12";
const bills: RunwayInput["commitments"] = [
  { id: "rent-1", title: "Rent", amount: 300000, dueDate: "2026-12-15", kind: "bill" },
  { id: "power-1", title: "Electricity bill", amount: 85000, dueDate: "2026-12-11", kind: "bill" },
  { id: "rent-next", title: "Rent", amount: 300000, dueDate: "2027-01-15", kind: "bill", projected: true },
  { id: "fees-1", title: "School fees", amount: 500000, dueDate: "2027-02-01", kind: "bill" },
];
const spend = (amountPaise: number, description: string) => ({
  type: "expense",
  amountPaise,
  ownership: "mine",
  category: "other",
  description,
});

describe("A spoken payment is matched to an open bill only when it clearly fits", () => {
  it("'paid rent 3000' matches the Rent bill due soon", () => {
    assert.equal(findOpenBillForPayment(spend(300000, "Rent"), "paid rent 3000", bills, TODAY)?.id, "rent-1");
  });

  it("a small change in amount still matches by name", () => {
    assert.equal(findOpenBillForPayment(spend(87000, "light"), "paid electricity 870", bills, TODAY)?.id, "power-1");
  });

  it("an overdue bill can be the one being paid", () => {
    assert.equal(findOpenBillForPayment(spend(85000, "Electricity"), "paid electricity", bills, TODAY)?.dueDate, "2026-12-11");
  });

  it("the same exact amount alone matches when only one bill has it", () => {
    assert.equal(findOpenBillForPayment(spend(85000, "paid"), "paid 850", bills, TODAY)?.id, "power-1");
  });

  it("no match: other spending, far-off bills, projected repeats, income, others' money", () => {
    assert.equal(findOpenBillForPayment(spend(5000, "Tea"), "tea 50", bills, TODAY), null);
    assert.equal(findOpenBillForPayment(spend(500000, "School fees"), "paid school fees 5000", bills, TODAY), null);
    assert.equal(findOpenBillForPayment(spend(300000, "Rent"), "paid rent", bills.filter((b) => b.id !== "rent-1"), TODAY), null);
    assert.equal(findOpenBillForPayment({ ...spend(300000, "Rent"), type: "income" }, "rent", bills, TODAY), null);
    assert.equal(findOpenBillForPayment({ ...spend(300000, "Rent"), ownership: "not_mine" }, "rent", bills, TODAY), null);
  });

  it("a named bill with a very different amount is not matched", () => {
    assert.equal(findOpenBillForPayment(spend(100000, "Rent"), "paid rent 1000", bills, TODAY), null);
  });
});

describe("The person is asked before a bill is marked paid", () => {
  it("asks after what-for and home-or-work, before cash or UPI", () => {
    const item = { ...spend(300000, "Rent"), category: "rent", expenseType: "living", billMatch: { id: "rent-1", title: "Rent" } };
    assert.deepEqual(nextBatchAsk([item]), { index: 0, field: "bill" });
    assert.deepEqual(nextBatchAsk([{ ...item, billConfirmed: true }]), { index: 0, field: "paymentMethod" });
    assert.deepEqual(nextBatchAsk([{ ...item, billConfirmed: false }]), { index: 0, field: "paymentMethod" });
  });

  it("reads yes and no", () => {
    assert.equal(readBillAnswer("yes"), true);
    assert.equal(readBillAnswer("haan wahi"), true);
    assert.equal(readBillAnswer("no, something else"), false);
    assert.equal(readBillAnswer("hmm"), null);
  });

  it("asks in plain words", () => {
    assert.match(batchAskLine("en", "bill", 300000, "rent"), /is this your rent bill\? Say yes and I'll mark it paid/);
    assert.match(batchAskLine("hi", "bill", 300000, "rent"), /बिल/);
  });
});
