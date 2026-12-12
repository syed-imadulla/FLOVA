// Phone test finding: Home said "You can spend ₹181 today" while Ask FLOVA answered
// "How much can I spend today?" with ₹363 (the whole amount until money comes).
// Ask FLOVA must lead with the same daily number Home shows.
import test from "node:test";
import assert from "node:assert/strict";
import { resolveConversationalQuery } from "../../ai/sessionContext";
import { composeFinancialIntelligence } from "../../app/financialIntelligence";
import { formatINR } from "../../lib/money";
import type { RunwayInput } from "../../types/contracts";

const TODAY = "2026-11-28";

function setup() {
  const runwayInput: RunwayInput = {
    profile: {
      workProfile: "delivery",
      dailyLivingEstimate: 30000,
      dailyWorkEstimate: 15000,
      safeRunwayBuffer: 0,
      payoutPattern: "weekly",
      handlesCod: false,
    },
    latestCheckin: { cash: 200000, bank: 500000, notMine: 0, checkedAt: "2026-11-28T08:00:00Z" },
    transactionsSinceCheckin: [],
    payouts: [],
    commitments: [],
    peerDebts: [],
    groupSplits: [],
    groupSettlements: [],
  };
  const snapshot = composeFinancialIntelligence({ runwayInput, todayISO: TODAY });
  return { runwayInput, snapshot };
}

const ask = (text: string) => {
  const { runwayInput, snapshot } = setup();
  const r = resolveConversationalQuery({ text, turns: [], userId: "u1", snapshot, runwayInput, processedRunway: snapshot.runway });
  return { r, snapshot };
};

for (const text of ["How much can I spend today?", "What's my Safe-to-Spend?", "How much can I spend?"]) {
  test(`"${text}" leads with Home's daily number`, () => {
    const { r, snapshot } = ask(text);
    const daily = snapshot.dailySpendingAllowancePaise;
    assert.ok(daily !== null && daily > 0, "fixture has a daily number");
    assert.ok(r, "answered");
    const homeFigure = formatINR(Math.floor(daily / 100) * 100);
    assert.ok(r.answer.startsWith(`You can spend ${homeFigure} today.`), r.answer);
  });
}
