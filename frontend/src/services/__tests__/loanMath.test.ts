import test from "node:test";
import assert from "node:assert/strict";
import { estimateKisht, formatRate, loanInterest } from "../../owed/loanMath";

test("estimateKisht: ₹80,000 at 12% reducing for 24 months ≈ ₹3,766 (bank EMI formula)", () => {
  assert.equal(estimateKisht({ principalPaise: 8_000_000, rateBp: 1200, rateType: "reducing", totalKisht: 24, every: "month" }), 376_600);
});

test("estimateKisht: ₹80,000 at 10% flat for 24 months = ₹4,000", () => {
  assert.equal(estimateKisht({ principalPaise: 8_000_000, rateBp: 1000, rateType: "flat", totalKisht: 24, every: "month" }), 400_000);
});

test("estimateKisht: 0% scheme is amount ÷ kisht", () => {
  assert.equal(estimateKisht({ principalPaise: 1_500_000, rateBp: 0, rateType: "flat", totalKisht: 6, every: "month" }), 250_000);
});

test("loanInterest: total interest is exact (kisht × total − borrowed)", () => {
  const i = loanInterest({ kishtPaise: 400_000, kishtLeft: 24, principalPaise: 8_000_000, totalKisht: 24, every: "month" });
  assert.ok(i);
  assert.equal(i.totalInterestPaise, 1_600_000);
  assert.equal(i.interestLeftPaise, 1_600_000, "nothing paid yet: all interest is still ahead");
});

test("loanInterest: '10% flat' really costs about 18% a year on a reducing balance", () => {
  const i = loanInterest({ kishtPaise: 400_000, kishtLeft: 24, principalPaise: 8_000_000, totalKisht: 24, every: "month" })!;
  assert.ok(i.effectiveRateBp >= 1750 && i.effectiveRateBp <= 1850, `got ${i.effectiveRateBp}`);
});

test("loanInterest: a 12% reducing EMI reads back as about 12%", () => {
  const i = loanInterest({ kishtPaise: 376_600, kishtLeft: 24, principalPaise: 8_000_000, totalKisht: 24, every: "month" })!;
  assert.ok(Math.abs(i.effectiveRateBp - 1200) <= 3, `got ${i.effectiveRateBp}`);
});

test("loanInterest: interest left shrinks faster than kisht left (most interest is paid early)", () => {
  const half = loanInterest({ kishtPaise: 376_600, kishtLeft: 12, principalPaise: 8_000_000, totalKisht: 24, every: "month" })!;
  assert.ok(half.interestLeftPaise > 0 && half.interestLeftPaise < half.totalInterestPaise / 2);
  const last = loanInterest({ kishtPaise: 376_600, kishtLeft: 1, principalPaise: 8_000_000, totalKisht: 24, every: "month" })!;
  assert.ok(last.interestLeftPaise < 5_000, `last kisht holds only a little interest, got ${last.interestLeftPaise}`);
  for (const v of [half.interestLeftPaise, half.totalInterestPaise, half.effectiveRateBp]) assert.ok(Number.isInteger(v));
});

test("loanInterest: 0% scheme has no interest; no amount borrowed → null", () => {
  const z = loanInterest({ kishtPaise: 250_000, kishtLeft: 6, principalPaise: 1_500_000, totalKisht: 6, every: "month" })!;
  assert.equal(z.totalInterestPaise, 0);
  assert.equal(z.effectiveRateBp, 0);
  assert.equal(loanInterest({ kishtPaise: 250_000, kishtLeft: 6, principalPaise: null, totalKisht: null, every: "month" }), null);
});

test("formatRate", () => {
  assert.equal(formatRate(1200), "12%");
  assert.equal(formatRate(2140), "21.4%");
});
