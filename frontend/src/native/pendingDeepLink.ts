/**
 * A deep link (e.g. a home screen widget tap) that arrives while the app is still starting can be
 * overtaken by the sign-in redirect to Home. Keep it briefly so that redirect can go there instead.
 * Reading it has no side effect (safe during render); it is cleared once its screen is reached.
 */
const MAX_AGE_MS = 20_000;
let pending: { route: string; at: number } | null = null;

export function setPendingDeepLink(route: string, now: number = Date.now()): void {
  pending = { route, at: now };
}

/** The waiting route, or null when there is none or it is too old. */
export function peekPendingDeepLink(now: number = Date.now()): string | null {
  if (!pending || now - pending.at > MAX_AGE_MS) return null;
  return pending.route;
}

/** Clear the waiting route once the app is showing the screen it points to. */
export function settlePendingDeepLink(pathname: string): void {
  if (pending && pending.route.split("?")[0] === pathname) pending = null;
}
