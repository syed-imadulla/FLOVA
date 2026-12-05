// FLOVA Phase D | Savings pots: purpose, daily set-aside, agent facts, routing, offline answers.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runAgents } from "../../ai/agents/agents";
import { composeFallbackAnswer } from "../../ai/agents/fallbackComposer";
import { checkAnswerNumbers } from "../../ai/agents/numberGuard";
import { routeQuestion } from "../../ai/agents/router";
import type { AgentContext } from "../../ai/agents/types";
import { composeFinancialIntelligence } from "../../app/financialIntelligence";
import { askFlova, withPotAgent } from "../askFlova";
import { potDailyAsidePaise, potKindInText, potKindOf } from "../../wish/pots";
import type { RunwayInput, WishGoal } from "../../types/contracts";

const TODAY = "2027-01-20";

function goal(o: Partial<WishGoal> & Pick<WishGoal, "id" | "title" | "target_amount" | "saved_amount">): WishGoal {
  return {
    user_id: "u1", status: "active", target_date: null, category: null,
    created_at: "2027-01-01T00:00:00Z", updated_at: "2027-01-01T00:00:00Z", ...o,
  };
}

const FEES = goal({ id: "g1", title: "Kids' school fees", target_amount: "6000.00", saved_amount: "1000.00", target_date: "2027-02-09", category: "kids_fees" });
const DIWALI = goal({ id: "g2", title: "Diwali", target_amount: "3000.00", saved_amount: "0.00", target_date: "2027-03-01", category: "festival" });
const EMERGENCY = goal({ id: "g3", title: "Emergency money", target_amount: "10000.00", saved_amount: "2500.00", category: "emergency" });

function makeCtx(goals: WishGoal[]): AgentContext {
  const runwayInput: RunwayInput = {
    profile: { workProfile: "delivery", payoutPattern: "weekly", dailyLivingEstimate: 20000, dailyWorkEstimate: 10000, safeRunwayBuffer: 0, incomeVariability: "variable" },
    latestCheckin: { cash: 800000, bank: 0, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` },
    transactionsSinceCheckin: [],
    payouts: [],
    commitments: [{ id: "c1", title: "School fee", amount: 600000, dueDate: "2027-02-09", kind: "bill" }],
    peerDebts: [],
    debtSettlements: [],
    groupSplits: [],
  };
  const snapshot = composeFinancialIntelligence({ runwayInput, monthTransactions: [], historyTransactions: [], wishGoals: goals, todayISO: TODAY });
  return { snapshot, runwayInput, transactions: [], todayISO: TODAY };
}

describe("Phase D: pot purpose", () => {
  it("uses the stored purpose, or guesses it from the name", () => {
    assert.equal(potKindOf({ title: "Anything", category: "festival" }), "festival");
    assert.equal(potKindOf({ title: "Riya school books", category: "general" }), "kids_fees");
    assert.equal(potKindOf({ title: "ಮಕ್ಕಳ ಶುಲ್ಕ" }), "kids_fees");
    assert.equal(potKindOf({ title: "Hospital" }), "emergency");
    assert.equal(potKindOf({ title: "दिवाली" }), "festival");
    assert.equal(potKindOf({ title: "New phone" }), "general");
  });
  it("finds the purpose in a question in several languages", () => {
    assert.equal(potKindInText("How much for school fees?"), "kids_fees");
    assert.equal(potKindInText("बच्चों की फीस के लिए कितना?"), "kids_fees");
    assert.equal(potKindInText("ಹಬ್ಬಕ್ಕೆ ಎಷ್ಟು ಬೇಕು?"), "festival");
    assert.equal(potKindInText("అత్యవసర డబ్బు ఎంత?"), "emergency");
    assert.equal(potKindInText("How much did I earn?"), null);
  });
});

describe("Phase D: daily set-aside", () => {
  it("splits what is left over the days left, rounded up to the rupee", () => {
    assert.equal(potDailyAsidePaise(500000, 20), 25000, "₹5,000 over 20 days = ₹250");
    assert.equal(potDailyAsidePaise(100000, 3), 33400, "₹1,000 over 3 days = ₹333.33, said as ₹334");
  });
  it("gives nothing when there is no date, nothing left, or the date is today or past", () => {
    assert.equal(potDailyAsidePaise(500000, null), null);
    assert.equal(potDailyAsidePaise(0, 10), null);
    assert.equal(potDailyAsidePaise(500000, 0), null);
    assert.equal(potDailyAsidePaise(500000, -3), null);
  });
});

describe("Phase D: the Savings agent knows each pot", () => {
  const facts = runAgents(["savings"], makeCtx([EMERGENCY, DIWALI, FEES])).flatMap((r) => r.facts);
  const get = (id: string) => facts.find((f) => f.id === id);

  it("lists pots with a date first, nearest first", () => {
    assert.equal(get("save.goal1.name")?.text, "Kids' school fees");
    assert.equal(get("save.goal2.name")?.text, "Diwali");
    assert.equal(get("save.goal3.name")?.text, "Emergency money");
  });
  it("says what is saved, what is left, the date and how much a day", () => {
    assert.equal(get("save.goal1.saved")?.paise, 100000);
    assert.equal(get("save.goal1.left")?.paise, 500000);
    assert.equal(get("save.goal1.by")?.date, "2027-02-09");
    assert.equal(get("save.goal1.days_left")?.value, 20);
    assert.equal(get("save.goal1.daily_aside")?.paise, 25000);
    assert.equal(get("save.goal1.purpose")?.text, "Kids' school fees");
  });
  it("an emergency pot with no date has no daily amount", () => {
    assert.equal(get("save.goal3.daily_aside"), undefined);
    assert.equal(get("save.goal3.by"), undefined);
    assert.equal(get("save.goal3.left")?.paise, 750000);
  });
  it("adds a daily total when more than one pot has a date", () => {
    // Diwali: ₹3,000 over 40 days = ₹75. Fees: ₹250. Total ₹325.
    assert.equal(get("save.goal2.daily_aside")?.paise, 7500);
    assert.equal(get("save.goals.daily_total")?.paise, 32500);
  });
  it("never counts a pot as money in hand", () => {
    assert.ok(facts.filter((f) => f.id.startsWith("save.goal")).every((f) => !/cash|bank|in hand/i.test(f.label)));
  });
});

describe("Phase D: questions about pots", () => {
  it("routes pot and festival questions to savings", () => {
    assert.equal(routeQuestion("How are my pots?")[0], "savings");
    assert.ok(routeQuestion("How much do I need for Diwali?").includes("savings"));
    assert.ok(routeQuestion("ಹಬ್ಬಕ್ಕೆ ಎಷ್ಟು ಬೇಕು?").includes("savings"));
  });
  it("adds savings to a fee question only when a fees pot exists", () => {
    const q = "When is my school fee due?";
    assert.deepEqual(routeQuestion(q), ["future"]);
    assert.deepEqual(withPotAgent(["future"], q, makeCtx([FEES])), ["future", "savings"]);
    assert.deepEqual(withPotAgent(["future"], q, makeCtx([DIWALI])), ["future"]);
    assert.deepEqual(withPotAgent(["future"], q, makeCtx([])), ["future"]);
  });
});

describe("Phase D: offline answers about pots", () => {
  const ctx = makeCtx([EMERGENCY, DIWALI, FEES]);
  const answer = (q: string) => composeFallbackAnswer(q, runAgents(["savings"], ctx));

  it("answers about the pot the question names", () => {
    const a = answer("How much do I have for school fees?");
    assert.match(a, /Kids' school fees/);
    assert.match(a, /₹1,000 saved/);
    assert.match(a, /₹5,000 more by 9 Feb/);
    assert.match(a, /Keep ₹250 aside each day/);
    assert.doesNotMatch(a, /Diwali/);
  });
  it("answers an emergency pot without inventing a date", () => {
    const a = answer("How much emergency money do I have?");
    assert.match(a, /Emergency money/);
    assert.match(a, /₹2,500 saved and need ₹7,500 more\./);
    assert.doesNotMatch(a, /each day/);
  });
  it("gives the daily total for all pots", () => {
    assert.match(answer("How much should I put in my pots each day?"), /For all your pots, keep ₹325 aside each day/);
  });
  it("a full pot is not asked for more money", () => {
    const done = goal({ id: "g9", title: "Festival", target_amount: "2000.00", saved_amount: "2000.00", target_date: "2027-02-01", category: "festival" });
    const ready = composeFallbackAnswer("How much for the festival?", runAgents(["savings"], makeCtx([done])));
    assert.doesNotMatch(ready, /need/);
  });
  it("every number in the offline answer comes from a fact", () => {
    for (const q of ["How much do I have for school fees?", "How much should I put in my pots each day?"]) {
      const reports = runAgents(["savings"], ctx);
      const a = composeFallbackAnswer(q, reports);
      assert.ok(checkAnswerNumbers(a, reports.flatMap((r) => r.facts), q).ok, a);
    }
  });
});

describe("Phase D: ask-flova sends pot facts and checks the AI's numbers", () => {
  it("lets the AI say the daily amount, and blocks an invented one", async () => {
    const ctx = makeCtx([FEES]);
    let sent: { facts: Array<{ id: string; rupees?: number }> } | null = null;
    const ok = await askFlova(
      { question: "How much should I keep for school fees each day?", language: "en", ctx },
      { invoke: async (body) => { sent = body as typeof sent; return { data: { answer: "Keep ₹250 aside each day for Kids' school fees." }, error: null }; } }
    );
    assert.equal(ok.source, "ai");
    assert.equal(sent!.facts.find((f) => f.id === "save.goal1.daily_aside")?.rupees, 250);

    const bad = await askFlova(
      { question: "How much should I keep for school fees each day?", language: "en", ctx },
      { invoke: async () => ({ data: { answer: "Keep ₹400 aside each day." }, error: null }) }
    );
    assert.equal(bad.source, "offline");
    assert.equal(bad.fallbackReason, "invented_number");
  });
});
