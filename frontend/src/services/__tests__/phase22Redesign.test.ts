import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { buildWeekChart } from "../../app/weekChartModel";
import { L } from "../../ui/labels";
import type { ActivityItem } from "../../types/contracts.ts";

const SRC = path.resolve(import.meta.dirname, "../..");

function tx(
  id: string,
  date: string,
  type: "income" | "expense",
  amountPaise: number,
  extra: Partial<ActivityItem> = {}
): ActivityItem {
  return {
    id,
    kind: "transaction",
    type,
    timestamp: `${date}T10:00:00Z`,
    date,
    title: extra.category || type,
    category: extra.category || (type === "income" ? "delivery_earnings" : "food"),
    ownership: "mine",
    amountPaise,
    ...extra,
  };
}

describe("Phase 22: buildWeekChart", () => {
  // 2026-12-06 is a Sunday; 2026-11-30 (Mon) .. 2026-12-06 (Sun)
  const sundayToday = "2026-12-06";

  it("returns 7 zero bars, null bestIndex, and empty sentence for empty items", () => {
    const res = buildWeekChart([], sundayToday, "week");
    assert.equal(res.bars.length, 7);
    assert.equal(res.bestIndex, null);
    assert.equal(res.earnedPaise, 0);
    assert.equal(res.spentPaise, 0);
    assert.equal(res.keptPaise, 0);
    assert.equal(res.sentence, "No money in yet this week.");
    assert.deepEqual(res.topCategories, []);
  });

  it("identifies best day (Saturday) and single zero day (Sunday) with exact integer totals", () => {
    const items: ActivityItem[] = [
      tx("1", "2026-11-30", "income", 90000),  // Mon
      tx("2", "2026-12-01", "income", 120000), // Tue
      tx("3", "2026-12-02", "income", 60000),  // Wed
      tx("4", "2026-12-03", "income", 110000), // Thu
      tx("5", "2026-12-04", "income", 80000),  // Fri
      tx("6", "2026-12-05", "income", 185000), // Sat (highest)
      tx("7", "2026-12-04", "expense", 40000, { category: "fuel" }),
      tx("8", "2026-12-06", "expense", 37000, { category: "food" }), // Sun: expense only, 0 income
    ];

    const res = buildWeekChart(items, sundayToday, "week");
    assert.equal(res.bestIndex, 5); // Saturday
    assert.ok(res.sentence.includes("Saturday"));
    assert.ok(res.sentence.includes("Sunday"));
    assert.equal(res.earnedPaise, 645000);
    assert.equal(res.spentPaise, 77000);
    assert.equal(res.keptPaise, res.earnedPaise - res.spentPaise);
    assert.equal(res.zeroDays.length, 1); // Sun only

    for (const b of res.bars) {
      assert.ok(Number.isInteger(b.inPaise));
      assert.ok(Number.isInteger(b.outPaise));
    }
    assert.ok(Number.isInteger(res.earnedPaise));
    assert.ok(Number.isInteger(res.spentPaise));
    assert.ok(Number.isInteger(res.keptPaise));
  });

  it("ignores not_mine income, check-ins, and expected payouts", () => {
    const items: ActivityItem[] = [
      tx("1", "2026-12-05", "income", 100000),
      tx("2", "2026-12-05", "income", 500000, { ownership: "not_mine" }),
      {
        id: "3",
        kind: "expected_payout",
        type: "expected_payout",
        timestamp: "2026-12-05T12:00:00Z",
        date: "2026-12-05",
        title: "Swiggy payout",
        amountPaise: 300000,
      },
      {
        id: "4",
        kind: "checkin",
        type: "checkin",
        timestamp: "2026-12-05T13:00:00Z",
        date: "2026-12-05",
        title: "Check-in",
        amountPaise: 99900,
      },
    ];
    const res = buildWeekChart(items, sundayToday, "week");
    assert.equal(res.earnedPaise, 100000);
    assert.equal(res.spentPaise, 0);
  });

  it("builds 4 bars for month range across 28 days and caps topCategories at 4 sorted descending", () => {
    const items: ActivityItem[] = [
      tx("1", "2026-11-10", "income", 200000), // W1
      tx("2", "2026-11-20", "income", 300000), // W2
      tx("3", "2026-11-28", "income", 150000), // W3
      tx("4", "2026-12-05", "income", 400000), // W4
      tx("e1", "2026-12-01", "expense", 10000, { category: "food" }),
      tx("e2", "2026-12-02", "expense", 50000, { category: "fuel" }),
      tx("e3", "2026-12-03", "expense", 30000, { category: "rent" }),
      tx("e4", "2026-12-04", "expense", 20000, { category: "phone" }),
      tx("e5", "2026-12-05", "expense", 5000, { category: "other" }),
    ];
    const res = buildWeekChart(items, sundayToday, "month");
    assert.equal(res.bars.length, 4);
    assert.deepEqual(res.bars.map((b) => b.label), ["W1", "W2", "W3", "W4"]);
    assert.equal(res.earnedPaise, 1050000);
    assert.equal(res.topCategories.length, 4);
    assert.deepEqual(
      res.topCategories.map((c) => c.category),
      ["fuel", "rent", "phone", "food"]
    );
  });

  it("does not count gifts or family support as earned income", () => {
    const res = buildWeekChart(
      [
        tx("e1", "2026-12-05", "income", 50000),
        tx("l1", "2026-12-05", "income", 200000, { inflowCategory: "family_support" }),
        tx("x1", "2026-12-05", "income", 30000, { inflowCategory: null }),
      ],
      sundayToday,
      "week"
    );
    assert.equal(res.earnedPaise, 80000);
  });
});

describe("Phase 22: Source and label checks", () => {
  it("AppLayout.tsx contains all 5 routes and Speak to FLOVA", () => {
    const src = fs.readFileSync(path.join(SRC, "app/AppLayout.tsx"), "utf8");
    for (const needle of ["/app", "/activity", "/voice", "/insights", "/more", "Speak to FLOVA"]) {
      assert.ok(src.includes(needle), `AppLayout.tsx missing ${needle}`);
    }
  });

  it("Every route in MoreScreen.tsx and HomeScreen.tsx tiles matches a path in App.tsx", () => {
    const appSrc = fs.readFileSync(path.join(SRC, "App.tsx"), "utf8");
    const appPaths = new Set([...appSrc.matchAll(/path="([^"]+)"/g)].map((m) => m[1]));

    const moreSrc = fs.readFileSync(path.join(SRC, "screens/MoreScreen.tsx"), "utf8");
    const moreTargets = [...moreSrc.matchAll(/to:\s*"([^"]+)"/g)].map((m) => m[1]);
    assert.ok(moreTargets.length > 0, "Expected route targets in MoreScreen.tsx");
    for (const t of moreTargets) {
      const base = t.split("?")[0];
      assert.ok(appPaths.has(base), `MoreScreen target ${base} not found in App.tsx`);
    }

    const homeSrc = fs.readFileSync(path.join(SRC, "screens/HomeScreen.tsx"), "utf8");
    const tileSection = homeSrc.slice(homeSrc.indexOf("Useful for you"), homeSrc.indexOf("FLOVA tip"));
    const homeTargets = [...tileSection.matchAll(/to="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(homeTargets.length >= 4, "Expected 4 BigTile targets in HomeScreen.tsx");
    for (const t of homeTargets) {
      const base = t.split("?")[0];
      assert.ok(appPaths.has(base), `HomeScreen tile target ${base} not found in App.tsx`);
    }
  });

  it("HomeScreen.tsx does not contain Safe-to-Spend outside More details", () => {
    const homeSrc = fs.readFileSync(path.join(SRC, "screens/HomeScreen.tsx"), "utf8");
    const stsIdx = homeSrc.indexOf("Safe-to-Spend");
    if (stsIdx !== -1) {
      const moreIdx = homeSrc.indexOf("More details");
      assert.ok(moreIdx !== -1 && stsIdx > moreIdx, "Safe-to-Spend appeared before More details");
    }
  });

  it("ui/labels.ts has a non-empty hi string for every key", () => {
    for (const [k, v] of Object.entries(L)) {
      assert.ok(typeof v.hi === "string" && v.hi.trim().length > 0, `Label ${k} missing hi`);
    }
  });
});

describe("Phase 22b: cleanup after device review", () => {
  const read = (rel: string) => fs.readFileSync(path.join(SRC, rel), "utf8");

  it("Home has no More details section and no check-in screen link", () => {
    const home = read("screens/HomeScreen.tsx");
    assert.doesNotMatch(home, /More details/);
    assert.doesNotMatch(home, /to="\/checkin"/);
  });

  it("Insights shows only the new overview (no old Runway/Month/Insights tabs)", () => {
    const ins = read("screens/InsightsScreen.tsx");
    assert.doesNotMatch(ins, /More insights/);
    assert.doesNotMatch(ins, /MonthView/);
  });

  it("Activity keeps balance check-ins out of the list and filters", () => {
    const act = read("screens/ActivityScreen.tsx");
    assert.match(act, /if \(it\.kind === "checkin"\) return false;/);
    assert.doesNotMatch(act, /"Check-ins"/);
  });

  it("the add/review page opens as a bottom sheet with the nav hidden", () => {
    const layout = read("app/AppLayout.tsx");
    assert.match(layout, /const isSheet = pathname === "\/add"/);
    assert.match(layout, /animate-sheetUp/);
    assert.match(layout, /hidden=\{keyboardOpen \|\| isSheet\}/);
  });

  it("voice review sheet still saves only through the explicit confirm transition", () => {
    const voice = read("screens/VoiceScreen.tsx");
    assert.match(voice, /aria-label="Is this right\?"/);
    assert.match(voice, /applyConfirmTransition\(sessionState, "Yes, save it\.", confirmCandidateTransaction\)/);
    assert.match(voice, /applyCancelTransition\(sessionState, "Cancel"\)/);
    assert.doesNotMatch(voice, /SUGGESTED_PROMPTS/);
  });
});

describe("Phase 22c: one review sheet for one or many voice entries", () => {
  const voice = fs.readFileSync(path.join(SRC, "screens/VoiceScreen.tsx"), "utf8");

  it("several entries stay on the voice screen instead of jumping to /add", () => {
    assert.doesNotMatch(voice, /navigate\("\/add", \{ state \}\)/);
    assert.match(voice, /asking: nextBatchAsk\(b\.items, knownMoney\(\), b\.actions\),\s+actionAsk: nextActionAsk\(b\.actions, savedUdhaar\(\), todayLocalISO\(\)\)/);
    // A second sentence adds to the open sheet instead of replacing it.
    assert.match(voice, /items: \[\.\.\.cur\.items, \.\.\.items\], actions: \[\.\.\.cur\.actions, \.\.\.actions\]/);
  });

  it("a waiting batch saves only on an explicit confirm and drops on discard or a no", () => {
    assert.match(voice, /if \(isDiscardCommand\(command\) \|\| \(!cur\.asking && !cur\.actionAsk && !isNewStatement && hasNegation\(command\)\)\)/);
    assert.match(voice, /if \(isConfirmCommand\(command\) \|\| isBareYes\(command\)\) \{\s*const ok = await saveBatch\(\);/);
    // A recorded (non-browser-speech) reply reaches the open sheet too.
    assert.match(voice, /if \(batchRef\.current && said && \(await handleBatchReply\(said, spoken\)\)\) return;/);
    // "Yes" cannot save while a follow-up question is still open.
    assert.match(voice, /disabled=\{busy \|\| Boolean\(batch\?\.asking\) \|\| Boolean\(batch\?\.actionAsk\)\}/);
  });

  it("batch save keeps each candidate's stable id and never guesses a missing detail", () => {
    assert.match(voice, /id: c\.id \|\| c\.candidate_id \|\| crypto\.randomUUID\(\)/);
    assert.match(voice, /One entry needs a detail/);
    assert.match(voice, /await confirmCandidateTransaction\(\{\s*\.\.\.c,/);
  });

  it("the review sheet has its own mic so the user can answer by voice", () => {
    assert.match(voice, /aria-label=\{listening \? "Stop listening" : "Answer by voice"\}/);
  });
});

import { needsCategory, nextBatchAsk, readExpenseType, type FollowUpCandidate } from "../../voice/batchFollowUp";

describe("Phase 22d: voice follow-up questions before saving", () => {
  it("asks what an expense was for when it has no purpose", () => {
    assert.equal(needsCategory({ type: "expense", category: "other", description: "spent" }), true);
    assert.equal(needsCategory({ type: "expense", category: "" }), true);
    assert.equal(needsCategory({ type: "expense", category: "fuel" }), false);
    assert.equal(needsCategory({ type: "expense", category: "other", description: "chai" }), false);
    assert.equal(needsCategory({ type: "income", category: "other" }), false);
  });

  it("asks one entry at a time: purpose first, then home or work", () => {
    // Source and cash/UPI are said here, so only purpose and home/work are left to ask
    // (those two later questions are covered in voicePaymentSource.test.ts).
    const items: FollowUpCandidate[] = [
      { type: "income", amountPaise: 50000, category: "earnings", inflowCategory: "earned", paymentMethod: "upi" },
      { type: "expense", amountPaise: 15000, category: "other", description: "spent", paymentMethod: "cash" },
      { type: "expense", amountPaise: 30000, category: "fuel", paymentMethod: "upi" },
    ];
    assert.deepEqual(nextBatchAsk(items), { index: 1, field: "category" });
    items[1] = { ...items[1], category: "food", description: "Food" };
    assert.deepEqual(nextBatchAsk(items), { index: 1, field: "expenseType" });
    items[1] = { ...items[1], expenseType: "living" };
    assert.deepEqual(nextBatchAsk(items), { index: 2, field: "expenseType" });
    items[2] = { ...items[2], expenseType: "work" };
    assert.equal(nextBatchAsk(items), null);
  });

  it("never asks about money that is not the user's, or an entry with no amount", () => {
    assert.equal(nextBatchAsk([{ type: "expense", amountPaise: 1000, category: "fuel", ownership: "not_mine" }]), null);
    assert.equal(nextBatchAsk([{ type: "expense", amountPaise: 0, category: "" }]), null);
  });

  it("reads home or work from a short reply, and nothing from a bare yes", () => {
    assert.equal(readExpenseType("home"), "living");
    assert.equal(readExpenseType("for work"), "work");
    assert.equal(readExpenseType("घर"), "living");
    assert.equal(readExpenseType("yes"), null);
  });
});
