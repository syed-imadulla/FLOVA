import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  applyQuietHours,
  buildReminderPlan,
  clampCheckinTime,
  DEFAULT_REMINDER_PREFS,
  REMINDER_COPY,
  toNativeNotification,
  type ReminderLang,
  type ReminderPlanInput,
} from "../../notifications/reminderPlan";
import type { Commitment, Payout, PeerDebt, RunwayInput } from "../../types/contracts";

function makeRunwayInput(overrides?: Partial<RunwayInput>): RunwayInput {
  return {
    profile: {
      workProfile: "delivery",
      payoutPattern: "weekly",
      dailyLivingEstimate: 20000, // ₹200/day
      dailyWorkEstimate: 10000, // ₹100/day
      safeRunwayBuffer: 0,
    },
    latestCheckin: {
      cash: 50000, // ₹500
      bank: 0,
      notMine: 0,
      checkedAt: "2026-12-09T08:00:00.000Z",
    },
    transactionsSinceCheckin: [],
    payouts: [],
    commitments: [],
    peerDebts: [],
    debtSettlements: [],
    groupSplits: [],
    groupSettlements: [],
    ...overrides,
  };
}

function makeCommitment(overrides: Partial<Commitment> = {}): Commitment {
  return {
    id: "bill-1",
    user_id: "u1",
    title: "Rent",
    amount: "5000.00",
    due_date: "2026-12-15",
    category: "rent",
    kind: "bill",
    status: "upcoming",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

function makePayout(overrides: Partial<Payout> = {}): Payout {
  return {
    id: "pay-1",
    user_id: "u1",
    kind: "platform_payout",
    source: "Swiggy",
    expected_amount: "2500.00",
    received_amount: "0.00",
    expected_date: "2026-12-15",
    status: "scheduled",
    note: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

function makePeerDebt(overrides: Partial<PeerDebt & { personName?: string }> = {}): PeerDebt & { personName?: string } {
  return {
    id: "debt-1",
    user_id: "u1",
    person_id: "p1",
    personName: "Ramesh",
    direction: "they_owe",
    total_amount_paise: 50000,
    remaining_amount_paise: 50000,
    reason: null,
    status: "active",
    due_date: "2026-12-12",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

const NOW = new Date(2026, 11, 9, 10, 0, 0, 0); // 2026-12-09 10:00 local

function baseInput(overrides?: Partial<ReminderPlanInput>): ReminderPlanInput {
  return {
    language: "en",
    runwayInput: makeRunwayInput(),
    commitments: [],
    payouts: [],
    peerDebts: [],
    hasActivityToday: false,
    lastLowMoney: null,
    ...overrides,
  };
}

describe("reminderPlan", () => {
  it("schedules bill reminders 2 days before and on the due date at 09:00", () => {
    const plan = buildReminderPlan(
      baseInput({ commitments: [makeCommitment({ due_date: "2026-12-15" })] }),
      { ...DEFAULT_REMINDER_PREFS, checkin: false, lowMoney: false, udhaar: false },
      NOW
    );
    assert.equal(plan.length, 2);
    assert.equal(plan[0].fireAt.getFullYear(), 2026);
    assert.equal(plan[0].fireAt.getMonth(), 11);
    assert.equal(plan[0].fireAt.getDate(), 13);
    assert.equal(plan[0].fireAt.getHours(), 9);
    assert.match(plan[0].body, /2 days/);
    assert.equal(plan[1].fireAt.getDate(), 15);
    assert.equal(plan[1].fireAt.getHours(), 9);
    assert.match(plan[1].body, /due today/);
    assert.equal(plan[0].route, "/commitments");
  });

  it("produces no bill reminders for paid or cancelled bills", () => {
    const plan = buildReminderPlan(
      baseInput({
        commitments: [
          makeCommitment({ id: "b-paid", status: "paid" }),
          makeCommitment({ id: "b-can", status: "cancelled" }),
        ],
      }),
      { ...DEFAULT_REMINDER_PREFS, checkin: false, lowMoney: false, udhaar: false },
      NOW
    );
    assert.equal(plan.length, 0);
  });

  it("shifts reminders out of quiet hours (22:00 to 07:00) and clamps check-in time to 07:00–21:30", () => {
    const late = applyQuietHours(new Date(2026, 11, 9, 22, 30, 0, 0));
    assert.equal(late.getDate(), 10);
    assert.equal(late.getHours(), 7);
    assert.equal(late.getMinutes(), 0);

    const early = applyQuietHours(new Date(2026, 11, 9, 5, 15, 0, 0));
    assert.equal(early.getDate(), 9);
    assert.equal(early.getHours(), 7);
    assert.equal(early.getMinutes(), 0);

    assert.equal(clampCheckinTime("23:15"), "21:30");
    assert.equal(clampCheckinTime("21:45"), "21:30");
    assert.equal(clampCheckinTime("05:30"), "07:00");
    assert.equal(clampCheckinTime("20:15"), "20:15");

    const plan = buildReminderPlan(
      baseInput(),
      { ...DEFAULT_REMINDER_PREFS, bill: false, lowMoney: false, udhaar: false, checkinTime: "23:15" },
      NOW
    );
    assert.ok(plan.length > 0);
    for (const r of plan) {
      assert.equal(r.fireAt.getHours(), 21);
      assert.equal(r.fireAt.getMinutes(), 30);
    }
  });

  it("produces stable IDs across re-plans", () => {
    const input = baseInput({
      commitments: [makeCommitment()],
      peerDebts: [makePeerDebt()],
      payouts: [makePayout()],
    });
    const plan1 = buildReminderPlan(input, DEFAULT_REMINDER_PREFS, NOW);
    const plan2 = buildReminderPlan(input, DEFAULT_REMINDER_PREFS, new Date(NOW.getTime() + 60_000));
    assert.deepEqual(
      plan1.map((r) => r.id),
      plan2.map((r) => r.id)
    );
  });

  it("skips low-money warning when check-in is stale (> 3 days)", () => {
    const staleRunway = makeRunwayInput({
      latestCheckin: {
        cash: 10000,
        bank: 0,
        notMine: 0,
        checkedAt: "2026-12-05T08:00:00.000Z",
      },
    });
    const plan = buildReminderPlan(
      baseInput({
        runwayInput: staleRunway,
        payouts: [makePayout({ expected_date: "2026-12-15" })],
      }),
      { ...DEFAULT_REMINDER_PREFS, bill: false, checkin: false, udhaar: false },
      NOW
    );
    assert.equal(plan.length, 0);
  });

  it("skips low-money warning when shortfall falls after next payout", () => {
    const richRunway = makeRunwayInput({
      latestCheckin: {
        cash: 500000,
        bank: 0,
        notMine: 0,
        checkedAt: "2026-12-09T08:00:00.000Z",
      },
    });
    const plan = buildReminderPlan(
      baseInput({
        runwayInput: richRunway,
        payouts: [makePayout({ expected_date: "2026-12-15" })],
      }),
      { ...DEFAULT_REMINDER_PREFS, bill: false, checkin: false, udhaar: false },
      NOW
    );
    assert.equal(plan.length, 0);
  });

  it("uses 09:00 today, 18:00 today, or 09:00 tomorrow for low-money timing", () => {
    const lowRunway = makeRunwayInput({
      latestCheckin: {
        cash: 30000, // ₹300, ₹300/day -> shortfall Dec 10
        bank: 0,
        notMine: 0,
        checkedAt: "2026-12-09T01:00:00.000Z",
      },
    });
    const lmPrefs = { ...DEFAULT_REMINDER_PREFS, bill: false, checkin: false, udhaar: false };
    const payouts = [makePayout({ expected_date: "2026-12-15" })];

    const morning = buildReminderPlan(
      baseInput({ runwayInput: lowRunway, payouts }),
      lmPrefs,
      new Date(2026, 11, 9, 8, 0, 0, 0)
    );
    assert.equal(morning[0].fireAt.getDate(), 9);
    assert.equal(morning[0].fireAt.getHours(), 9);

    const afternoon = buildReminderPlan(
      baseInput({ runwayInput: lowRunway, payouts }),
      lmPrefs,
      new Date(2026, 11, 9, 12, 0, 0, 0)
    );
    assert.equal(afternoon[0].fireAt.getDate(), 9);
    assert.equal(afternoon[0].fireAt.getHours(), 18);

    const evening = buildReminderPlan(
      baseInput({ runwayInput: lowRunway, payouts }),
      lmPrefs,
      new Date(2026, 11, 9, 19, 0, 0, 0)
    );
    assert.equal(evening[0].fireAt.getDate(), 10);
    assert.equal(evening[0].fireAt.getHours(), 9);
  });

  it("re-adds pending low-money warning while fireAt is ahead, drops it when shortfall clears, and starts 3-day cooldown at fireAt", () => {
    const lowRunway = makeRunwayInput({
      latestCheckin: {
        cash: 30000,
        bank: 0,
        notMine: 0,
        checkedAt: "2026-12-09T08:00:00.000Z",
      },
    });
    const lmPrefs = { ...DEFAULT_REMINDER_PREFS, bill: false, checkin: false, udhaar: false };
    const payouts = [makePayout({ expected_date: "2026-12-15" })];

    // Scheduled at 10:00 -> fires at 18:00 today
    const initial = buildReminderPlan(baseInput({ runwayInput: lowRunway, payouts }), lmPrefs, NOW);
    assert.equal(initial.length, 1);
    const stored = { date: "2026-12-09", fireAt: initial[0].fireAt.toISOString() };

    // Refresh at 14:00 (fireAt 18:00 is still ahead) -> re-adds same id & fireAt
    const readded = buildReminderPlan(
      baseInput({ runwayInput: lowRunway, payouts, lastLowMoney: stored }),
      lmPrefs,
      new Date(2026, 11, 9, 14, 0, 0, 0)
    );
    assert.equal(readded.length, 1);
    assert.equal(readded[0].id, initial[0].id);
    assert.equal(readded[0].fireAt.getTime(), initial[0].fireAt.getTime());

    // Shortfall gone -> dropped even if fireAt is still ahead
    const richRunway = makeRunwayInput({
      latestCheckin: {
        cash: 500000,
        bank: 0,
        notMine: 0,
        checkedAt: "2026-12-09T13:00:00.000Z",
      },
    });
    const dropped = buildReminderPlan(
      baseInput({ runwayInput: richRunway, payouts, lastLowMoney: stored }),
      lmPrefs,
      new Date(2026, 11, 9, 14, 0, 0, 0)
    );
    assert.equal(dropped.length, 0);

    // Cooldown starts at fireAt (Dec 9 18:00): at Dec 12 10:00 (< 72h from fireAt) -> blocked;
    // at Dec 12 18:00 (>= 72h from fireAt) -> allowed
    const freshDec12 = makeRunwayInput({
      latestCheckin: {
        cash: 30000,
        bank: 0,
        notMine: 0,
        checkedAt: "2026-12-12T08:00:00.000Z",
      },
    });
    const beforeCooldown = buildReminderPlan(
      baseInput({ runwayInput: freshDec12, payouts, lastLowMoney: stored }),
      lmPrefs,
      new Date(2026, 11, 12, 10, 0, 0, 0)
    );
    assert.equal(beforeCooldown.length, 0);

    const afterCooldown = buildReminderPlan(
      baseInput({ runwayInput: freshDec12, payouts, lastLowMoney: stored }),
      lmPrefs,
      new Date(2026, 11, 12, 18, 0, 0, 0)
    );
    assert.equal(afterCooldown.length, 1);
  });

  it("warns with no-payout wording when shortfall is within 3 days, and skips beyond 3 days", () => {
    const lmPrefs = { ...DEFAULT_REMINDER_PREFS, bill: false, checkin: false, udhaar: false };

    // ₹300 cash, ₹300/day -> shortfall Dec 10 (1 day away <= 3 days)
    const soonRunway = makeRunwayInput({
      latestCheckin: {
        cash: 30000,
        bank: 0,
        notMine: 0,
        checkedAt: "2026-12-09T08:00:00.000Z",
      },
    });
    const warnPlan = buildReminderPlan(baseInput({ runwayInput: soonRunway, payouts: [] }), lmPrefs, NOW);
    assert.equal(warnPlan.length, 1);
    assert.equal(warnPlan[0].body, REMINDER_COPY.en.lowMoneyNoPayoutBody);

    // ₹1,500 cash, ₹300/day -> shortfall Dec 14 (5 days away > 3 days)
    const laterRunway = makeRunwayInput({
      latestCheckin: {
        cash: 150000,
        bank: 0,
        notMine: 0,
        checkedAt: "2026-12-09T08:00:00.000Z",
      },
    });
    const noWarnPlan = buildReminderPlan(baseInput({ runwayInput: laterRunway, payouts: [] }), lmPrefs, NOW);
    assert.equal(noWarnPlan.length, 0);
  });

  it("schedules udhaar only for money owed to the user with remaining amount > 0, plus open payouts", () => {
    const plan = buildReminderPlan(
      baseInput({
        peerDebts: [
          makePeerDebt({ id: "d1", direction: "they_owe", remaining_amount_paise: 50000, due_date: "2026-12-12" }),
          makePeerDebt({ id: "d2", direction: "you_owe", remaining_amount_paise: 50000, due_date: "2026-12-12" }),
          makePeerDebt({ id: "d3", direction: "they_owe", remaining_amount_paise: 0, status: "settled", due_date: "2026-12-12" }),
        ],
        payouts: [
          makePayout({ id: "p1", expected_date: "2026-12-15", status: "scheduled" }),
          makePayout({ id: "p2", expected_date: "2026-12-15", status: "settled", received_amount: "2500.00" }),
        ],
      }),
      { ...DEFAULT_REMINDER_PREFS, bill: false, checkin: false, lowMoney: false },
      NOW
    );
    assert.equal(plan.length, 2);
    assert.equal(plan[0].route, "/people");
    assert.match(plan[0].body, /Ramesh/);
    assert.equal(plan[1].route, "/payouts");
    assert.match(plan[1].body, /Swiggy/);
  });

  it("skips today's check-in nudge when hasActivityToday is true", () => {
    const withoutActivity = buildReminderPlan(
      baseInput({ hasActivityToday: false }),
      { ...DEFAULT_REMINDER_PREFS, bill: false, lowMoney: false, udhaar: false },
      NOW
    );
    const withActivity = buildReminderPlan(
      baseInput({ hasActivityToday: true }),
      { ...DEFAULT_REMINDER_PREFS, bill: false, lowMoney: false, udhaar: false },
      NOW
    );
    assert.equal(withoutActivity.length, 14);
    assert.equal(withActivity.length, 13);
    assert.equal(withActivity[0].fireAt.getDate(), 10);
  });

  it("produces nothing when all switches are off", () => {
    const plan = buildReminderPlan(
      baseInput({
        commitments: [makeCommitment()],
        payouts: [makePayout()],
        peerDebts: [makePeerDebt()],
      }),
      { bill: false, checkin: false, lowMoney: false, udhaar: false, stability: false, checkinTime: "20:00" },
      NOW
    );
    assert.equal(plan.length, 0);
  });

  it("produces non-empty text for every supported language and avoids repeated words in Hindi udhaar", () => {
    const langs: ReminderLang[] = ["en", "hi", "kn", "ta", "te"];
    for (const lang of langs) {
      const c = REMINDER_COPY[lang];
      assert.ok(c.billTitle.trim().length > 0);
      assert.ok(c.billDueIn2Days("Rent", "₹5,000").trim().length > 0);
      assert.ok(c.billDueToday("Rent", "₹5,000").trim().length > 0);
      assert.ok(c.checkinTitle.trim().length > 0);
      assert.ok(c.checkinBody.trim().length > 0);
      assert.ok(c.lowMoneyTitle.trim().length > 0);
      assert.ok(c.lowMoneyBody("15 Dec").trim().length > 0);
      assert.ok(c.lowMoneyNoPayoutBody.trim().length > 0);
      assert.ok(c.udhaarTitle.trim().length > 0);
      assert.ok(c.udhaarBody(c.someone, "₹500").trim().length > 0);
      assert.ok(c.payoutTitle.trim().length > 0);
      assert.ok(c.payoutBody("Swiggy", "₹2,500").trim().length > 0);
    }

    const hiFallback = REMINDER_COPY.hi.udhaarBody(REMINDER_COPY.hi.someone, "₹500");
    assert.ok(!hiFallback.includes("ने ने"), `Repeated 'ने' in Hindi udhaar: ${hiFallback}`);
  });

  it("maps planned reminders to inexact native notifications (isExactNotification: false)", () => {
    const plan = buildReminderPlan(
      baseInput({ commitments: [makeCommitment({ due_date: "2026-12-15" })] }),
      { ...DEFAULT_REMINDER_PREFS, checkin: false, lowMoney: false, udhaar: false },
      NOW
    );
    assert.ok(plan.length > 0);
    for (const r of plan) {
      const native = toNativeNotification(r);
      assert.equal(native.isExactNotification, false);
      assert.equal(native.schedule.allowWhileIdle, false);
      assert.equal(native.schedule.at, r.fireAt);
      assert.equal(native.channelId, "flova-reminders");
      assert.equal(native.extra.route, r.route);
    }
  });
});
