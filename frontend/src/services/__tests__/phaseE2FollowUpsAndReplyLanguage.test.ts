// FLOVA Phase E2 | Follow-up conversations and reply language by voice.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildEffectiveQuestion,
  FOLLOW_UP_WINDOW_MS,
  isFollowUp,
  recentExchanges,
} from "../../ai/agents/followUp";
import { detectPeriod } from "../../ai/agents/fallbackComposer";
import { routeQuestion } from "../../ai/agents/router";
import type { AgentContext } from "../../ai/agents/types";
import type { AssistantTurn } from "../../ai/sessionContext";
import { isConversationEnd, shouldListenAgain } from "../../voice/conversationMode";
import {
  detectReplyLanguageCommand,
  replyLanguageConfirmation,
} from "../../voice/replyLanguage";
import { askFlova, resolveAnswerLanguage } from "../askFlova";

const TODAY = "2027-01-20";

describe("Phase E2: recentExchanges", () => {
  it("pairs user and assistant financial_query turns and expires old ones", () => {
    const turns: AssistantTurn[] = [
      { role: "user", text: "How much did I earn today?", intent: "financial_query", ts: 1000 },
      { role: "assistant", text: "Today you earned ₹900.", intent: "financial_query", ts: 2000 },
      { role: "user", text: "spent 200", intent: "transaction", ts: 3000 },
      { role: "user", text: "What bills are coming?", intent: "financial_query", ts: 4000 },
      { role: "assistant", text: "Rent ₹4,500 is late.", intent: "financial_query", ts: 5000 },
    ];

    assert.deepEqual(recentExchanges(turns, 6000), [
      { question: "How much did I earn today?", answer: "Today you earned ₹900.", ts: 2000 },
      { question: "What bills are coming?", answer: "Rent ₹4,500 is late.", ts: 5000 },
    ]);

    assert.deepEqual(recentExchanges(turns, 2000 + FOLLOW_UP_WINDOW_MS + 1), [
      { question: "What bills are coming?", answer: "Rent ₹4,500 is late.", ts: 5000 },
    ]);
  });

  it("keeps only the last 3 exchanges", () => {
    const turns: AssistantTurn[] = [
      { role: "user", text: "Q1", intent: "financial_query", ts: 100 },
      { role: "assistant", text: "A1", intent: "financial_query", ts: 200 },
      { role: "user", text: "Q2", intent: "financial_query", ts: 300 },
      { role: "assistant", text: "A2", intent: "financial_query", ts: 400 },
      { role: "user", text: "Q3", intent: "financial_query", ts: 500 },
      { role: "assistant", text: "A3", intent: "financial_query", ts: 600 },
      { role: "user", text: "Q4", intent: "financial_query", ts: 700 },
      { role: "assistant", text: "A4", intent: "financial_query", ts: 800 },
    ];
    assert.deepEqual(
      recentExchanges(turns, 1000).map((e) => e.question),
      ["Q2", "Q3", "Q4"]
    );
  });
});

describe("Phase E2: isFollowUp", () => {
  it("recognises follow-ups in English and Indian languages", () => {
    for (const q of [
      "and this week?",
      "why?",
      "what about food?",
      "How much is that bill?",
      "ಮತ್ತೆ ಈ ವಾರ?",
      "और इस हफ्ते?",
      "aur kal?",
    ]) {
      assert.equal(isFollowUp(q), true, q);
    }
  });

  it("rejects full standalone questions, money records, and empty text", () => {
    for (const q of [
      "How much did I earn today?",
      "What bills are coming?",
      "Spent 200 on petrol",
      "Earned 850 today",
      "",
    ]) {
      assert.equal(isFollowUp(q), false, q);
    }
  });
});

describe("Phase E2: buildEffectiveQuestion", () => {
  it("swaps period when follow-up specifies a new period, and keeps topic/period otherwise", () => {
    const earnToday = { question: "How much did I earn today?", answer: "Today you earned ₹900.", ts: 1 };
    const effWeek = buildEffectiveQuestion("and this week?", earnToday);
    assert.equal(detectPeriod(effWeek), "week");
    assert.deepEqual(routeQuestion(effWeek), ["money_flow"]);

    const effSpend = buildEffectiveQuestion("and spending?", earnToday);
    assert.equal(detectPeriod(effSpend), "today");

    const bills = { question: "What bills are coming?", answer: "Rent ₹4,500 is due.", ts: 1 };
    const effWhy = buildEffectiveQuestion("why?", bills);
    assert.equal(routeQuestion(effWhy).includes("future"), true);
  });
});

describe("Phase E2: detectReplyLanguageCommand", () => {
  it("detects set commands in English and native scripts", () => {
    assert.deepEqual(detectReplyLanguageCommand("Reply in Kannada"), {
      kind: "set",
      code: "kn",
      remaining: "",
    });
    assert.equal(detectReplyLanguageCommand("From now on answer in Hindi")?.kind, "set");
    assert.equal((detectReplyLanguageCommand("From now on answer in Hindi") as { code?: string })?.code, "hi");
    assert.deepEqual(detectReplyLanguageCommand("Tell me in Kannada how much I earned today"), {
      kind: "set",
      code: "kn",
      remaining: "how much I earned today",
    });
    assert.equal((detectReplyLanguageCommand("ಕನ್ನಡದಲ್ಲಿ ಹೇಳು") as { code?: string })?.code, "kn");
    assert.equal((detectReplyLanguageCommand("हिंदी में बताओ") as { code?: string })?.code, "hi");
    assert.equal((detectReplyLanguageCommand("తెలుగులో చెప్పు") as { code?: string })?.code, "te");
    assert.equal((detectReplyLanguageCommand("தமிழில் சொல்லு") as { code?: string })?.code, "ta");
    assert.equal((detectReplyLanguageCommand("change language to English") as { code?: string })?.code, "en");
    assert.equal((detectReplyLanguageCommand("english mein batao") as { code?: string })?.code, "en");
  });

  it("detects clear commands and ignores non-commands", () => {
    assert.equal(detectReplyLanguageCommand("Reply in my language")?.kind, "clear");
    assert.equal(detectReplyLanguageCommand("reply in whatever I speak")?.kind, "clear");
    assert.equal(detectReplyLanguageCommand("How much did I spend on English classes?"), null);
    assert.equal(detectReplyLanguageCommand("Kannada"), null);
    assert.equal(detectReplyLanguageCommand("How much did I earn today?"), null);
  });

  it("returns localized confirmation sentences", () => {
    assert.match(replyLanguageConfirmation("kn"), /[\u0C80-\u0CFF]/);
    assert.equal(replyLanguageConfirmation(null), "Okay. I will reply in the language you speak.");
  });
});

describe("Phase E2: conversationMode", () => {
  it("detects end-of-conversation phrases only when whole utterance matches", () => {
    for (const t of ["stop", "That's all.", "ಸಾಕು", "बस", "thank you"]) {
      assert.equal(isConversationEnd(t), true, t);
    }
    for (const t of ["stop the rent reminder", "how much did I earn"]) {
      assert.equal(isConversationEnd(t), false, t);
    }
  });

  it("checks all shouldListenAgain blockers", () => {
    const base = {
      spoken: true,
      keepListening: true,
      played: true,
      hasPendingAction: false,
      voiceMode: true,
      browserSpeech: true,
      visible: true,
      autoListens: 0,
    };
    assert.equal(shouldListenAgain(base), true);
    assert.equal(shouldListenAgain({ ...base, spoken: false }), false);
    assert.equal(shouldListenAgain({ ...base, keepListening: false }), false);
    assert.equal(shouldListenAgain({ ...base, played: false }), false);
    assert.equal(shouldListenAgain({ ...base, hasPendingAction: true }), false);
    assert.equal(shouldListenAgain({ ...base, voiceMode: false }), false);
    assert.equal(shouldListenAgain({ ...base, browserSpeech: false }), false);
    assert.equal(shouldListenAgain({ ...base, visible: false }), false);
    assert.equal(shouldListenAgain({ ...base, autoListens: 10 }), false);
  });
});

describe("Phase E2: resolveAnswerLanguage & askFlova", () => {
  it("prefers explicit replyLanguage over script and chip", () => {
    assert.equal(resolveAnswerLanguage("hinglish", "ನಾನು ಯಾರಿಗೆ ಸಾಲ ಕೊಡಬೇಕು?", "te"), "te");
    assert.equal(resolveAnswerLanguage("auto", "How much?", null), "en");
  });

  const ctx: AgentContext = {
    snapshot: null,
    runwayInput: null,
    transactions: [
      {
        id: "t1",
        user_id: "u1",
        type: "income",
        amount: "900",
        category: "delivery_earnings",
        description: null,
        expense_type: null,
        inflow_category: "earned",
        payment_method: "upi",
        ownership: "mine",
        payout_id: null,
        source: "manual",
        transaction_date: TODAY,
        created_at: `${TODAY}T10:00:00Z`,
        updated_at: `${TODAY}T10:00:00Z`,
      },
    ],
    todayISO: TODAY,
  };

  it("sends history and replyLanguage in request body while routing effective follow-up", async () => {
    let capturedBody: Record<string, unknown> | null = null;
    const res = await askFlova(
      {
        question: "and this week?",
        language: "en",
        ctx,
        history: [{ question: "How much did I earn today?", answer: "Today you earned ₹900.", ts: 1 }],
        replyLanguage: "kn",
      },
      {
        invoke: async (body) => {
          capturedBody = body as Record<string, unknown>;
          return { data: { answer: "ಈ ವಾರ ನೀವು ₹900 ಗಳಿಸಿದ್ದೀರಿ." }, error: null };
        },
      }
    );

    if (!capturedBody) assert.fail("expected invoke body");
    const body: Record<string, unknown> = capturedBody;
    assert.deepEqual(body.history, [
      { question: "How much did I earn today?", answer: "Today you earned ₹900." },
    ]);
    assert.equal(body.language, "kn");
    assert.equal(body.question, "and this week?");
    assert.deepEqual(res.agents, ["money_flow"]);
  });

  it("uses the effective week period for offline follow-up answers", async () => {
    const res = await askFlova(
      {
        question: "and this week?",
        language: "en",
        ctx,
        history: [{ question: "How much did I earn today?", answer: "Today you earned ₹900.", ts: 1 }],
        replyLanguage: "kn",
      },
      {
        invoke: async () => ({ data: null, error: new Error("offline") }),
      }
    );

    assert.equal(res.source, "offline");
    assert.equal(res.answer.startsWith("In the last 7 days"), true, res.answer);
  });
});

describe("Phase E2 review fixes", () => {
  it("every reply-language confirmation is written only in its own script", () => {
    const SCRIPTS: Record<string, RegExp> = {
      hi: /[\u0900-\u097F]/, mr: /[\u0900-\u097F]/, kn: /[\u0C80-\u0CFF]/, te: /[\u0C00-\u0C7F]/,
      ta: /[\u0B80-\u0BFF]/, ml: /[\u0D00-\u0D7F]/, gu: /[\u0A80-\u0AFF]/, pa: /[\u0A00-\u0A7F]/,
    };
    // Letters only: the danda (U+0964/0965) is a full stop shared by several scripts.
    const ANY_INDIC = /[\u0900-\u0963\u0966-\u0D7F]/g;
    for (const [code, own] of Object.entries(SCRIPTS)) {
      const letters = replyLanguageConfirmation(code).match(ANY_INDIC) ?? [];
      assert.ok(letters.length > 0, code);
      assert.ok(letters.every((ch) => own.test(ch)), `${code} has letters from another script`);
    }
    for (const code of ["en", "hinglish"]) assert.doesNotMatch(replyLanguageConfirmation(code), ANY_INDIC);
  });

  it("a first question sends no history field at all", async () => {
    let body: Record<string, unknown> | null = null;
    await askFlova(
      { question: "How much did I earn today?", language: "en", ctx: { snapshot: null, runwayInput: null, transactions: [], todayISO: TODAY } },
      { invoke: async (b) => { body = b as Record<string, unknown>; return { data: { answer: "Today you earned ₹900." }, error: null }; } }
    );
    assert.equal(Object.prototype.hasOwnProperty.call(body!, "history"), false);
  });
});
