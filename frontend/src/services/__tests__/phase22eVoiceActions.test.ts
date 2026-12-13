import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  applyActionAnswer,
  detectVoiceActions,
  nextActionAsk,
  readPersonName,
  type VoiceAction,
} from "../../voice/voiceActions";
import { findOpenDebt, findPerson } from "../../voice/voiceActionSave";
import type { PeerDebt, Person } from "../../types/contracts";

const TODAY = "2026-12-08";
const NO_GOAL = { hasActiveGoal: false, activeGoalId: null, activeGoalTitle: null };

function strip(actions: VoiceAction[]) {
  return actions.map((a) => {
    const { id: _id, heard: _heard, ...rest } = a as VoiceAction & { id: string; heard: string };
    return rest;
  });
}

describe("Phase 22e: every feature by voice", () => {
  it("reads udhaar in plain words, both directions", () => {
    assert.deepEqual(strip(detectVoiceActions("I owe 500 to my friend Ravi", TODAY, NO_GOAL).actions), [
      { kind: "udhaar", direction: "you_owe", person: "Ravi", amountPaise: 50000, dueDate: null, method: null },
    ]);
    assert.deepEqual(strip(detectVoiceActions("Ravi owes me 1000", TODAY, NO_GOAL).actions), [
      { kind: "udhaar", direction: "they_owe", person: "Ravi", amountPaise: 100000, dueDate: null, method: null },
    ]);
    assert.equal(detectVoiceActions("I lent 300 to Suresh", TODAY, NO_GOAL).actions[0].kind, "udhaar");
    assert.equal(detectVoiceActions("Ravi ko 500 dene hain", TODAY, NO_GOAL).actions[0].kind, "udhaar");
  });

  it("reads paying back as an update to udhaar, not income or spending", () => {
    const [a] = detectVoiceActions("Ravi paid me back 200", TODAY, NO_GOAL).actions;
    assert.equal(a.kind, "repay");
    assert.equal(a.kind === "repay" && a.direction, "repayment_in");
    assert.equal(a.kind === "repay" && a.person, "Ravi");
  });

  it("keeps a saving from a mixed sentence and reports its amount so it is not also spending", () => {
    const r = detectVoiceActions("I earn 500 rupees, I saved 200 rupees and spent 300 rupees", TODAY, NO_GOAL);
    assert.equal(r.actions.length, 1);
    assert.equal(r.actions[0].kind, "saving");
    assert.deepEqual(r.usedAmounts, [20000]);
  });

  it("reads a new wish and a new bill", () => {
    const [w] = detectVoiceActions("I want to buy a phone for 8000", TODAY, NO_GOAL).actions;
    assert.equal(w.kind === "wish" && w.title, "Phone");
    assert.equal(w.kind === "wish" && w.targetPaise, 800000);
    const [b] = detectVoiceActions("rent 4000 due on 5th every month", TODAY, NO_GOAL).actions;
    assert.equal(b.kind, "bill");
    assert.equal(b.kind === "bill" && b.dueDate, "2027-01-05");
  });

  it("asks only for what is missing, one thing at a time, and never guesses", () => {
    const [a] = detectVoiceActions("I gave 500 loan", TODAY, NO_GOAL).actions;
    assert.deepEqual(nextActionAsk([a]), { index: 0, field: "person" });
    assert.equal(applyActionAnswer(a, "person", "yes", TODAY), null);
    const named = applyActionAnswer(a, "person", "my friend Ravi", TODAY)!;
    assert.equal(named.kind === "udhaar" && named.person, "Ravi");
    // Then cash or bank (so the right balance moves), then when it comes back; "no date" ends the questions.
    assert.deepEqual(nextActionAsk([named]), { index: 0, field: "udhaarMethod" });
    const paid = applyActionAnswer(named, "udhaarMethod", "UPI", TODAY)!;
    assert.equal(paid.kind === "udhaar" && paid.method, "bank");
    assert.deepEqual(nextActionAsk([paid]), { index: 0, field: "payBackDate" });
    assert.equal(nextActionAsk([applyActionAnswer(paid, "payBackDate", "no date", TODAY)!]), null);

    const [loan] = detectVoiceActions("there is a loan of 700", TODAY, NO_GOAL).actions;
    assert.deepEqual(nextActionAsk([loan]), { index: 0, field: "direction" });
    const took = applyActionAnswer(loan, "direction", "I took it", TODAY)!;
    assert.equal(took.kind === "udhaar" && took.direction, "you_owe");
  });

  it("a saving with no wish yet asks what it is for and how much is needed", () => {
    const [s] = detectVoiceActions("I saved 200", TODAY, NO_GOAL).actions;
    assert.deepEqual(nextActionAsk([s]), { index: 0, field: "goalTitle" });
    const titled = applyActionAnswer(s, "goalTitle", "a new phone", TODAY)!;
    assert.deepEqual(nextActionAsk([titled]), { index: 0, field: "goalTarget" });
    const done = applyActionAnswer(titled, "goalTarget", "8000", TODAY)!;
    assert.equal(nextActionAsk([done]), null);
  });

  it("finds the right person and the oldest open udhaar to pay back", () => {
    const people = [{ id: "p1", name: "Ravi Kumar" }, { id: "p2", name: "Suresh" }] as Person[];
    assert.equal(findPerson(people, "ravi")?.id, "p1");
    assert.equal(findPerson(people, "Anil"), null);
    const debts = [
      { id: "d2", person_id: "p1", direction: "they_owe", remaining_amount_paise: 5000, status: "active", created_at: "2026-12-05T00:00:00Z" },
      { id: "d1", person_id: "p1", direction: "they_owe", remaining_amount_paise: 3000, status: "active", created_at: "2026-12-01T00:00:00Z" },
      { id: "d3", person_id: "p1", direction: "you_owe", remaining_amount_paise: 9000, status: "active", created_at: "2026-11-01T00:00:00Z" },
    ] as PeerDebt[];
    assert.equal(findOpenDebt(debts, "p1", "repayment_in")?.id, "d1");
    assert.equal(findOpenDebt(debts, "p1", "repayment_out")?.id, "d3");
    assert.equal(findOpenDebt(debts, "p2", "repayment_in"), null);
  });

  it("reads names from short replies", () => {
    assert.equal(readPersonName("Ravi"), "Ravi");
    assert.equal(readPersonName("to my friend ravi kumar"), "Ravi Kumar");
    assert.equal(readPersonName("500"), null);
  });
});

describe("Phase 22e: bills said in everyday words", () => {
  it("reads 'water bill to pay of 500 by this week end' as a bill due this Sunday", () => {
    const [b] = detectVoiceActions("I have water bill to pay of 500 rupees by this week end", TODAY, NO_GOAL).actions;
    assert.equal(b.kind, "bill");
    assert.equal(b.kind === "bill" && b.title, "Water bill");
    assert.equal(b.kind === "bill" && b.amountPaise, 50000);
    assert.equal(b.kind === "bill" && b.dueDate, "2026-12-13");
  });
  it("names a bill the list does not know, and asks the date when none is said", () => {
    const [b] = detectVoiceActions("cable bill 300 to pay", TODAY, NO_GOAL).actions;
    assert.equal(b.kind === "bill" && b.title, "Cable bill");
    assert.deepEqual(nextActionAsk([b]), { index: 0, field: "dueDate" });
  });
});

describe("Phase 22f: bills in the words people actually use", () => {
  const bill = (s: string) => {
    const r = detectVoiceActions(s, TODAY, NO_GOAL).actions.filter((a) => a.kind === "bill");
    return r[0] as Extract<VoiceAction, { kind: "bill" }> | undefined;
  };
  it("reads the two sentences from the phone as bills", () => {
    assert.equal(bill("I have upcoming bill of Rs 500 to my moms race recharge")?.amountPaise, 50000);
    assert.equal(bill("I have upcoming bill of phone recharge Rs 200")?.title, "Mobile recharge");
  });
  it("reads dates said in plain words", () => {
    assert.equal(bill("electricity bill 1200 next week")?.dueDate, "2026-12-15");
    assert.equal(bill("bill of 700 coming on friday")?.dueDate, "2026-12-11");
    assert.equal(bill("pay gas cylinder 900 tomorrow")?.dueDate, "2026-12-09");
    assert.equal(bill("EMI 2500 on 5th")?.dueDate, "2027-01-05");
    assert.equal(bill("milk bill 600 at the end of month")?.dueDate, "2026-12-31");
    assert.equal(bill("current bill 800 has to be paid by friday")?.title, "Electricity bill");
  });
  it("a bill with no date still becomes a bill and asks when", () => {
    const b = bill("I have a bill of 1500")!;
    assert.deepEqual(nextActionAsk([b]), { index: 0, field: "dueDate" });
    assert.equal((applyActionAnswer(b, "dueDate", "15th", TODAY) as typeof b).dueDate, "2026-12-15");
    assert.equal((applyActionAnswer(b, "dueDate", "on friday", TODAY) as typeof b).dueDate, "2026-12-11");
  });
  it("keeps a bill inside a longer sentence, and paid bills stay spending", () => {
    const r = detectVoiceActions("Earned 1200, petrol 200, rent 3000 is due on the 5th", TODAY, NO_GOAL);
    assert.equal(r.actions.length, 1);
    assert.equal(r.actions[0].kind, "bill");
    assert.deepEqual(r.usedAmounts, [300000]);
    assert.equal(bill("I paid electricity bill 1200"), undefined);
    assert.equal(bill("spent 200 on recharge"), undefined);
  });
});

describe("Phase 22f: due date replies", () => {
  it("reads spoken due-date answers", () => {
    const [b] = detectVoiceActions("I have EMI of 900 to pay", TODAY, NO_GOAL).actions;
    const due = (r: string) => (applyActionAnswer(b, "dueDate", r, TODAY) as Extract<VoiceAction, { kind: "bill" }> | null)?.dueDate;
    assert.equal(due("the MI due is our Friday of this month"), "2026-12-11");
    assert.equal(due("20th of this month"), "2026-12-20");
    assert.equal(due("day after tomorrow"), "2026-12-10");
    assert.equal(due("this month end"), "2026-12-31");
    assert.equal(due("next Monday"), "2026-12-14");
  });
});

describe("Phase 22g: every feature asks its follow-ups, then confirms", () => {
  function talk(first: string, replies: string[]): VoiceAction[] {
    let acts = detectVoiceActions(first, TODAY, NO_GOAL).actions;
    for (const r of replies) {
      const ask = nextActionAsk(acts);
      assert.ok(ask, `asked nothing before "${r}"`);
      const u = applyActionAnswer(acts[ask.index], ask.field, r, TODAY);
      assert.ok(u, `"${r}" did not answer ${ask.field}`);
      acts = acts.map((a, i) => (i === ask.index ? u : a));
    }
    assert.equal(nextActionAsk(acts), null, "still asking after the last reply");
    return acts;
  }
  it("bill: amount, due date, every month", () => {
    const [b] = talk("I have an upcoming electricity bill", ["1200", "on the 20th", "yes"]);
    assert.deepEqual(b.kind === "bill" && [b.amountPaise, b.dueDate, b.repeat], [120000, "2026-12-20", { unit: "month", every: 1 }]);
    const [once] = talk("upcoming bill for my mom's recharge", ["500", "15th", "only once"]);
    assert.equal(once.kind === "bill" && once.repeat, null);
  });
  it("wish: cost and by when, or no date", () => {
    const [w] = talk("I want to buy a phone", ["15000", "in 3 months"]);
    assert.deepEqual(w.kind === "wish" && [w.targetPaise, w.targetDate], [1500000, "2027-03-08"]);
    talk("I want to save for a bike", ["60000", "no date"]);
  });
  it("udhaar and paying back: how much and when it comes back", () => {
    const [u] = talk("I lent money to Ravi", ["2000", "cash", "next week"]);
    assert.deepEqual(u.kind === "udhaar" && [u.amountPaise, u.method, u.dueDate], [200000, "cash", "2026-12-15"]);
    talk("I gave loan", ["Anil", "1000", "from bank", "in 2 weeks"]);
    talk("Ravi paid me back", ["300", "UPI"]);
  });
  it("saving with no wish yet: how much, for what, total", () => {
    const [s] = talk("I saved some money", ["200", "school fees", "15000"]);
    assert.deepEqual(s.kind === "saving" && [s.amountPaise, s.goalTitle, s.newGoalTargetPaise], [20000, "School fees", 1500000]);
  });
  it("a 'no, in 3 months' reply is a date, not a skip", () => {
    const [w] = talk("I want to buy a phone for 8000", ["no, in 3 months"]);
    assert.equal(w.kind === "wish" && w.targetDate, "2027-03-08");
  });
});
