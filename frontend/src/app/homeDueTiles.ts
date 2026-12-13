// FLOVA | Which due item each Home tile shows. Bills shows real bills only; repaying udhaar, group
// shares and loan kisht show on "Udhaar & loans". Overdue first, then the soonest.
export interface DueItem {
  id: string;
  source: "commitment" | "peer_debt" | "group_split";
  daysDelta: number | null;
}

function nextOf<T extends DueItem>(items: T[]): T | null {
  const dated = items.filter((it) => it.daysDelta !== null);
  const overdue = dated.filter((it) => (it.daysDelta ?? 0) < 0).sort((a, b) => (a.daysDelta ?? 0) - (b.daysDelta ?? 0));
  if (overdue.length > 0) return overdue[0];
  return dated.filter((it) => (it.daysDelta ?? 0) >= 0).sort((a, b) => (a.daysDelta ?? 0) - (b.daysDelta ?? 0))[0] ?? null;
}

/** The next bill, and the next udhaar / loan kisht to pay. `kishtIds` are bill rows that belong to a loan. */
export function nextDueForTiles<T extends DueItem>(items: T[], kishtIds: ReadonlySet<string>): { bill: T | null; owed: T | null } {
  const isOwed = (it: T) => it.source !== "commitment" || kishtIds.has(it.id);
  return { bill: nextOf(items.filter((it) => !isOwed(it))), owed: nextOf(items.filter(isOwed)) };
}

/** "Late" / "Today" / "2 days". */
export function dueBadge(daysDelta: number | null | undefined): string | undefined {
  if (daysDelta === null || daysDelta === undefined) return undefined;
  return daysDelta < 0 ? "Late" : daysDelta === 0 ? "Today" : daysDelta === 1 ? "1 day" : `${daysDelta} days`;
}
