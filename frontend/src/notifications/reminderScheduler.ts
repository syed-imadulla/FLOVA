// =====================================================================
// FLOVA | Local reminder scheduler (Android native only)
// Loads data on-device, plans 14 days via reminderPlan.ts, and schedules
// via @capacitor/local-notifications. Does nothing on the website.
// =====================================================================

import { App as CapacitorApp } from "@capacitor/app";
import { LocalNotifications } from "@capacitor/local-notifications";
import { IS_NATIVE_APP } from "../native/platform";
import { getMyProfile, listCommitments, listPayouts, listTransactions, loadRunwayInput } from "../services/data";
import { listDebtSettlements, listPeerDebts } from "../services/peerDebts";
import { listWishGoals } from "../services/wish";
import { addDays } from "../engine/runway";
import {
  buildReminderPlan,
  clampCheckinTime,
  DEFAULT_REMINDER_PREFS,
  localDateISO,
  toNativeNotification,
  type LowMoneyState,
  type ReminderPeerDebt,
  type ReminderPrefs,
  type ReminderType,
} from "./reminderPlan";

export const REMINDER_PREFS_KEY = "flova.reminders.v1";
const LAST_LOW_MONEY_KEY = "flova.reminders.lastLowMoney.v1";
const BILL_PROMPTED_KEY = "flova.reminders.billPrompted.v1";
const CHANNEL_ID = "flova-reminders";

let channelReady = false;
let refreshInFlight: Promise<void> | null = null;
let refreshQueued = false;

export function loadReminderPrefs(): ReminderPrefs {
  if (typeof localStorage === "undefined") return { ...DEFAULT_REMINDER_PREFS };
  try {
    const raw = localStorage.getItem(REMINDER_PREFS_KEY);
    if (!raw) return { ...DEFAULT_REMINDER_PREFS };
    const parsed = JSON.parse(raw) as Partial<ReminderPrefs>;
    return {
      bill: typeof parsed.bill === "boolean" ? parsed.bill : DEFAULT_REMINDER_PREFS.bill,
      checkin: typeof parsed.checkin === "boolean" ? parsed.checkin : DEFAULT_REMINDER_PREFS.checkin,
      lowMoney: typeof parsed.lowMoney === "boolean" ? parsed.lowMoney : DEFAULT_REMINDER_PREFS.lowMoney,
      udhaar: typeof parsed.udhaar === "boolean" ? parsed.udhaar : DEFAULT_REMINDER_PREFS.udhaar,
      // Added later: stored prefs without the key read as on.
      owe: typeof parsed.owe === "boolean" ? parsed.owe : DEFAULT_REMINDER_PREFS.owe,
      stability: typeof parsed.stability === "boolean" ? parsed.stability : DEFAULT_REMINDER_PREFS.stability,
      checkinTime:
        typeof parsed.checkinTime === "string" && /^\d{1,2}:\d{2}$/.test(parsed.checkinTime)
          ? clampCheckinTime(parsed.checkinTime)
          : DEFAULT_REMINDER_PREFS.checkinTime,
    };
  } catch {
    return { ...DEFAULT_REMINDER_PREFS };
  }
}

export function saveReminderPrefs(prefs: ReminderPrefs): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(
      REMINDER_PREFS_KEY,
      JSON.stringify({ ...prefs, checkinTime: clampCheckinTime(prefs.checkinTime) })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function hasAskedBillReminderPrompt(): boolean {
  if (typeof localStorage === "undefined") return true;
  try {
    return localStorage.getItem(BILL_PROMPTED_KEY) === "1";
  } catch {
    return true;
  }
}

export function markAskedBillReminderPrompt(): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(BILL_PROMPTED_KEY, "1");
  } catch {
    // Ignore
  }
}

function getLastLowMoney(): LowMoneyState | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(LAST_LOW_MONEY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LowMoneyState>;
    if (typeof parsed.date === "string" && typeof parsed.fireAt === "string") {
      return { date: parsed.date, fireAt: parsed.fireAt };
    }
    return null;
  } catch {
    return null;
  }
}

function setLastLowMoney(state: LowMoneyState | null): void {
  if (typeof localStorage === "undefined") return;
  try {
    if (!state) localStorage.removeItem(LAST_LOW_MONEY_KEY);
    else localStorage.setItem(LAST_LOW_MONEY_KEY, JSON.stringify(state));
  } catch {
    // Ignore
  }
}

async function ensureChannel(): Promise<void> {
  if (!IS_NATIVE_APP || channelReady) return;
  try {
    await LocalNotifications.createChannel({
      id: CHANNEL_ID,
      name: "FLOVA reminders",
      description: "Bill due dates, evening check-in, low cash heads-up, expected money and money to give back",
      importance: 3, // Default importance: no heads-up spam
      visibility: 0, // VISIBILITY_PRIVATE: hide amounts on lock screen
    });
    channelReady = true;
  } catch {
    // Channel creation can fail on older Android versions (<8) where channels don't exist
  }
}

export async function checkReminderPermission(): Promise<"granted" | "denied" | "prompt"> {
  if (!IS_NATIVE_APP) return "denied";
  try {
    const res = await LocalNotifications.checkPermissions();
    if (res.display === "granted") return "granted";
    if (res.display === "denied") return "denied";
    return "prompt";
  } catch {
    return "denied";
  }
}

export async function requestReminderPermission(): Promise<"granted" | "denied" | "prompt"> {
  if (!IS_NATIVE_APP) return "denied";
  try {
    const current = await LocalNotifications.checkPermissions();
    if (current.display === "granted") return "granted";
    const res = await LocalNotifications.requestPermissions();
    if (res.display === "granted") return "granted";
    if (res.display === "denied") return "denied";
    return "prompt";
  } catch {
    return "denied";
  }
}

export async function cancelAllReminders(): Promise<void> {
  if (!IS_NATIVE_APP) return;
  try {
    const { notifications } = await LocalNotifications.getPending();
    if (notifications.length > 0) {
      await LocalNotifications.cancel({ notifications: notifications.map((n) => ({ id: n.id })) });
    }
  } catch {
    // Best-effort cleanup
  }
}

export async function cancelRemindersOfType(type: ReminderType): Promise<void> {
  if (!IS_NATIVE_APP) return;
  try {
    const { notifications } = await LocalNotifications.getPending();
    const matching = notifications.filter((n) => (n.extra as { type?: string } | undefined)?.type === type);
    if (matching.length > 0) {
      await LocalNotifications.cancel({ notifications: matching.map((n) => ({ id: n.id })) });
    }
  } catch {
    // Best-effort cleanup
  }
}

export async function cancelTodaysCheckinNudge(): Promise<void> {
  if (!IS_NATIVE_APP) return;
  try {
    const todayISO = localDateISO(new Date());
    const { notifications } = await LocalNotifications.getPending();
    const todaysCheckins = notifications.filter((n) => {
      const extra = n.extra as { type?: string; fireDate?: string } | undefined;
      return extra?.type === "checkin" && extra?.fireDate === todayISO;
    });
    if (todaysCheckins.length > 0) {
      await LocalNotifications.cancel({ notifications: todaysCheckins.map((n) => ({ id: n.id })) });
    }
  } catch {
    // Best-effort
  }
}

async function runRefreshReminders(): Promise<void> {
  if (!IS_NATIVE_APP) return;
  try {
    const perm = await checkReminderPermission();
    if (perm !== "granted") return;

    await ensureChannel();
    const prefs = loadReminderPrefs();

    if (!prefs.bill && !prefs.checkin && !prefs.lowMoney && !prefs.udhaar && !prefs.owe && !prefs.stability) {
      await cancelAllReminders();
      return;
    }

    const now = new Date();
    const todayISO = localDateISO(now);
    const stabilityFrom = addDays(todayISO, -63);

    const [profile, runwayInput, commitments, payouts, rawDebts, stabilityTxs, wishGoals, debtSettlements] =
      await Promise.all([
        getMyProfile().catch(() => null),
        loadRunwayInput(),
        listCommitments("upcoming"),
        listPayouts(),
        listPeerDebts().catch(() => []),
        prefs.stability ? listTransactions({ from: stabilityFrom, to: todayISO, limit: 1000 }).catch(() => []) : Promise.resolve([]),
        prefs.stability ? listWishGoals().catch(() => []) : Promise.resolve([]),
        prefs.stability ? listDebtSettlements().catch(() => []) : Promise.resolve([]),
      ]);

    if (!profile) return;

    const checkinToday =
      !!runwayInput.latestCheckin &&
      localDateISO(new Date(runwayInput.latestCheckin.checkedAt)) === todayISO;

    let hasTxToday = runwayInput.transactionsSinceCheckin.some((t) => t.date === todayISO);
    if (!hasTxToday && !checkinToday) {
      const todaysTxs = await listTransactions({ from: todayISO, to: todayISO }).catch(() => []);
      hasTxToday = todaysTxs.length > 0;
    }

    const nameByDebtId = new Map<string, string>();
    for (const d of runwayInput.peerDebts ?? []) {
      if (d.personName) nameByDebtId.set(d.id, d.personName);
    }
    const peerDebts: ReminderPeerDebt[] = rawDebts.map((d) => ({
      ...d,
      personName: nameByDebtId.get(d.id),
    }));

    const creditorNamesById: Record<string, string> = {};
    for (const d of runwayInput.peerDebts ?? []) {
      if (d.personId && d.personName) creditorNamesById[d.personId] = d.personName;
    }

    const lastLowMoney = getLastLowMoney();
    const plan = buildReminderPlan(
      {
        language: profile.preferred_language,
        runwayInput,
        commitments,
        payouts,
        peerDebts,
        hasActivityToday: checkinToday || hasTxToday,
        lastLowMoney,
        stabilityContext: prefs.stability
          ? {
              transactions: stabilityTxs,
              wishGoals,
              debtSettlements,
              creditorNamesById,
            }
          : null,
      },
      prefs,
      now
    );

    await cancelAllReminders();

    const lowMoneyItem = plan.find((r) => r.type === "low_money");
    if (lowMoneyItem) {
      setLastLowMoney({
        date: localDateISO(lowMoneyItem.fireAt),
        fireAt: lowMoneyItem.fireAt.toISOString(),
      });
    } else if (lastLowMoney && new Date(lastLowMoney.fireAt).getTime() > now.getTime()) {
      // Shortfall cleared before the pending warning fired: drop it
      setLastLowMoney(null);
    }

    if (plan.length === 0) return;

    await LocalNotifications.schedule({
      notifications: plan.map((r) => toNativeNotification(r, CHANNEL_ID)),
    });
  } catch {
    // Never crash UI on reminder refresh failure (e.g. offline or signed out)
  }
}

export function refreshReminders(): Promise<void> {
  if (!IS_NATIVE_APP) return Promise.resolve();
  if (refreshInFlight) {
    refreshQueued = true;
    return refreshInFlight;
  }
  const runLoop = async () => {
    do {
      refreshQueued = false;
      await runRefreshReminders();
    } while (refreshQueued);
  };
  refreshInFlight = runLoop().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

/**
 * Where tapping a reminder goes. An `owe` reminder opens the person page
 * (`/people/:personId`), falling back to the people list if no person is known.
 */
export function reminderTapRoute(extra: unknown): string | null {
  const e = (extra ?? {}) as { route?: unknown; type?: unknown };
  const route = typeof e.route === "string" && e.route.startsWith("/") ? e.route : null;
  if (e.type === "owe") {
    return route && route.startsWith("/people/") ? route : "/people";
  }
  return route;
}

/**
 * Registers native listeners for app start, foreground resume, and notification taps.
 * Returns a cleanup function. Does nothing on the web.
 */
export function registerReminderListeners(onNavigate: (route: string) => void): () => void {
  if (!IS_NATIVE_APP) return () => {};

  void refreshReminders();

  const appStateHandle = CapacitorApp.addListener("appStateChange", ({ isActive }) => {
    if (isActive) {
      void refreshReminders();
    }
  });

  const tapHandle = LocalNotifications.addListener("localNotificationActionPerformed", (action) => {
    const route = reminderTapRoute(action.notification.extra);
    if (route) onNavigate(route);
  });

  return () => {
    void appStateHandle.then((h) => h.remove());
    void tapHandle.then((h) => h.remove());
  };
}
