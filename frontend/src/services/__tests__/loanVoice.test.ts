import test from "node:test";
import assert from "node:assert/strict";
import { detectLoanTaking, isLoanTaking } from "../../voice/loanSetup";

test("English: amount, rate and years", () => {
  const p = detectLoanTaking("I took a bike on EMI, 80,000 at 12% for 2 years")!;
  assert.equal(p.title, "Bike");
  assert.equal(p.principalPaise, 8_000_000);
  assert.equal(p.rateBp, 1200);
  assert.equal(p.totalKisht, 24);
  assert.equal(p.kishtPaise, null);
});

test("Hinglish: lender, kisht amount and months", () => {
  const p = detectLoanTaking("Bajaj se bike li EMI pe, 3200 ki kisht, 24 mahine")!;
  assert.equal(p.lenderName, "Bajaj");
  assert.equal(p.kishtPaise, 320_000);
  assert.equal(p.totalKisht, 24);
  assert.equal(p.principalPaise, null);
});

test("flat rate and lakh", () => {
  const p = detectLoanTaking("phone liya finance pe 1.2 lakh 10 percent flat 18 months")!;
  assert.equal(p.title, "Phone");
  assert.equal(p.principalPaise, 12_000_000);
  assert.equal(p.rateBp, 1000);
  assert.equal(p.rateType, "flat");
  assert.equal(p.totalKisht, 18);
});

test("Hindi script", () => {
  const p = detectLoanTaking("बाइक लोन पर लिया 80000 12 प्रतिशत 2 साल")!;
  assert.equal(p.title, "Bike");
  assert.equal(p.principalPaise, 8_000_000);
  assert.equal(p.rateBp, 1200);
  assert.equal(p.totalKisht, 24);
});

test("'3200 kisht' is an amount, never 200 kisht", () => {
  const p = detectLoanTaking("took a loan, EMI 3200, 12 months")!;
  assert.equal(p.kishtPaise, 320_000);
  assert.equal(p.totalKisht, 12);
});

test("paying a kisht, questions and plain spending are not loan-taking", () => {
  assert.equal(isLoanTaking("bike ki kisht di 3200"), false);
  assert.equal(isLoanTaking("paid EMI 3200"), false);
  assert.equal(isLoanTaking("how much EMI is left?"), false);
  assert.equal(isLoanTaking("petrol 200"), false);
  assert.equal(isLoanTaking("Anil se 500 liye"), false, "udhaar from a person has no loan word");
  assert.equal(isLoanTaking("I took a loan and will pay 3200 a month"), true);
});
