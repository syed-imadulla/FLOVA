// Open group shares, one row per person: what you owe someone who paid for the group (you_owe; the
// person is that expense's payer) and what someone owes you for paying (they_owe; the person is on
// the share). Udhaar shows these rows with one "Paid back" / "Got it back" button each.
import type { GroupExpense, GroupExpenseSplit, Paise, Person } from "../types/contracts";

export interface PersonGroupShare {
  personId: string;
  personName: string;
  direction: "you_owe" | "they_owe";
  remainingPaise: Paise;
  splits: GroupExpenseSplit[];
}

export function groupSharesByPerson(
  splits: GroupExpenseSplit[],
  expenses: GroupExpense[],
  people: Person[]
): PersonGroupShare[] {
  const payerByExpense = new Map<string, string | null>();
  for (const e of expenses) payerByExpense.set(e.id, e.paid_by_self ? null : e.paid_by_person_id);
  const nameById = new Map(people.map((p) => [p.id, p.name]));
  const rows = new Map<string, PersonGroupShare>();
  for (const sp of splits) {
    if (sp.remaining_amount_paise <= 0) continue;
    if (sp.status !== "active" && sp.status !== "partially_settled") continue;
    const direction = sp.direction;
    if (direction !== "you_owe" && direction !== "they_owe") continue;
    const personId = direction === "you_owe" ? payerByExpense.get(sp.group_expense_id) ?? null : sp.person_id;
    if (!personId) continue;
    const key = `${direction}:${personId}`;
    const row: PersonGroupShare = rows.get(key) ?? {
      personId,
      personName: nameById.get(personId) ?? "Someone",
      direction,
      remainingPaise: 0,
      splits: [],
    };
    row.remainingPaise += sp.remaining_amount_paise;
    row.splits.push(sp);
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => b.remainingPaise - a.remainingPaise || a.personName.localeCompare(b.personName));
}
