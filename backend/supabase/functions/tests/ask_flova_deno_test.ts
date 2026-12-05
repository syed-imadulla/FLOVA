import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { answerInLanguage, buildSystemPrompt, buildUserPrompt, parseAskInput, parseModelReply } from "../ask-flova/prompt.ts";

Deno.test("parseAskInput rejects missing question and non-array facts", () => {
  assertEquals(parseAskInput({ facts: [] }), "question is required.");
  assertEquals(parseAskInput({ question: "hi", facts: "x" }), "facts must be an array.");
  assertEquals(parseAskInput(null), "Body must be a JSON object.");
});

Deno.test("parseAskInput drops malformed facts and unknown languages", () => {
  const r = parseAskInput({
    question: "How much did I earn today?",
    language: "xx",
    facts: [
      { id: "a", label: "Earned today", kind: "money", rupees: 850 },
      { id: "b", label: "Bad money", kind: "money", rupees: "lots" },
      { id: "c", label: "Bad date", kind: "date", date: "tomorrow" },
      { id: "d", label: "Bill name", kind: "text", text: "School fee" },
      { id: "e", label: "Unknown kind", kind: "weird", value: 1 },
    ],
  });
  assert(typeof r !== "string");
  assertEquals(r.language, "en");
  assertEquals(r.facts.map((f) => f.id), ["a", "d"]);
});

Deno.test("prompt carries the rules, the language and NOT-in-hand marks", () => {
  const sys = buildSystemPrompt("kn");
  assert(sys.includes("Reply in Kannada"));
  assert(sys.includes("Use ONLY the facts given"));
  assert(sys.includes("Never use words like runway"));
  const input = parseAskInput({
    question: "Will I have enough?",
    language: "kn",
    facts: [{ id: "x", label: "Expected payout", kind: "money", rupees: 1200, notInHand: true }],
    missing: ["No cash check-in yet."],
  });
  assert(typeof input !== "string");
  const user = buildUserPrompt(input);
  assert(user.includes("[x] Expected payout: ₹1200 (NOT in hand yet)"));
  assert(user.includes("No cash check-in yet."));
});

Deno.test("parseModelReply keeps only known fact ids and rejects empty answers", () => {
  const ids = new Set(["a", "b"]);
  const r = parseModelReply('{"answer":"Today you earned ₹850.","used_fact_ids":["a","zzz"]}', ids);
  assertEquals(r, { answer: "Today you earned ₹850.", usedFactIds: ["a"] });
  assertEquals(parseModelReply('{"answer":""}', ids), null);
  assertEquals(parseModelReply("not json", ids), null);
  const wrapped = parseModelReply('Sure! {"answer":"Ok.","used_fact_ids":[]}', ids);
  assertEquals(wrapped?.answer, "Ok.");
});

Deno.test("answerInLanguage checks the script of the requested language", () => {
  assert(answerInLanguage("₹500 ಗಳಿಸಿದ್ದೀರಿ.", "kn"));
  assert(!answerInLanguage("You earned ₹500.", "kn"));
  assert(answerInLanguage("आज ₹500 कमाए।", "hi"));
  assert(answerInLanguage("You earned ₹500.", "en"));
  assert(answerInLanguage("Aaj ₹500 kamaye.", "hinglish"));
});

Deno.test("answerInLanguage rejects an Indian-script answer to an English or Hinglish question", () => {
  assert(!answerInLanguage("₹4,500 का किराया अभी बकाया है।", "en"));
  assert(!answerInLanguage("ಈ ಸಮಯದಲ್ಲಿ ಉಳಿಸಬೇಕಾದ ಹಣ ಇಲ್ಲ.", "en"));
  assert(!answerInLanguage("आज ₹500 कमाए।", "hinglish"));
  // A bill name in its own script inside an English sentence is fine.
  assert(answerInLanguage("Your किराया of ₹3,000 is due on the 5th, so keep ₹100 aside each day.", "en"));
});
