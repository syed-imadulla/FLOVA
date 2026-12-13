// Phone test 13 Dec: "Repay उदय ₹50" showed under Bills; ₹50 udhaar saved twice; repaying had no cash
// or bank; "मैं उधर के पैसे सारे खर्च कर दिए" saved a ₹2,000 spend nobody said, with no cash / UPI asked.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { dueBadge, nextDueForTiles } from "../../app/homeDueTiles";
import { amountsSaid } from "../../voice/amountsSaid";
import {
  applyActionAnswer,
  detectVoiceActions,
  findSameUdhaarToday,
  nextActionAsk,
  type SavedUdhaar,
  type VoiceAction,
} from "../../voice/voiceActions";
import { calculatePeerDebtSummary } from "../../engine/peerDebtEngine";

const TODAY = "2026-12-13";
const CTX = { hasActiveGoal: false, activeGoalId: null, activeGoalTitle: null };

describe("Home tiles: Bills shows bills; udhaar and kisht show on Udhaar & loans", () => {
  const items = [
    { id: "d1", source: "peer_debt" as const, daysDelta: 2, title: "Repay उदय" },
    { id: "rent", source: "commitment" as const, daysDelta: 15, title: "Rent" },
    { id: "k1", source: "commitment" as const, daysDelta: 5, title: "Bajaj kisht" },
    { id: "g1", source: "group_split" as const, daysDelta: 9, title: "Goa trip share" },
  ];
  it("splits them and picks the soonest of each", () => {
    const { bill, owed } = nextDueForTiles(items, new Set(["k1"]));
    assert.equal(bill?.id, "rent");
    assert.equal(owed?.id, "d1");
    assert.equal(nextDueForTiles(items.filter((x) => x.id !== "d1"), new Set(["k1"])).owed?.id, "k1");
    assert.equal(nextDueForTiles(items.filter((x) => x.id === "d1"), new Set()).bill, null); // no bills → "No bills soon"
  });
  it("late comes first; badge words", () => {
    const { owed } = nextDueForTiles([...items, { id: "late", source: "peer_debt" as const, daysDelta: -1, title: "Repay Ravi" }], new Set());
    assert.equal(owed?.id, "late");
    assert.deepEqual([dueBadge(-1), dueBadge(0), dueBadge(1), dueBadge(2), dueBadge(null)], ["Late", "Today", "1 day", "2 days", undefined]);
  });
});

describe("The same udhaar said twice is asked about", () => {
  const saved: SavedUdhaar[] = [
    { personName: "उदय", direction: "you_owe", totalAmountPaise: 5000, dueDate: "2026-12-15", createdAt: new Date(2026, 11, 13, 10, 52).toISOString() },
  ];
  const fifty: VoiceAction = { kind: "udhaar", id: "x", direction: "you_owe", person: "उदय", amountPaise: 5000, dueDate: null, heard: "₹50 उधार लिए" };
  it("asks right after the amount; never for a different amount, person or day", () => {
    assert.deepEqual(nextActionAsk([fifty], saved, TODAY), { index: 0, field: "udhaarAgain" });
    assert.notEqual(nextActionAsk([{ ...fifty, amountPaise: 100000 }], saved, TODAY)?.field, "udhaarAgain");
    assert.notEqual(nextActionAsk([{ ...fifty, person: "Ravi" }], saved, TODAY)?.field, "udhaarAgain");
    assert.notEqual(nextActionAsk([fifty], saved, "2026-12-14")?.field, "udhaarAgain");
    assert.notEqual(nextActionAsk([fifty])?.field, "udhaarAgain"); // nothing saved known → no ask
    assert.ok(findSameUdhaarToday(fifty as Extract<VoiceAction, { kind: "udhaar" }>, saved, TODAY));
  });
  it("'no, the same one' drops it; 'yes, a new one' keeps it and asks the rest", () => {
    const same = applyActionAnswer(fifty, "udhaarAgain", "nahi, wahi hai", TODAY)!;
    assert.equal(same.kind === "udhaar" && same.again, "same");
    assert.equal(nextActionAsk([same], saved, TODAY), null);
    const fresh = applyActionAnswer(fifty, "udhaarAgain", "हाँ, नया है", TODAY)!;
    assert.equal(fresh.kind === "udhaar" && fresh.again, "new");
    assert.equal(nextActionAsk([fresh], saved, TODAY)?.field, "udhaarMethod");
    assert.equal(applyActionAnswer(fifty, "udhaarAgain", "hmm", TODAY), null);
  });
});

describe("Paying back asks cash or bank and moves that balance", () => {
  it("asks after the amount; UPI is bank; said in the sentence is not asked again", () => {
    const [a] = detectVoiceActions("I paid Uday back 50", TODAY, CTX).actions;
    assert.equal(a.kind === "repay" && a.person, "Uday");
    assert.equal(a.kind, "repay");
    assert.equal(nextActionAsk([a])?.field, "udhaarMethod");
    const paid = applyActionAnswer(a, "udhaarMethod", "gpay se", TODAY)!;
    assert.equal(paid.kind === "repay" && paid.method, "bank");
    assert.equal(nextActionAsk([paid]), null);
    const [said] = detectVoiceActions("I paid Uday back 50 in cash", TODAY, CTX).actions;
    assert.equal(said.kind === "repay" && said.method, "cash");
  });
  it("the settlement's payment mode moves cash or bank; none stays not marked", () => {
    const sum = calculatePeerDebtSummary({
      peerDebts: [],
      debtSettlements: [
        { id: "s1", debtId: "d", direction: "repayment_out", amountPaise: 5000, settledAt: "2026-12-13T06:00:00Z", createdAt: "2026-12-13T06:00:00Z", paymentMode: "cash" },
        { id: "s2", debtId: "d", direction: "repayment_out", amountPaise: 10000, settledAt: "2026-12-13T06:00:00Z", createdAt: "2026-12-13T06:00:00Z", paymentMode: "upi" },
        { id: "s3", debtId: "d", direction: "repayment_in", amountPaise: 2000, settledAt: "2026-12-13T06:00:00Z", createdAt: "2026-12-13T06:00:00Z" },
      ],
      checkedAt: "2026-12-13T05:00:00Z",
    });
    assert.deepEqual(sum.cashDeltaByMethod, { cashPaise: -5000, bankPaise: -10000, unmarkedPaise: 2000 });
  });
});

describe("Names said in Hindi or as 'paid X back' are read", () => {
  it("reads the person, never a pronoun or 'my friend'", () => {
    const who = (t: string) => {
      const [a] = detectVoiceActions(t, TODAY, CTX).actions;
      return a && (a.kind === "repay" || a.kind === "udhaar") ? [a.kind, a.person] : null;
    };
    assert.deepEqual(who("उदय को 50 वापस दिए"), ["repay", "उदय"]);
    assert.deepEqual(who("मैंने उदय से 500 उधार लिए"), ["udhaar", "उदय"]);
    assert.deepEqual(who("मैंने मेरे दोस्त से ₹50 उधार लिए"), ["udhaar", null]);
    assert.deepEqual(who("gave Ravi back 200"), ["repay", "Ravi"]);
    assert.deepEqual(who("Ravi paid me back 200"), ["repay", "Ravi"]);
  });
});

describe("Voice never uses an amount you did not say", () => {
  it("the phone sentence has no amount", () => {
    assert.equal(amountsSaid("मैं उधर के पैसे सारे खर्च कर दिए").size, 0);
  });
  it("spoken amounts in words still count", () => {
    for (const [t, p] of [
      ["दो हज़ार खर्च किए", 200000],
      ["do hazaar kharch", 200000],
      ["ಐನೂರು ಖರ್ಚು", 50000],
      ["१२०० खर्च", 120000],
      ["डेढ़ सौ का खाना", 15000],
      ["ढाई हजार किराया", 250000],
      ["2k spent", 200000],
    ] as const) assert.ok(amountsSaid(t).has(p), t);
  });
});
