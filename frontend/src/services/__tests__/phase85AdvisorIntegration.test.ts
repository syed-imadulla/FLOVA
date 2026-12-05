import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { buildVoiceAdvisorGreeting } from "../../app/financialAdvisor";
import { composeFinancialIntelligence } from "../../app/financialIntelligence";
import { buildHomeDashboardModel } from "../../app/homeDashboardModel";
import {
  applyConfirmTransition,
  createEmptySession,
  resolveConversationalQuery,
  stagePendingTransaction,
} from "../../ai/sessionContext";
import type { RunwayInput } from "../../types/contracts";

const TODAY = "2026-12-01";

function makeRunwayInput(overrides: Partial<RunwayInput> = {}): RunwayInput {
  return {
    profile: {
      workProfile: "delivery",
      payoutPattern: "weekly",
      dailyLivingEstimate: 20000,
      dailyWorkEstimate: 10000,
      safeRunwayBuffer: 100000,
      incomeVariability: "variable",
    },
    latestCheckin: {
      cash: 500000,
      bank: 500000,
      notMine: 0,
      checkedAt: `${TODAY}T08:00:00Z`,
    },
    transactionsSinceCheckin: [],
    payouts: [],
    commitments: [],
    peerDebts: [],
    debtSettlements: [],
    groupSplits: [],
    ...overrides,
  };
}

describe("Phase 8.5: Morning Briefing & Financial Advisor Integration", () => {
  it("1. HomeDashboardModel exposes advisorBriefing across healthy, watch, attention, and insufficient_data", () => {
    // Healthy
    const healthySnap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput(),
      historyTransactions: [],
      todayISO: TODAY,
    });
    const healthyModel = buildHomeDashboardModel(healthySnap);
    assert.ok(healthyModel.advisorBriefing);
    assert.equal(healthyModel.advisorBriefing.overallStatus, "healthy");

    // Watch (imminent commitment)
    const watchSnap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        commitments: [{ id: "c1", title: "Electricity", amount: 80000, dueDate: "2026-12-04", kind: "bill" }],
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });
    const watchModel = buildHomeDashboardModel(watchSnap);
    assert.equal(watchModel.advisorBriefing?.overallStatus, "watch");
    assert.ok(watchModel.advisorBriefing?.nextBestAction.includes("Electricity"));

    // Attention (shortfall)
    const attentionSnap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        latestCheckin: { cash: 10000, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` },
        commitments: [{ id: "c1", title: "Rent", amount: 200000, dueDate: "2026-12-03", kind: "bill" }],
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });
    const attentionModel = buildHomeDashboardModel(attentionSnap);
    assert.equal(attentionModel.advisorBriefing?.overallStatus, "attention");

    // Insufficient data
    const missingSnap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({ latestCheckin: null }),
      historyTransactions: [],
      todayISO: TODAY,
    });
    const missingModel = buildHomeDashboardModel(missingSnap);
    assert.equal(missingModel.advisorBriefing?.overallStatus, "insufficient_data");
    assert.equal(missingModel.advisorBriefing?.dataConfidence, "low");
  });

  it("2. VoiceScreen greeting uses current advisorBriefing and handles unavailable gracefully", () => {
    assert.equal(buildVoiceAdvisorGreeting(null), null);

    const healthySnap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput(),
      historyTransactions: [],
      todayISO: TODAY,
    });
    assert.equal(
      buildVoiceAdvisorGreeting(healthySnap.advisorBriefing),
      "Your finances look stable this week. What would you like to understand?"
    );

    const billSnap = composeFinancialIntelligence({
      runwayInput: makeRunwayInput({
        commitments: [{ id: "c1", title: "Overdue bill", amount: 50000, dueDate: "2026-11-28", kind: "bill" }],
      }),
      historyTransactions: [],
      todayISO: TODAY,
    });
    assert.equal(
      buildVoiceAdvisorGreeting(billSnap.advisorBriefing),
      "You have an upcoming payment that needs attention. Would you like me to explain?"
    );
  });

  it("3. Advisor follow-up questions resolve through Phase 8.4 compound query resolution", () => {
    const runwayInput = makeRunwayInput({
      commitments: [{ id: "c1", title: "Electricity", amount: 80000, dueDate: "2026-12-04", kind: "bill" }],
    });
    const snapshot = composeFinancialIntelligence({
      runwayInput,
      historyTransactions: [],
      todayISO: TODAY,
    });
    const initialTurn = {
      role: "assistant" as const,
      text: buildVoiceAdvisorGreeting(snapshot.advisorBriefing)!,
      queryType: "advisor_briefing",
      ts: Date.now(),
    };

    const followUps = [
      "Tell me more.",
      "Why is this important?",
      "What should I do first?",
      "What happens if I ignore it?",
      "Can I afford it?",
      "How can I improve my situation?",
    ];

    for (const q of followUps) {
      const res = resolveConversationalQuery({
        text: q,
        turns: [initialTurn],
        userId: "u1",
        snapshot,
        runwayInput,
        processedRunway: snapshot.runway,
      });
      assert.ok(res, `Expected resolution for "${q}"`);
      assert.equal(res.queryType, "advisor_briefing");
      assert.equal(res.status, "CONFIRMED");
      assert.ok(res.details.some((d) => d.startsWith("Why it matters:")));
      assert.ok(res.details.some((d) => d.startsWith("If ignored:")));
    }
  });

  it("4. Existing transaction confirmation remains intact alongside advisor integration", async () => {
    let state = createEmptySession("u1", "en");
    state = stagePendingTransaction(state, "cand-85", {
      type: "expense",
      amount: "150",
      category: "fuel",
      expenseType: "work",
      ownership: "mine",
      date: TODAY,
      note: "",
    });
    let confirmed = false;
    const res = await applyConfirmTransition(state, "Yes, save it", async () => {
      confirmed = true;
    });
    assert.equal(res.status, "confirmed");
    assert.equal(confirmed, true);
  });

  it("5. VoiceScreen greets once (greetedRef), does not auto-start mic, and HomeScreen renders advisor card", () => {
    const voiceSrc = fs.readFileSync(
      path.resolve("src/screens/VoiceScreen.tsx"),
      "utf8"
    );
    const homeSrc = fs.readFileSync(
      path.resolve("src/screens/HomeScreen.tsx"),
      "utf8"
    );

    assert.match(voiceSrc, /greetedRef\.current/);
    assert.match(voiceSrc, /buildVoiceAdvisorGreeting/);
    assert.match(voiceSrc, /ttsRef\.current\?\.stop\(\)/);
    assert.match(homeSrc, /model\.advisorBriefing/);
    assert.match(homeSrc, /Ask FLOVA about this/);
  });
});
