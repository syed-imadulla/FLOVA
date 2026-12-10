// Paths for the Udhaar & loans hub. The old /money ("Lend & borrow") screen now lives at /people.

/** Where an old /money?… link goes now. Keeps ?mode=, ?personId= and ?settle= deep links working. */
export function hubPathFromLegacyMoney(search: string): string {
  return `/people${search}`;
}
