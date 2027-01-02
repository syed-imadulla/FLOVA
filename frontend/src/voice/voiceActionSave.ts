// Flova | Saves confirmed voice actions through the same services the screens use.
// Called only after the person says or taps "yes". Each action keeps its client id, so a retry
// returns the row already saved instead of a duplicate where the service supports ids.
import { addCheckin, addCommitment, addMoneyTransfer, addPayout } from "../services/data";
import { createPeerDebt, createPerson, listPeerDebts, listPeople, recordDebtSettlement } from "../services/peerDebts";
import { addWishContribution, createWishGoal } from "../services/wish";
import type { PeerDebt, Person } from "../types/contracts";
import { createLoan } from "../services/loans";
import { loanKishtPaise, type VoiceAction } from "./voiceActions";
import { createExpenseGroup, listExpenseGroups, listGroupExpenses, listGroupMembers, listGroupSplits, recordGroupExpense, settleGroupShares } from "../services/groupExpenses";
import { splitEqual } from "../engine/groupSplitEngine";
import { todayLocalISO } from "../data/dates";
import { groupSharesByPerson } from "../owed/groupShares";

/** Same person when the name matches, or one name is the first word of the other ("Ravi" / "Ravi Kumar"). */
export function findPerson(people: Person[], name: string): Person | null {
  const n = name.trim().toLowerCase();
  if (!n) return null;
  const exact = people.find((p) => p.name.trim().toLowerCase() === n);
  if (exact) return exact;
  const first = n.split(/\s+/)[0];
  const byFirst = people.filter((p) => p.name.trim().toLowerCase().split(/\s+/)[0] === first);
  return byFirst.length === 1 ? byFirst[0] : null;
}

/** The oldest open udhaar with that person in the direction being paid back. */
export function findOpenDebt(debts: PeerDebt[], personId: string, direction: "repayment_in" | "repayment_out"): PeerDebt | null {
  const want = direction === "repayment_in" ? "they_owe" : "you_owe";
  const open = debts
    .filter((d) => d.person_id === personId && d.direction === want && d.remaining_amount_paise > 0 && d.status !== "settled")
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  return open[0] ?? null;
}

async function personFor(name: string, cache: { people: Person[] | null }): Promise<Person> {
  if (!cache.people) cache.people = await listPeople();
  const found = findPerson(cache.people, name);
  if (found) return found;
  const created = await createPerson({ name });
  cache.people = [...cache.people, created];
  return created;
}

/** Saves one action. Throws a plain-language error when it cannot be saved. */
export async function saveVoiceAction(a: VoiceAction, cache: { people: Person[] | null } = { people: null }): Promise<string> {
  switch (a.kind) {
    case "udhaar": {
      if (!a.direction || !a.person || !a.amountPaise) throw new Error("Udhaar needs who, how much, and give or take.");
      const person = await personFor(a.person, cache);
      await createPeerDebt({ id: a.id, personId: person.id, direction: a.direction, totalAmountPaise: a.amountPaise, dueDate: a.dueDate, reason: a.heard.slice(0, 120), moneyMethod: a.method ?? null });
      return a.direction === "they_owe" ? `${person.name} owes you now` : `You owe ${person.name} now`;
    }
    case "repay": {
      if (!a.person || !a.amountPaise) throw new Error("Paying back needs who and how much.");
      if (!cache.people) cache.people = await listPeople();
      const person = findPerson(cache.people, a.person);
      if (!person) throw new Error(`No udhaar with ${a.person} yet.`);
      const debt = findOpenDebt(await listPeerDebts(), person.id, a.direction);
      if (!debt) {
        // No plain udhaar: the money may be for group shares with this person (lunch, travel split).
        const [splits, expenses] = await Promise.all([listGroupSplits(), listGroupExpenses()]);
        const want = a.direction === "repayment_in" ? "they_owe" : "you_owe";
        const share = groupSharesByPerson(splits, expenses, cache.people).find((g) => g.personId === person.id && g.direction === want);
        if (share) {
          const amount = Math.min(a.amountPaise, share.remainingPaise);
          await settleGroupShares(share.splits, { amountPaise: amount, paymentMode: a.method ?? null, notes: a.heard.slice(0, 120) });
          return amount < share.remainingPaise ? `Group shares with ${person.name} updated` : `Group shares with ${person.name} settled`;
        }
        throw new Error(a.direction === "repayment_in" ? `${person.name} does not owe you anything.` : `You do not owe ${person.name} anything.`);
      }
      const amount = Math.min(a.amountPaise, debt.remaining_amount_paise);
      await recordDebtSettlement(debt, { id: a.id, direction: a.direction, amountPaise: amount, notes: a.heard.slice(0, 120), paymentMode: a.method ?? null });
      return amount < a.amountPaise ? `Settled the full ${person.name} udhaar` : `Udhaar with ${person.name} updated`;
    }
    case "split": {
      if (!a.amountPaise || a.people.length === 0 || !a.payer) throw new Error("A split needs the amount, who shared it and who paid.");
      const members: Person[] = [];
      for (const name of a.people) members.push(await personFor(name, cache));
      const ids = [...new Set(members.map((m) => m.id))];
      // Reuse a group with exactly these people; else start one named after them.
      const [groups, allMembers] = await Promise.all([listExpenseGroups(), listGroupMembers()]);
      const want = [...ids].sort().join(",");
      const group =
        groups.find((g) => allMembers.filter((m) => m.group_id === g.id && !m.is_self && m.person_id).map((m) => m.person_id!).sort().join(",") === want) ??
        (await createExpenseGroup({ name: members.map((m) => m.name).join(", ").slice(0, 80), memberPersonIds: ids }));
      const payer = a.payer === "me" ? null : members.find((m) => m.name.toLowerCase() === a.payer!.toLowerCase()) ?? (await personFor(a.payer, cache));
      const shares = splitEqual(a.amountPaise, [{ isSelf: true, personId: null }, ...ids.map((id) => ({ isSelf: false, personId: id }))]);
      const category = /travel|trip|cab|taxi|auto|bus|train|petrol|fuel/i.test(a.title) ? "transport" : /movie|party|tickets?/i.test(a.title) ? "other" : "food";
      await recordGroupExpense({
        groupId: group.id,
        description: a.title,
        totalAmountPaise: a.amountPaise,
        paidBySelf: a.payer === "me",
        paidByPersonId: payer ? payer.id : null,
        expenseDate: todayLocalISO(),
        splitType: "equal",
        shares,
        category,
        note: a.heard.slice(0, 200),
        idempotencyKey: a.id,
      });
      return a.payer === "me" ? `Split saved: ${members.map((m) => m.name).join(", ")} owe you their share` : `Split saved: you owe ${payer!.name} your share`;
    }
    case "saving": {
      if (!a.amountPaise) throw new Error("Saving needs an amount.");
      let goalId = a.goalId;
      if (!goalId) {
        if (!a.goalTitle || !a.newGoalTargetPaise) throw new Error("Saving needs a wish and its amount.");
        const goal = await createWishGoal({ title: a.goalTitle, targetAmountPaise: a.newGoalTargetPaise });
        goalId = goal.id;
      }
      await addWishContribution({ id: a.id, goalId, amountPaise: a.amountPaise, note: "Saved by voice" });
      return "Added to your wish";
    }
    case "wish": {
      if (!a.title || !a.targetPaise) throw new Error("A wish needs a name and an amount.");
      await createWishGoal({ title: a.title, targetAmountPaise: a.targetPaise, targetDate: a.targetDate });
      return "New wish made";
    }
    case "bill": {
      if (!a.amountPaise || !a.dueDate) throw new Error("A bill needs an amount and a due date.");
      await addCommitment({ title: a.title, amount: a.amountPaise, dueDate: a.dueDate, kind: a.billKind, repeat: a.repeat });
      return "Bill added";
    }
    case "payout": {
      if (!a.amountPaise) throw new Error("Coming money needs an amount.");
      await addPayout({ expected: a.amountPaise, source: a.source || undefined, expectedDate: a.expectedDate, kind: a.payoutKind });
      return "Coming money added";
    }
    case "loan": {
      const kisht = loanKishtPaise(a);
      if (!a.lenderName || !a.kishtCount || !kisht || !a.nextDue) throw new Error("A loan needs who gave it, the kisht, how many are left and the next date.");
      const kind = /\b(bank|sbi|hdfc|icici|axis|kotak|idfc|canara|pnb|union|baroda)\b/i.test(a.lenderName)
        ? "bank"
        : /\b(kreditbee|moneyview|navi|app)\b/i.test(a.lenderName)
          ? "app"
          : "finance";
      await createLoan({
        lenderName: a.lenderName,
        lenderKind: kind,
        title: a.title,
        kishtPaise: kisht,
        kishtLeft: a.kishtCount,
        nextDue: a.nextDue,
        kishtEvery: "month",
        principalPaise: a.principalPaise,
        totalKisht: a.principalPaise ? a.kishtCount : null,
        rateBp: a.rateType ? a.rateBp : null,
        rateType: a.rateType,
      });
      return "Loan added";
    }
    case "transfer": {
      if (!a.amountPaise || !a.from || !a.to) throw new Error("A move needs an amount and which way it went.");
      await addMoneyTransfer({ id: a.id, from: a.from, to: a.to, amountPaise: a.amountPaise, source: "voice", note: a.heard.slice(0, 200) });
      return a.to === "cash" ? "Cash taken out saved" : "Cash put in bank saved";
    }
    case "cash": {
      if (a.cashPaise === null && a.bankPaise === null) throw new Error("Cash count needs an amount.");
      await addCheckin({ cash: a.cashPaise ?? 0, bank: a.bankPaise ?? 0, notMine: a.notMinePaise || undefined });
      return "Cash count saved";
    }
  }
}
