import { assertMatch, assertStrictEqual, describe, it } from "./testUtils";
import { calculateConfirmedBalance } from "../balance";
import type { RunwayInput } from "../../types/contracts";

const CHECKED_AT = "2026-12-12T03:00:00.000Z";
const base = (extra: Partial<RunwayInput> = {}): RunwayInput => ({
  profile: { workProfile: "delivery", payoutPattern: "daily", dailyLivingEstimate: null, dailyWorkEstimate: null },
  latestCheckin: { cash: 0, bank: 30800, notMine: 0, checkedAt: CHECKED_AT },
  transactionsSinceCheckin: [],
  payouts: [],
  commitments: [],
  ...extra,
});

describe("Own cash <-> bank moves", () => {
  it("1. an ATM withdrawal moves money from bank to cash; the total stays the same", () => {
    const res = calculateConfirmedBalance(
      base({ moneyTransfers: [{ id: "m1", from: "bank", to: "cash", amount: 20000, date: "2026-12-12", createdAt: "2026-12-12T05:00:00.000Z" }] })
    );
    assertStrictEqual(res.status, "CONFIRMED");
    assertStrictEqual(res.confirmedBalancePaise, 30800);
    assertStrictEqual(res.breakdown?.cashBalancePaise, 20000);
    assertStrictEqual(res.breakdown?.bankBalancePaise, 10800);
    assertStrictEqual(res.breakdown?.transferredToCashPaise, 20000);
  });

  it("2. a cash deposit moves money from cash to bank", () => {
    const res = calculateConfirmedBalance(
      base({
        latestCheckin: { cash: 50000, bank: 0, notMine: 0, checkedAt: CHECKED_AT },
        moneyTransfers: [{ id: "m1", from: "cash", to: "bank", amount: 30000, date: "2026-12-12", createdAt: "2026-12-12T05:00:00.000Z" }],
      })
    );
    assertStrictEqual(res.confirmedBalancePaise, 50000);
    assertStrictEqual(res.breakdown?.cashBalancePaise, 20000);
    assertStrictEqual(res.breakdown?.bankBalancePaise, 30000);
  });

  it("3. a move is never income or spending", () => {
    const res = calculateConfirmedBalance(
      base({ moneyTransfers: [{ id: "m1", from: "bank", to: "cash", amount: 20000, date: "2026-12-12", createdAt: "2026-12-12T05:00:00.000Z" }] })
    );
    assertStrictEqual(res.breakdown?.confirmedIncomePaise, 0);
    assertStrictEqual(res.breakdown?.confirmedExpensePaise, 0);
  });

  it("4. cash earned and spent by method, plus a withdrawal, all land in the right place", () => {
    const res = calculateConfirmedBalance(
      base({
        transactionsSinceCheckin: [
          { id: "t1", type: "income", amount: 10000, ownership: "mine", expenseType: null, inflowCategory: "family_support", paymentMethod: "cash", payoutId: null, date: "2026-12-12", createdAt: "2026-12-12T04:00:00.000Z" },
          { id: "t2", type: "expense", amount: 5000, ownership: "mine", expenseType: "living", paymentMethod: "upi", payoutId: null, date: "2026-12-12", createdAt: "2026-12-12T04:30:00.000Z" },
        ],
        moneyTransfers: [{ id: "m1", from: "bank", to: "cash", amount: 10000, date: "2026-12-12", createdAt: "2026-12-12T05:00:00.000Z" }],
      })
    );
    // ₹308 bank + ₹100 cash in − ₹50 UPI out = ₹358 total; then ₹100 bank → cash.
    assertStrictEqual(res.confirmedBalancePaise, 35800);
    assertStrictEqual(res.breakdown?.cashBalancePaise, 20000);
    assertStrictEqual(res.breakdown?.bankBalancePaise, 15800);
  });

  it("5. a move from before the cash count is already in that count and is skipped", () => {
    const res = calculateConfirmedBalance(
      base({ moneyTransfers: [{ id: "m1", from: "bank", to: "cash", amount: 20000, date: "2026-12-11", createdAt: "2026-12-11T05:00:00.000Z" }] })
    );
    assertStrictEqual(res.breakdown?.cashBalancePaise, 0);
    assertStrictEqual(res.breakdown?.bankBalancePaise, 30800);
  });

  it("6. the same move listed twice counts once", () => {
    const m = { id: "m1", from: "bank" as const, to: "cash" as const, amount: 20000, date: "2026-12-12", createdAt: "2026-12-12T05:00:00.000Z" };
    const res = calculateConfirmedBalance(base({ moneyTransfers: [m, m] }));
    assertStrictEqual(res.breakdown?.cashBalancePaise, 20000);
  });

  it("7. a broken move (same place twice, or no amount) is refused, never guessed", () => {
    const same = calculateConfirmedBalance(
      base({ moneyTransfers: [{ id: "m1", from: "cash", to: "cash", amount: 100, date: "2026-12-12", createdAt: "2026-12-12T05:00:00.000Z" }] })
    );
    assertStrictEqual(same.status, "INVALID_INPUT");
    assertMatch(same.reason!, /two different places/);
    const zero = calculateConfirmedBalance(
      base({ moneyTransfers: [{ id: "m1", from: "bank", to: "cash", amount: 0, date: "2026-12-12", createdAt: "2026-12-12T05:00:00.000Z" }] })
    );
    assertStrictEqual(zero.status, "INVALID_INPUT");
  });

  it("8. without any moves the result is exactly as before", () => {
    const res = calculateConfirmedBalance(base());
    assertStrictEqual(res.confirmedBalancePaise, 30800);
    assertStrictEqual(res.breakdown?.transferredToCashPaise, 0);
  });
});
