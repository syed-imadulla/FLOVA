// FLOVA Phase A | Ask-anything agents: router, agents, number checker, ask-flova client.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runAgents } from "../../ai/agents/agents";
import { checkAnswerNumbers, extractNumbers } from "../../ai/agents/numberGuard";
import { computePeriodTotals } from "../../ai/agents/periodTotals";
import { OVERVIEW_AGENTS, routeQuestion } from "../../ai/agents/router";
import type { AgentContext, AgentId } from "../../ai/agents/types";
import { composeFinancialIntelligence } from "../../app/financialIntelligence";
import { askFlova } from "../askFlova";
import type { RunwayInput, Transaction, WishGoal } from "../../types/contracts";

const TODAY = "2026-12-01";

function makeRunwayInput(): RunwayInput {
  return {
    profile: {
      workProfile: "delivery",
      payoutPattern: "weekly",
      dailyLivingEstimate: 20000,
      dailyWorkEstimate: 10000,
      safeRunwayBuffer: 100000,
      incomeVariability: "variable",
    },
    latestCheckin: { cash: 250000, bank: 250000, notMine: 0, checkedAt: `${TODAY}T08:00:00Z` },
    transactionsSinceCheckin: [],
    payouts: [
      { id: "pay-1", kind: "platform_payout", expected: 200000, received: 0, expectedDate: "2026-12-05", status: "scheduled" },
    ],
    commitments: [
      { id: "c1", title: "Electricity", amount: 80000, dueDate: "2026-12-04", kind: "bill" },
      { id: "c2", title: "School fee", amount: 450000, dueDate: "2026-12-19", kind: "bill" },
    ],
    peerDebts: [
      {
        id: "d1", personId: "p1", personName: "Ravi", direction: "you_owe",
        totalAmountPaise: 150000, remainingAmountPaise: 150000, status: "active",
        dueDate: "2026-12-06", createdAt: "2026-11-20T10:00:00Z",
      },
    ],
    debtSettlements: [],
    groupSplits: [],
  };
}

function tx(o: Partial<Transaction> & { id: string; type: "income" | "expense"; amount: string; transaction_date: string }): Transaction {
  return {
    user_id: "u1",
    category: o.type === "income" ? "delivery_earnings" : "fuel",
    description: null,
    expense_type: o.type === "expense" ? "work" : null,
    inflow_category: o.type === "income" ? "earned" : null,
    payment_method: "upi",
    ownership: "mine",
    payout_id: null,
    source: "manual",
    created_at: `${o.transaction_date}T10:00:00Z`,
    updated_at: `${o.transaction_date}T10:00:00Z`,
    ...o,
  };
}

const TXS: Transaction[] = [
  tx({ id: "t1", type: "income", amount: "900", transaction_date: TODAY }),
  tx({ id: "t2", type: "expense", amount: "150", transaction_date: TODAY, category: "fuel", expense_type: "work" }),
  tx({ id: "t3", type: "expense", amount: "120", transaction_date: TODAY, category: "food", expense_type: "living" }),
  tx({ id: "t4", type: "income", amount: "2000", transaction_date: TODAY, ownership: "not_mine", inflow_category: null }), // COD: not the user's
  tx({ id: "t5", type: "income", amount: "1100", transaction_date: "2026-11-28" }),
  tx({ id: "t6", type: "income", amount: "3000", transaction_date: "2026-11-27", inflow_category: "family_support", category: "family" }),
  tx({ id: "t7", type: "expense", amount: "400", transaction_date: "2026-11-27", category: "groceries", expense_type: "living" }),
];

const GOAL: WishGoal = {
  id: "w1", user_id: "u1", title: "Kids fees", target_amount: "5000.00", saved_amount: "1000.00",
  target_date: "2027-01-15", status: "active", created_at: "2026-11-01T10:00:00Z", updated_at: "2026-11-01T10:00:00Z",
};

function makeCtx(): AgentContext {
  const runwayInput = makeRunwayInput();
  const snapshot = composeFinancialIntelligence({
    runwayInput,
    monthTransactions: TXS.filter((t) => t.transaction_date >= "2026-12-01"),
    historyTransactions: TXS,
    wishGoals: [GOAL],
    todayISO: TODAY,
  });
  return { snapshot, runwayInput, transactions: TXS, todayISO: TODAY };
}

const BANNED = /\b(runway|liquidity|safe-to-spend|receivables?|liabilit(y|ies)|custodial|allocation)\b/i;

const QUESTIONS: Array<[string, AgentId[]]> = [
  ["How much did I earn today?", ["money_flow"]],
  ["How much did I spend today?", ["money_flow"]],
  ["Where did my money go this week?", ["money_flow"]],
  ["How much did I keep this month?", ["money_flow"]],
  ["What did I spend most on?", ["money_flow"]],
  ["What bills are coming?", ["future"]],
  ["When is my school fee due?", ["future"]],
  ["Will I have enough money next week?", ["future"]],
  ["Will I run short this month?", ["future"]],
  ["Is any payout pending?", ["future"]],
  ["How much can I spend today?", ["savings"]],
  ["How much should I save today?", ["savings", "future"]],
  ["How can I save for my kids' fees?", ["savings", "future"]],
  ["What are my savings?", ["savings"]],
  ["Can I afford a ₹500 repair?", ["savings"]],
  ["How much do I have in cash and bank?", ["savings"]],
  ["Who do I owe money to?", ["debt_people"]],
  ["How much do others owe me?", ["debt_people"]],
  ["How much loan do I have?", ["debt_people"]],
  ["How am I doing?", OVERVIEW_AGENTS],
  ["Did I record anything today?", ["capture"]],
  ["आज कितनी कमाई हुई?", ["money_flow"]],
  ["इस हफ्ते खर्च कितना हुआ?", ["money_flow"]],
  ["बच्चों की फीस के लिए कैसे बचाऊं?", ["savings", "future"]],
  ["मुझे कितना उधार देना है?", ["debt_people"]],
  ["ಇವತ್ತು ಎಷ್ಟು ಖರ್ಚು ಆಯಿತು?", ["money_flow"]],
  ["ಮುಂದಿನ ತಿಂಗಳು ಬಾಡಿಗೆ ಕಟ್ಟಲು ಸಾಕಾಗುತ್ತಾ?", ["future"]],
  ["ನನ್ನ ಉಳಿತಾಯ ಎಷ್ಟು?", ["savings"]],
  ["ఈరోజు సంపాదన ఎంత?", ["money_flow"]],
  ["எனக்கு எவ்வளவு கடன் இருக்கிறது?", ["debt_people"]],
];

const failingInvoke = async () => ({ data: null, error: new Error("offline") });

describe("Phase A: period totals", () => {
  it("splits today's money and leaves out money that is not the user's", () => {
    const t = computePeriodTotals(TXS, "today", TODAY);
    assert.equal(t.earnedPaise, 90000);
    assert.equal(t.workSpentPaise, 15000);
    assert.equal(t.homeSpentPaise, 12000);
    assert.equal(t.keptPaise, 63000);
    assert.equal(t.entryCount, 3, "COD collection is excluded");
  });

  it("keeps family money apart from work earnings", () => {
    const w = computePeriodTotals(TXS, "week", TODAY);
    assert.equal(w.earnedPaise, 200000);
    assert.equal(w.otherInPaise, 300000);
    assert.equal(w.byCategory[0].category, "groceries");
  });
});

describe("Phase A: router (30 questions, 5 languages)", () => {
  assert.equal(QUESTIONS.length, 30);
  for (const [q, expected] of QUESTIONS) {
    it(`routes "${q}"`, () => {
      const got = routeQuestion(q);
      for (const a of expected) assert.ok(got.includes(a), `${q} → expected ${a}, got ${got.join(",")}`);
    });
  }
});

describe("Phase A: agents", () => {
  it("marks expected and owed money as not in hand", () => {
    const facts = runAgents(["future", "debt_people"], makeCtx()).flatMap((r) => r.facts);
    assert.equal(facts.find((f) => f.id === "future.expected_in")?.notInHand, true);
    assert.equal(facts.find((f) => f.id === "debt.owed_to_you")?.notInHand, true);
  });

  it("lists the school fee 18 days ahead, not only the next 7 days", () => {
    const facts = runAgents(["future"], makeCtx()).flatMap((r) => r.facts);
    const names = facts.filter((f) => /^future\.next\d\.name$/.test(f.id)).map((f) => f.text);
    assert.ok(names.includes("School fee"), names.join(","));
    const days = facts.filter((f) => /days_left$/.test(f.id)).map((f) => f.value);
    assert.ok(days.includes(18));
  });

  it("names the person the user owes", () => {
    const facts = runAgents(["debt_people"], makeCtx()).flatMap((r) => r.facts);
    assert.equal(facts.find((f) => f.id === "debt.you_owe")?.paise, 150000);
    assert.ok(facts.some((f) => f.kind === "text" && f.text === "Ravi"));
  });

  it("reports what is missing instead of inventing numbers", () => {
    const reports = runAgents(OVERVIEW_AGENTS, { snapshot: null, runwayInput: null, transactions: null, todayISO: TODAY });
    assert.ok(reports.every((r) => r.facts.every((f) => f.kind !== "money")));
    assert.ok(reports.some((r) => r.missing.length > 0));
  });
});

describe("Phase A: number checker", () => {
  it("reads Indian grouping and Indic digits", () => {
    assert.deepEqual(extractNumbers("₹1,20,000 and ₹1,500.50"), [120000, 1500.5]);
    assert.deepEqual(extractNumbers("೫೦೦ ರೂಪಾಯಿ"), [500]);
  });

  it("a rupee amount must match a money fact, not a percent or a count", async () => {
    const facts = [
      { id: "p", agent: "money_flow" as const, label: "Work cost share", kind: "percent" as const, value: 50 },
      { id: "m", agent: "money_flow" as const, label: "Earned today", kind: "money" as const, paise: 50000 },
    ];
    assert.equal(checkAnswerNumbers("Work costs took 50% of earnings.", facts, "q").ok, true);
    assert.deepEqual(checkAnswerNumbers("Keep ₹50 aside.", facts, "q").unknown, [50]);
    assert.deepEqual(checkAnswerNumbers("Keep 50 rupees aside.", facts, "q").unknown, [50]);
    assert.equal(checkAnswerNumbers("You earned ₹500.", facts, "q").ok, true);
    assert.equal(checkAnswerNumbers("ನೀವು ₹೫೦೦ ಗಳಿಸಿದ್ದೀರಿ.", facts, "q").ok, true);
  });

  it("allows fact numbers, dates and the user's own numbers; blocks the rest", async () => {
    const res = await askFlova({ question: "Can I afford a ₹500 repair?", language: "en", ctx: makeCtx() }, { invoke: failingInvoke });
    assert.equal(checkAnswerNumbers("A ₹500 repair is fine.", res.facts, "Can I afford a ₹500 repair?").ok, true);
    assert.deepEqual(checkAnswerNumbers("You have ₹9,999.", res.facts, "Can I afford a ₹500 repair?").unknown, [9999]);
  });
});

describe("Phase A: ask-flova client", () => {
  it("uses the AI answer when every number is real", async () => {
    const res = await askFlova(
      { question: "How much did I earn today?", language: "kn", ctx: makeCtx() },
      { invoke: async () => ({ data: { answer: "ಇವತ್ತು ನೀವು ₹900 ಗಳಿಸಿದ್ದೀರಿ. ₹630 ಉಳಿದಿದೆ." }, error: null }) }
    );
    assert.equal(res.source, "ai");
    assert.match(res.answer, /₹900/);
  });

  it("drops an AI answer with an invented number and answers offline", async () => {
    const res = await askFlova(
      { question: "How much did I earn today?", language: "en", ctx: makeCtx() },
      { invoke: async () => ({ data: { answer: "Today you earned ₹9,999." }, error: null }) }
    );
    assert.equal(res.source, "offline");
    assert.equal(res.fallbackReason, "invented_number");
    assert.deepEqual(res.rejectedNumbers, [9999]);
    assert.match(res.answer, /earned ₹900/);
  });

  it("falls back when the AI is slow or down", async () => {
    const slow = await askFlova(
      { question: "What bills are coming?", language: "en", ctx: makeCtx() },
      { invoke: () => new Promise(() => {}), timeoutMs: 20 }
    );
    assert.equal(slow.fallbackReason, "ai_unavailable");
    assert.match(slow.answer, /Electricity/);
    const down = await askFlova({ question: "What bills are coming?", language: "en", ctx: makeCtx() }, { invoke: failingInvoke });
    assert.equal(down.source, "offline");
  });

  it("sends summaries only: labelled facts, no raw transactions", async () => {
    let sent: any = null;
    await askFlova(
      { question: "Where did my money go this week?", language: "hi", ctx: makeCtx() },
      { invoke: async (body) => ((sent = body), { data: { answer: "ok" }, error: null }) }
    );
    assert.deepEqual(Object.keys(sent).sort(), ["facts", "language", "missing", "question"]);
    assert.equal(sent.language, "hi");
    assert.ok(sent.facts.length > 0);
    const json = JSON.stringify(sent);
    assert.ok(!json.includes("transaction_date") && !json.includes("user_id") && !json.includes("payment_method"));
    for (const f of sent.facts) assert.ok(["id", "label", "kind", "rupees", "value", "date", "text", "notInHand"].includes(...(Object.keys(f) as [string])));
  });

  it("answers in the script the user used when the language is Auto, in whole rupees", async () => {
    let sent: any = null;
    const ctx = makeCtx();
    const res = await askFlova(
      { question: "ನನ್ನ ಉಳಿತಾಯ ಎಷ್ಟು?", language: "auto", ctx },
      { invoke: async (body) => ((sent = body), { data: { answer: "ok" }, error: null }) }
    );
    assert.equal(sent.language, "kn");
    assert.equal(res.language, "kn");
    assert.ok(sent.facts.every((f: any) => f.rupees === undefined || Number.isInteger(f.rupees)));
    const { resolveAnswerLanguage } = await import("../askFlova");
    assert.equal(resolveAnswerLanguage("auto", "आज कितना खर्च हुआ?"), "hi");
    assert.equal(resolveAnswerLanguage("auto", "How much?"), "en");
    assert.equal(resolveAnswerLanguage("ta", "How much?"), "ta");
    assert.equal(resolveAnswerLanguage("hinglish", "ನಾನು ಯಾರಿಗೆ ಸಾಲ ಕೊಡಬೇಕು?"), "kn", "the question's script wins over the chip");
    // Phase E3: the Hinglish chip listens in hi-IN, so Hinglish speech arrives in Hindi letters. Answer in Hinglish.
    assert.equal(resolveAnswerLanguage("hinglish", "क्या मैं ₹500 खर्च कर सकता हूँ?"), "hinglish");
    assert.equal(resolveAnswerLanguage("mr", "मी किती कमावले?"), "mr");
    assert.equal(resolveAnswerLanguage("hinglish", "How am I doing?"), "hinglish");
  });

  it("does not call the AI when there is nothing to tell", async () => {
    let called = false;
    const res = await askFlova(
      { question: "How much did I earn today?", language: "en", ctx: { snapshot: null, runwayInput: null, transactions: null, todayISO: TODAY } },
      { invoke: async () => ((called = true), { data: null, error: null }) }
    );
    assert.equal(called, false);
    assert.equal(res.fallbackReason, "no_facts");
    assert.ok(res.answer.length > 0);
  });

  it("answers all 30 questions offline: short, plain, and only real numbers", async () => {
    const ctx = makeCtx();
    for (const [q] of QUESTIONS) {
      const res = await askFlova({ question: q, language: "en", ctx }, { invoke: failingInvoke });
      assert.ok(res.answer.length > 0, q);
      assert.ok(checkAnswerNumbers(res.answer, res.facts, q).ok, `${q} → ${res.answer}`);
      assert.doesNotMatch(res.answer, BANNED, `${q} → ${res.answer}`);
      const sentences = res.answer.split(/(?<=[.!?])\s+/).filter(Boolean);
      assert.ok(sentences.length <= 4, `${q} → ${sentences.length} sentences`);
    }
  });
});

describe("Phase B: which questions use the agents", () => {
  it("sends every fixed answer type to the agents except allocation and advisor follow-ups", async () => {
    const { prefersAgentAnswer } = await import("../askFlova");
    for (const t of ["safe_to_spend", "runway_check", "commitment_check", "debt_overview", "wish_status", "money_flow",
      "overall_health", "low_income_prep", "affordability", "debt_repayment", "upcoming_expenses", "cash_shortage_cause", "general"]) {
      assert.equal(prefersAgentAnswer(t), true, t);
    }
    for (const t of ["money_allocation", "money_allocation_followup", "advisor_briefing", "advisor_followup"]) {
      assert.equal(prefersAgentAnswer(t), false, t);
    }
  });
});
