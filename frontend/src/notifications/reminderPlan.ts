// =====================================================================
// FLOVA | Pure local reminder planner
// Computes up to 14 days of local reminders from deterministic engine
// and data outputs. No Capacitor imports, no network calls.
// =====================================================================

import { addDays, calculateDailyRunway } from "../engine/runway";
import { calculateSafeToSpend } from "../engine/safeToSpend";
import { buildDebtRepaymentPlan } from "../engine/debtRepaymentPlanner";
import { deriveProtectionHorizon } from "../engine/adaptiveBuffer";
import { formatINR, toPaise } from "../lib/money";
import { suggestGoodWeekDebtPayment } from "../stability/debtProgress";
import {
  analyzeWeekPattern,
  computeLeanWeekReservedPaise,
  findSlowWeekPot,
  learnSwingFromTransactions,
  sumKeptThisWeekPaise,
  type StabilityTx,
} from "../stability/weekPattern";
import type {
  Commitment,
  DebtSettlement,
  ISODate,
  Paise,
  Payout,
  PeerDebt,
  RunwayInput,
  WishGoal,
} from "../types/contracts";

export type ReminderType = "bill" | "checkin" | "low_money" | "udhaar" | "owe" | "stability";
export type ReminderLang = "en" | "hi" | "kn" | "ta" | "te";

export interface ReminderPrefs {
  bill: boolean;
  checkin: boolean;
  lowMoney: boolean;
  udhaar: boolean;
  /** Money the user has to give back (peer debts with direction `you_owe`). */
  owe: boolean;
  stability: boolean;
  /** 24-hour "HH:MM" local time for the daily check-in nudge (default "20:00"). */
  checkinTime: string;
}

export const DEFAULT_REMINDER_PREFS: ReminderPrefs = {
  bill: true,
  checkin: true,
  lowMoney: true,
  udhaar: true,
  owe: true,
  stability: true,
  checkinTime: "20:00",
};

export interface PlannedReminder {
  id: number;
  type: ReminderType;
  fireAt: Date;
  title: string;
  body: string;
  route: string;
}

export interface ReminderPeerDebt extends PeerDebt {
  personName?: string;
}

export interface LowMoneyState {
  date: ISODate;
  fireAt: string; // ISO timestamp
}

export interface StabilityReminderContext {
  transactions: StabilityTx[];
  wishGoals: WishGoal[];
  debtSettlements: DebtSettlement[];
  creditorNamesById?: Record<string, string>;
}

export interface ReminderPlanInput {
  language?: string | null;
  runwayInput: RunwayInput;
  commitments: Commitment[];
  payouts: Payout[];
  peerDebts: ReminderPeerDebt[];
  hasActivityToday: boolean;
  /** Stored state of the last scheduled/sent low-money warning. */
  lastLowMoney?: LowMoneyState | null;
  /** Optional context for the Sunday 19:00 slow-week + debt nudge. */
  stabilityContext?: StabilityReminderContext | null;
}

const PLAN_HORIZON_DAYS = 14;
const STALE_CHECKIN_MS = 3 * 24 * 60 * 60 * 1000;
const LOW_MONEY_COOLDOWN_DAYS = 3;
const OPEN_PAYOUT_STATUSES = new Set(["scheduled", "estimated", "unearned", "partial"]);
const SUPPORTED_LANGS = new Set<ReminderLang>(["en", "hi", "kn", "ta", "te"]);

export function resolveReminderLang(lang?: string | null): ReminderLang {
  if (lang && SUPPORTED_LANGS.has(lang as ReminderLang)) return lang as ReminderLang;
  return "en";
}

/** Deterministic positive 31-bit integer ID from a string key (FNV-1a). */
export function stableReminderId(key: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const positive = hash & 0x7fffffff;
  return positive === 0 ? 1 : positive;
}

export function localDateISO(d: Date): ISODate {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function makeLocalDateTime(dateISO: ISODate, hour: number, minute = 0): Date {
  const [y, m, d] = dateISO.split("-").map(Number);
  return new Date(y, m - 1, d, hour, minute, 0, 0);
}

/**
 * Quiet hours are 22:00 to 07:00 local time.
 * Anything landing inside them moves to 07:00 (next morning if >= 22:00, same morning if < 07:00).
 */
export function applyQuietHours(d: Date): Date {
  const h = d.getHours();
  if (h >= 22) {
    const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 7, 0, 0, 0);
    return next;
  }
  if (h < 7) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 7, 0, 0, 0);
  }
  return d;
}

function parseTimeHHMM(raw: string): { hour: number; minute: number } {
  const m = /^(\d{1,2}):(\d{2})$/.exec((raw || "").trim());
  if (!m) return { hour: 20, minute: 0 };
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return { hour: 20, minute: 0 };
  return { hour, minute };
}

/** Clamps a check-in time string into the allowed 07:00–21:30 window. */
export function clampCheckinTime(raw: string): string {
  const { hour, minute } = parseTimeHHMM(raw);
  const total = hour * 60 + minute;
  const clamped = Math.max(7 * 60, Math.min(21 * 60 + 30, total));
  const h = String(Math.floor(clamped / 60)).padStart(2, "0");
  const m = String(clamped % 60).padStart(2, "0");
  return `${h}:${m}`;
}

function daysBetweenISO(a: ISODate, b: ISODate): number {
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  const utcA = Date.UTC(ay, am - 1, ad);
  const utcB = Date.UTC(by, bm - 1, bd);
  return Math.round((utcB - utcA) / 86_400_000);
}

function formatShortDate(dateISO: ISODate, lang: ReminderLang): string {
  const [y, m, d] = dateISO.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const locale = lang === "en" ? "en-IN" : `${lang}-IN`;
  try {
    return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" }).format(dt);
  } catch {
    return `${d} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]}`;
  }
}

// ---------------------------------------------------------------------
// Localized copy (en, hi, kn, ta, te)
// ---------------------------------------------------------------------

interface ReminderCopy {
  billTitle: string;
  billDueIn2Days: (title: string, amount: string) => string;
  billDueToday: (title: string, amount: string) => string;
  checkinTitle: string;
  checkinBody: string;
  lowMoneyTitle: string;
  lowMoneyBody: (payoutDate: string) => string;
  lowMoneyNoPayoutBody: string;
  udhaarTitle: string;
  udhaarBody: (name: string, amount: string) => string;
  payoutTitle: string;
  payoutBody: (source: string, amount: string) => string;
  oweTitle: string;
  oweBodyBy: (name: string, amount: string, date: string) => string;
  oweBodyToday: (name: string, amount: string) => string;
  someone: string;
  expectedPayout: string;
  stabilityTitle: string;
  stabilityKeepOnly: (keep: string) => string;
  stabilityKeepAndDebt: (keep: string, repay: string, name: string) => string;
  stabilityDebtOnly: (repay: string, name: string) => string;
}

export const REMINDER_COPY: Record<ReminderLang, ReminderCopy> = {
  en: {
    billTitle: "Upcoming bill",
    billDueIn2Days: (title, amount) => `${title} ${amount} is due in 2 days. Keep it aside.`,
    billDueToday: (title, amount) => `${title} ${amount} is due today.`,
    checkinTitle: "Evening check-in",
    checkinBody: "How did today go? Tell FLOVA in 20 seconds.",
    lowMoneyTitle: "Cash heads-up",
    lowMoneyBody: (payoutDate) =>
      `Your money may run short before your next payout on ${payoutDate}. Open FLOVA to see why.`,
    lowMoneyNoPayoutBody:
      "Your money may run short in the next few days. Open FLOVA to see why.",
    udhaarTitle: "Money coming in",
    udhaarBody: (name, amount) => `${name} said they would pay ${amount} today.`,
    payoutTitle: "Expected payout",
    payoutBody: (source, amount) => `${source} ${amount} is expected today.`,
    oweTitle: "Money to give back",
    oweBodyBy: (name, amount, date) => `${name}: ${amount} to give back by ${date}`,
    oweBodyToday: (name, amount) => `${name}: ${amount} to give back today`,
    someone: "Someone",
    expectedPayout: "Expected payout",
    stabilityTitle: "Slow-week check",
    stabilityKeepOnly: (keep) => `Good week! Keep ${keep} for a slow week?`,
    stabilityKeepAndDebt: (keep, repay, name) =>
      `Good week! Keep ${keep} for a slow week, and pay back ${repay} to ${name}?`,
    stabilityDebtOnly: (repay, name) => `Good week! Pay back ${repay} to ${name}?`,
  },
  hi: {
    billTitle: "आने वाला बिल",
    billDueIn2Days: (title, amount) => `${title} ${amount} 2 दिन में देना है। इसे अलग रख लें।`,
    billDueToday: (title, amount) => `${title} ${amount} आज देना है।`,
    checkinTitle: "शाम का हिसाब",
    checkinBody: "आज का दिन कैसा रहा? 20 सेकंड में FLOVA को बताएं।",
    lowMoneyTitle: "पैसे का ध्यान",
    lowMoneyBody: (payoutDate) =>
      `${payoutDate} की अगली कमाई से पहले पैसे कम पड़ सकते हैं। कारण देखने के लिए FLOVA खोलें।`,
    lowMoneyNoPayoutBody:
      "अगले कुछ दिनों में पैसे कम पड़ सकते हैं। कारण देखने के लिए FLOVA खोलें।",
    udhaarTitle: "आने वाला पैसा",
    udhaarBody: (name, amount) => `${name} ने आज ${amount} देने को कहा था।`,
    payoutTitle: "आने वाली कमाई",
    payoutBody: (source, amount) => `आज ${source} से ${amount} आने की उम्मीद है।`,
    oweTitle: "उधार लौटाना है",
    oweBodyBy: (name, amount, date) => `${name}: ${amount}, ${date} तक लौटाना है`,
    oweBodyToday: (name, amount) => `${name}: ${amount}, आज लौटाना है`,
    someone: "एक व्यक्ति",
    expectedPayout: "अपेक्षित भुगतान",
    stabilityTitle: "धीमे हफ्ते की जांच",
    stabilityKeepOnly: (keep) => `अच्छा हफ्ता! धीमे हफ्ते के लिए ${keep} रखें?`,
    stabilityKeepAndDebt: (keep, repay, name) =>
      `अच्छा हफ्ता! धीमे हफ्ते के लिए ${keep} रखें, और ${name} को ${repay} वापस करें?`,
    stabilityDebtOnly: (repay, name) => `अच्छा हफ्ता! ${name} को ${repay} वापस करें?`,
  },
  kn: {
    billTitle: "ಮುಂದಿನ ಬಿಲ್",
    billDueIn2Days: (title, amount) => `${title} ${amount} 2 ದಿನಗಳಲ್ಲಿ ಕಟ್ಟಬೇಕು. ಪಕ್ಕಕ್ಕೆ ತೆಗೆದಿಡಿ.`,
    billDueToday: (title, amount) => `${title} ${amount} ಇಂದು ಕಟ್ಟಬೇಕು.`,
    checkinTitle: "ಸಂಜೆ ಲೆಕ್ಕ",
    checkinBody: "ಇಂದಿನ ದಿನ ಹೇಗಿತ್ತು? 20 ಸೆಕೆಂಡ್‌ನಲ್ಲಿ FLOVA ಗೆ ಹೇಳಿ.",
    lowMoneyTitle: "ಹಣದ ಮುನ್ನೆಚ್ಚರಿಕೆ",
    lowMoneyBody: (payoutDate) =>
      `${payoutDate} ರ ಮುಂದಿನ ಪಾವತಿಗೂ ಮುನ್ನ ಹಣ ಕಡಿಮೆಯಾಗಬಹುದು. ಕಾರಣ ನೋಡಲು FLOVA ತೆರೆಯಿರಿ.`,
    lowMoneyNoPayoutBody:
      "ಮುಂದಿನ ಕೆಲವು ದಿನಗಳಲ್ಲಿ ಹಣ ಕಡಿಮೆಯಾಗಬಹುದು. ಕಾರಣ ನೋಡಲು FLOVA ತೆರೆಯಿರಿ.",
    udhaarTitle: "ಬರಬೇಕಾದ ಹಣ",
    udhaarBody: (name, amount) => `${name} ಇಂದು ${amount} ಕೊಡುವುದಾಗಿ ಹೇಳಿದ್ದರು.`,
    payoutTitle: "ನಿರೀಕ್ಷಿತ ಪಾವತಿ",
    payoutBody: (source, amount) => `ಇಂದು ${source} ನಿಂದ ${amount} ಬರುವ ನಿರೀಕ್ಷೆಯಿದೆ.`,
    oweTitle: "ಹಿಂತಿರುಗಿಸಬೇಕಾದ ಹಣ",
    oweBodyBy: (name, amount, date) => `${name}: ${amount}, ${date} ಒಳಗೆ ಹಿಂತಿರುಗಿಸಬೇಕು`,
    oweBodyToday: (name, amount) => `${name}: ${amount}, ಇಂದು ಹಿಂತಿರುಗಿಸಬೇಕು`,
    someone: "ಒಬ್ಬರು",
    expectedPayout: "ನಿರೀಕ್ಷಿತ ಪಾವತಿ",
    stabilityTitle: "ನಿಧಾನ ವಾರದ ಪರಿಶೀಲನೆ",
    stabilityKeepOnly: (keep) => `ಒಳ್ಳೆಯ ವಾರ! ನಿಧಾನ ವಾರಕ್ಕಾಗಿ ${keep} ಉಳಿಸೋಣವೇ?`,
    stabilityKeepAndDebt: (keep, repay, name) =>
      `ಒಳ್ಳೆಯ ವಾರ! ನಿಧಾನ ವಾರಕ್ಕಾಗಿ ${keep} ಉಳಿಸಿ, ಮತ್ತು ${name} ಗೆ ${repay} ಮರಳಿಸೋಣವೇ?`,
    stabilityDebtOnly: (repay, name) => `ಒಳ್ಳೆಯ ವಾರ! ${name} ಗೆ ${repay} ಮರಳಿಸೋಣವೇ?`,
  },
  ta: {
    billTitle: "வரவிருக்கும் பில்",
    billDueIn2Days: (title, amount) => `${title} ${amount} 2 நாட்களில் செலுத்த வேண்டும். தனியாக எடுத்து வையுங்கள்.`,
    billDueToday: (title, amount) => `${title} ${amount} இன்று செலுத்த வேண்டும்.`,
    checkinTitle: "மாலை கணக்கு",
    checkinBody: "இன்று எப்படி இருந்தது? 20 வினாடிகளில் FLOVA-விடம் சொல்லுங்கள்.",
    lowMoneyTitle: "பண முன்னெச்சரிக்கை",
    lowMoneyBody: (payoutDate) =>
      `${payoutDate} அடுத்த வருமானத்திற்கு முன் பணம் குறையக்கூடும். காரணம் பார்க்க FLOVA-வை திறக்கவும்.`,
    lowMoneyNoPayoutBody:
      "அடுத்த சில நாட்களில் பணம் குறையக்கூடும். காரணம் பார்க்க FLOVA-வை திறக்கவும்.",
    udhaarTitle: "வர வேண்டிய பணம்",
    udhaarBody: (name, amount) => `${name} இன்று ${amount} தருவதாகச் சொல்லியிருந்தார்.`,
    payoutTitle: "எதிர்பார்க்கும் பணம்",
    payoutBody: (source, amount) => `இன்று ${source} ${amount} வர எதிர்பார்க்கப்படுகிறது.`,
    oweTitle: "திருப்பித் தர வேண்டிய பணம்",
    oweBodyBy: (name, amount, date) => `${name}: ${amount}, ${date}-க்குள் திருப்பித் தர வேண்டும்`,
    oweBodyToday: (name, amount) => `${name}: ${amount}, இன்று திருப்பித் தர வேண்டும்`,
    someone: "ஒருவர்",
    expectedPayout: "எதிர்பார்க்கும் பணம்",
    stabilityTitle: "மெதுவான வார சரிபார்ப்பு",
    stabilityKeepOnly: (keep) => `நல்ல வாரம்! மெதுவான வாரத்திற்கு ${keep} சேமிக்கலாமா?`,
    stabilityKeepAndDebt: (keep, repay, name) =>
      `நல்ல வாரம்! மெதுவான வாரத்திற்கு ${keep} சேமித்து, ${name}-க்கு ${repay} திருப்பித் தரலாமா?`,
    stabilityDebtOnly: (repay, name) => `நல்ல வாரம்! ${name}-க்கு ${repay} திருப்பித் தரலாமா?`,
  },
  te: {
    billTitle: "రాబోయే బిల్లు",
    billDueIn2Days: (title, amount) => `${title} ${amount} 2 రోజుల్లో కట్టాలి. పక్కన పెట్టండి.`,
    billDueToday: (title, amount) => `${title} ${amount} ఈ రోజు కట్టాలి.`,
    checkinTitle: "సాయంత్రం లెక్క",
    checkinBody: "ఈ రోజు ఎలా జరిగింది? 20 సెకన్లలో FLOVA కి చెప్పండి.",
    lowMoneyTitle: "డబ్బు సూచన",
    lowMoneyBody: (payoutDate) =>
      `${payoutDate} తదుపరి చెల్లింపు కంటే ముందే డబ్బు తగ్గొచ్చు. కారణం చూడటానికి FLOVA తెరవండి.`,
    lowMoneyNoPayoutBody:
      "వచ్చే కొన్ని రోజుల్లో డబ్బు తగ్గొచ్చు. కారణం చూడటానికి FLOVA తెరవండి.",
    udhaarTitle: "రావాల్సిన డబ్బు",
    udhaarBody: (name, amount) => `${name} ఈ రోజు ${amount} ఇస్తానని చెప్పారు.`,
    payoutTitle: "రాబోయే చెల్లింపు",
    payoutBody: (source, amount) => `ఈ రోజు ${source} ${amount} రావచ్చని అంచనా.`,
    oweTitle: "తిరిగి ఇవ్వాల్సిన డబ్బు",
    oweBodyBy: (name, amount, date) => `${name}: ${amount}, ${date} లోపు తిరిగి ఇవ్వాలి`,
    oweBodyToday: (name, amount) => `${name}: ${amount}, ఈ రోజు తిరిగి ఇవ్వాలి`,
    someone: "ఒకరు",
    expectedPayout: "రాబోయే చెల్లింపు",
    stabilityTitle: "నెమ్మది వారం తనిఖీ",
    stabilityKeepOnly: (keep) => `మంచి వారం! నెమ్మది వారం కోసం ${keep} దాచాలా?`,
    stabilityKeepAndDebt: (keep, repay, name) =>
      `మంచి వారం! నెమ్మది వారం కోసం ${keep} దాచి, ${name} కి ${repay} తిరిగి ఇవ్వాలా?`,
    stabilityDebtOnly: (repay, name) => `మంచి వారం! ${name} కి ${repay} తిరిగి ఇవ్వాలా?`,
  },
};

export function buildReminderPlan(
  input: ReminderPlanInput,
  prefs: ReminderPrefs,
  now: Date
): PlannedReminder[] {
  const lang = resolveReminderLang(input.language);
  const copy = REMINDER_COPY[lang];
  const todayISO = localDateISO(now);
  const horizonEndISO = addDays(todayISO, PLAN_HORIZON_DAYS);
  const out: PlannedReminder[] = [];

  const pushIfValid = (
    type: ReminderType,
    itemKey: string,
    rawFireAt: Date,
    title: string,
    body: string,
    route: string
  ) => {
    const fireAt = applyQuietHours(rawFireAt);
    if (fireAt.getTime() <= now.getTime()) return;
    const fireISO = localDateISO(fireAt);
    if (fireISO > horizonEndISO) return;
    out.push({
      id: stableReminderId(`${type}:${itemKey}:${fireISO}`),
      type,
      fireAt,
      title,
      body,
      route,
    });
  };

  // 1. Bill reminders: 2 days before at 09:00, and on due date at 09:00
  if (prefs.bill) {
    for (const c of input.commitments) {
      if (c.status !== "upcoming" || !c.due_date) continue;
      const paise = toPaise(c.amount);
      if (paise <= 0) continue;
      const amt = formatINR(paise);

      const twoDaysBeforeISO = addDays(c.due_date, -2);
      pushIfValid(
        "bill",
        `${c.id}:pre2`,
        makeLocalDateTime(twoDaysBeforeISO, 9, 0),
        copy.billTitle,
        copy.billDueIn2Days(c.title, amt),
        "/commitments"
      );

      pushIfValid(
        "bill",
        `${c.id}:due`,
        makeLocalDateTime(c.due_date, 9, 0),
        copy.billTitle,
        copy.billDueToday(c.title, amt),
        "/commitments"
      );
    }
  }

  // 2. Evening check-in: daily at chosen time (clamped 07:00–21:30), skipped today if activity already logged
  if (prefs.checkin) {
    const { hour, minute } = parseTimeHHMM(clampCheckinTime(prefs.checkinTime));
    for (let offset = 0; offset < PLAN_HORIZON_DAYS; offset++) {
      if (offset === 0 && input.hasActivityToday) continue;
      const dateISO = addDays(todayISO, offset);
      pushIfValid(
        "checkin",
        `daily:${dateISO}`,
        makeLocalDateTime(dateISO, hour, minute),
        copy.checkinTitle,
        copy.checkinBody,
        "/checkin"
      );
    }
  }

  // 3. Low money: fresh check-in (<= 3 days), shortfall before next payout (or within 3 days if no payout),
  //    re-added while pending fireAt > now, cooldown starting at stored fireAt.
  if (prefs.lowMoney && input.runwayInput.latestCheckin) {
    const checkedMs = new Date(input.runwayInput.latestCheckin.checkedAt).getTime();
    const isFresh = Number.isFinite(checkedMs) && now.getTime() - checkedMs <= STALE_CHECKIN_MS;

    if (isFresh) {
      const nextPayoutDates = input.payouts
        .filter((p) => OPEN_PAYOUT_STATUSES.has(p.status) && p.expected_date && p.expected_date >= todayISO)
        .map((p) => p.expected_date as ISODate)
        .sort();
      const nextPayoutDate = nextPayoutDates[0] ?? null;

      const runway = calculateDailyRunway({
        ...input.runwayInput,
        horizonDays: 30,
        startDate: todayISO,
      });

      const shortfall = runway.status === "PROJECTED" ? runway.firstShortfallDate : null;
      const qualifies =
        !!shortfall &&
        (nextPayoutDate
          ? shortfall < nextPayoutDate
          : daysBetweenISO(todayISO, shortfall) >= 0 && daysBetweenISO(todayISO, shortfall) <= 3);

      if (qualifies) {
        const body = nextPayoutDate
          ? copy.lowMoneyBody(formatShortDate(nextPayoutDate, lang))
          : copy.lowMoneyNoPayoutBody;

        const storedFire = input.lastLowMoney ? new Date(input.lastLowMoney.fireAt) : null;
        const storedValid = !!storedFire && Number.isFinite(storedFire.getTime());

        if (storedValid && storedFire.getTime() > now.getTime()) {
          // Re-add pending low-money warning with its exact same fireAt and stable ID
          pushIfValid("low_money", "shortfall", storedFire, copy.lowMoneyTitle, body, "/app");
        } else {
          const cooledDown =
            !storedValid ||
            now.getTime() - storedFire.getTime() >= LOW_MONEY_COOLDOWN_DAYS * 86_400_000;

          if (cooledDown) {
            const nineAM = makeLocalDateTime(todayISO, 9, 0);
            const sixPM = makeLocalDateTime(todayISO, 18, 0);
            const tomorrowNineAM = makeLocalDateTime(addDays(todayISO, 1), 9, 0);
            const rawFire =
              nineAM.getTime() > now.getTime()
                ? nineAM
                : sixPM.getTime() > now.getTime()
                  ? sixPM
                  : tomorrowNineAM;
            pushIfValid("low_money", "shortfall", rawFire, copy.lowMoneyTitle, body, "/app");
          }
        }
      }
    }
  }

  // 4. Udhaar / coming money
  if (prefs.udhaar) {
    for (const d of input.peerDebts) {
      if (d.direction !== "they_owe") continue;
      if (d.status === "settled" || d.status === "forgiven") continue;
      if (!d.due_date || d.remaining_amount_paise <= 0) continue;
      const amt = formatINR(d.remaining_amount_paise as Paise);
      const name = d.personName?.trim() || copy.someone;
      pushIfValid(
        "udhaar",
        `debt:${d.id}`,
        makeLocalDateTime(d.due_date, 9, 0),
        copy.udhaarTitle,
        copy.udhaarBody(name, amt),
        "/people"
      );
    }

    for (const p of input.payouts) {
      if (!OPEN_PAYOUT_STATUSES.has(p.status) || !p.expected_date) continue;
      const remaining = toPaise(p.expected_amount) - toPaise(p.received_amount);
      if (remaining <= 0) continue;
      const amt = formatINR(remaining as Paise);
      const source = p.source?.trim() || copy.expectedPayout;
      pushIfValid(
        "udhaar",
        `payout:${p.id}`,
        makeLocalDateTime(p.expected_date, 9, 0),
        copy.payoutTitle,
        copy.payoutBody(source, amt),
        "/payouts"
      );
    }
  }

  // 5. Money the user has to give back: 2 days before and on the due date at 09:00 (same as bills).
  //    Gentle and named; never "overdue". Past dates are dropped by pushIfValid.
  if (prefs.owe) {
    for (const d of input.peerDebts) {
      if (d.direction !== "you_owe") continue;
      if (d.status === "settled" || d.status === "forgiven") continue;
      if (!d.due_date || d.remaining_amount_paise <= 0) continue;
      const amt = formatINR(d.remaining_amount_paise as Paise);
      const name = d.personName?.trim() || copy.someone;
      const route = d.person_id ? `/people/${d.person_id}` : "/people";

      pushIfValid(
        "owe",
        `debt:${d.id}:pre2`,
        makeLocalDateTime(addDays(d.due_date, -2), 9, 0),
        copy.oweTitle,
        copy.oweBodyBy(name, amt, formatShortDate(d.due_date, lang)),
        route
      );

      pushIfValid(
        "owe",
        `debt:${d.id}:due`,
        makeLocalDateTime(d.due_date, 9, 0),
        copy.oweTitle,
        copy.oweBodyToday(name, amt),
        route
      );
    }
  }

  // 6. Sunday 19:00 good-week stability nudge
  if (prefs.stability && input.stabilityContext) {
    const sunday = planSundayStabilityReminder(input, now);
    if (sunday) out.push(sunday);
  }

  return out.sort((a, b) => a.fireAt.getTime() - b.fireAt.getTime() || a.id - b.id);
}

/**
 * Pure planner for the Sunday 19:00 local-time good-week reminder.
 * Returns null if there is nothing to keep or pay back, or if it's a lean week.
 */
export function planSundayStabilityReminder(
  input: ReminderPlanInput,
  now: Date
): PlannedReminder | null {
  const ctx = input.stabilityContext;
  if (!ctx) return null;

  const todayISO = localDateISO(now);
  const lang = resolveReminderLang(input.language);
  const copy = REMINDER_COPY[lang];

  const reservedPaise = computeLeanWeekReservedPaise(ctx.wishGoals);
  const profileProtectionDays = deriveProtectionHorizon({
    workProfile: input.runwayInput.profile.workProfile,
    incomeVariability: input.runwayInput.profile.incomeVariability,
  });
  const swing = learnSwingFromTransactions({
    transactions: ctx.transactions,
    todayISO,
    dailyEssentialCostPaise:
      (input.runwayInput.profile.dailyLivingEstimate ?? 0) + (input.runwayInput.profile.dailyWorkEstimate ?? 0),
    profileProtectionDays,
  });
  // Same safe-to-spend as Home: lean-week pot reserved, learned protection days (Phase 4).
  const safeToSpend = calculateSafeToSpend({
    runwayInput: input.runwayInput,
    todayISO,
    explicitReservedGoalsPaise: reservedPaise,
    ...(swing.status === "ready" ? { conservativeFallbackDays: swing.learnedProtectionDays } : {}),
  });

  const leanGoal = findSlowWeekPot(ctx.wishGoals);
  const potBalancePaise = leanGoal ? toPaise(leanGoal.saved_amount) : 0;
  const keptThisWeekPaise = sumKeptThisWeekPaise(ctx.wishGoals, todayISO);
  const dailyCost =
    (input.runwayInput.profile.dailyLivingEstimate ?? 0) +
    (input.runwayInput.profile.dailyWorkEstimate ?? 0);

  const safeThisWeekPaise = safeToSpend.safeToSpendThisWeekPaise ?? 0;
  const pattern = analyzeWeekPattern({
    transactions: ctx.transactions,
    todayISO,
    dailyEssentialCostPaise: dailyCost,
    safeToSpendThisWeekPaise: safeThisWeekPaise,
    shortfallBeforeNextIncomePaise: safeToSpend.shortfallPaise,
    slowWeekPotBalancePaise: potBalancePaise,
    keptThisWeekPaise,
    profileProtectionDays,
  });

  if (pattern.leanWeek) return null;

  const debtPlan = buildDebtRepaymentPlan({
    peerDebts: (input.runwayInput.peerDebts ?? []).map((d) => ({
      id: d.id,
      personId: d.personId,
      direction: d.direction,
      totalAmountPaise: d.totalAmountPaise,
      remainingAmountPaise: d.remainingAmountPaise,
      status: d.status,
      dueDate: d.dueDate,
      createdAt: d.createdAt,
    })),
    creditorNamesById: ctx.creditorNamesById ?? {},
    todayISO,
    availableCashForDebtPaise: safeToSpend.confirmedAvailableCashPaise ?? 0,
  });

  const debtSuggestion = suggestGoodWeekDebtPayment({
    weekPattern: pattern,
    obligations: debtPlan.obligations,
    peerDebts: input.peerDebts,
    settlements: ctx.debtSettlements,
    todayISO,
    safeToSpendThisWeekPaise: safeThisWeekPaise,
  });

  const keepPaise = pattern.goodWeek ? pattern.suggestedKeepPaise : 0;
  const repayPaise = debtSuggestion?.amountPaise ?? 0;
  if (keepPaise <= 0 && repayPaise <= 0) return null;

  const keepStr = keepPaise > 0 ? formatINR(keepPaise) : "";
  const repayStr = repayPaise > 0 ? formatINR(repayPaise) : "";
  const creditorName = debtSuggestion?.creditorName ?? copy.someone;

  const body =
    keepPaise > 0 && repayPaise > 0
      ? copy.stabilityKeepAndDebt(keepStr, repayStr, creditorName)
      : keepPaise > 0
        ? copy.stabilityKeepOnly(keepStr)
        : copy.stabilityDebtOnly(repayStr, creditorName);

  // The Sunday that ends THIS Mon–Sun week, at 19:00 local time. The amounts above belong to
  // this week, so never roll over to next Sunday: once it has passed, the next refresh in the
  // new week plans a fresh reminder with that week's numbers.
  const day = now.getDay(); // 0 = Sunday
  const daysToSunday = day === 0 ? 0 : 7 - day;
  const fireDateISO = addDays(todayISO, daysToSunday);
  const fireAt = makeLocalDateTime(fireDateISO, 19, 0);
  if (fireAt.getTime() <= now.getTime()) return null;
  const horizonEnd = addDays(todayISO, PLAN_HORIZON_DAYS);
  if (fireDateISO > horizonEnd) return null;

  return {
    id: stableReminderId(`stability:${fireDateISO}`),
    type: "stability",
    fireAt,
    title: copy.stabilityTitle,
    body,
    route: "/app",
  };
}

/**
 * Maps a planned reminder into a Capacitor LocalNotificationSchema payload.
 * Exact alarms are disabled by design: Android 12+ opens the Alarms & reminders
 * settings screen when isExactNotification defaults to true without SCHEDULE_EXACT_ALARM.
 */
export function toNativeNotification(r: PlannedReminder, channelId = "flova-reminders") {
  return {
    id: r.id,
    title: r.title,
    body: r.body,
    channelId,
    isExactNotification: false as const,
    schedule: { at: r.fireAt, allowWhileIdle: false as const },
    extra: {
      route: r.route,
      type: r.type,
      fireDate: localDateISO(r.fireAt),
    },
  };
}
