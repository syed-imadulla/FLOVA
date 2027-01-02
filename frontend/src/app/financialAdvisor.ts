// =====================================================================
// Flova 2.0 | Phase 8.3: Deterministic Financial Advisor & Next Best Action
// Pure, read-only guidance layer over FinancialIntelligenceSnapshot.
// Invariants:
//   - Never invents balances, forecasts, or borrowing history.
//   - Never recommends debt repayments or savings that compromise essentials.
//   - Non-judgmental, plain-language guidance in integer paise.
// =====================================================================

import { addDailyCostAsk, missingDailyCostFromInputs } from "./dailyCost";
import { addDays } from "../engine/runway";
import { formatINR } from "../lib/money";
import type {
  DebtSettlementEngineItem,
  ISODate,
  PeerDebtEngineItem,
  Paise,
} from "../types/contracts";
import type { FinancialIntelligenceSnapshot } from "./financialIntelligence";

export type AdvisorPriorityCategory =
  | "shortfall_protection"
  | "imminent_commitment"
  | "affordable_debt"
  | "low_income_protection"
  | "flexible_savings"
  | "general_stability"
  | "insufficient_data";

export type AdvisorRiskLevel = "high" | "moderate" | "low" | "unknown";
export type AdvisorConfidence = "high" | "moderate" | "low";

export type RepeatedBorrowingStatus = "detected" | "none" | "insufficient_data";

export interface RepeatedBorrowingSignal {
  status: RepeatedBorrowingStatus;
  newBorrowingCount30d: number;
  borrowedDuringShortfall: boolean;
  borrowedAfterRepayment: boolean;
  summary: string;
}

export type StabilityTrendStatus =
  | "improving"
  | "stable"
  | "declining"
  | "insufficient_data";

export interface StabilityTrendSignal {
  status: StabilityTrendStatus;
  summary: string;
  comparableSignals: string[];
}

export interface AdvisorBriefing {
  morningSummary: string;
  overallStatus: "healthy" | "watch" | "attention" | "insufficient_data";
  nextBestAction: string;
  priorityCategory: AdvisorPriorityCategory;
  priorityReason: string;
  consequenceIfIgnored: string;
  supportingFacts: string[];
  riskLevel: AdvisorRiskLevel;
  dataConfidence: AdvisorConfidence;
  repeatedBorrowing: RepeatedBorrowingSignal;
  stabilityTrend: StabilityTrendSignal;
  /** First safety-money goal (one week of usual spending) when there is none yet; null when costs are unknown. */
  safetyGoalPaise?: Paise | null;
}

export interface AdvisorContextOptions {
  peerDebts?: PeerDebtEngineItem[];
  debtSettlements?: DebtSettlementEngineItem[];
}

function diffDays(fromISO: ISODate, toISO: ISODate): number {
  const a = Date.parse(`${fromISO}T00:00:00Z`);
  const b = Date.parse(`${toISO}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / 86400000);
}

/**
 * Detects repeated borrowing patterns strictly from new `you_owe` peer_debt
 * creation timestamps and repayment_out settlements (never debt updates).
 */
export function detectRepeatedBorrowing(
  snapshot: FinancialIntelligenceSnapshot,
  options: AdvisorContextOptions = {}
): RepeatedBorrowingSignal {
  if (snapshot.status === "unavailable" || snapshot.status === "invalid_input") {
    return {
      status: "insufficient_data",
      newBorrowingCount30d: 0,
      borrowedDuringShortfall: false,
      borrowedAfterRepayment: false,
      summary: "Borrowing history is not available yet.",
    };
  }

  const peerDebts = options.peerDebts;
  const debtSettlements = options.debtSettlements ?? [];

  if (!peerDebts) {
    return {
      status: "insufficient_data",
      newBorrowingCount30d: 0,
      borrowedDuringShortfall: false,
      borrowedAfterRepayment: false,
      summary: "Detailed borrowing timestamps are needed to check borrowing patterns.",
    };
  }

  const windowStart = addDays(snapshot.todayISO, -30);
  const newBorrowings30d = peerDebts.filter((d) => {
    if (d.direction !== "you_owe") return false;
    const createdDate = d.createdAt?.slice(0, 10) ?? "";
    return createdDate >= windowStart && createdDate <= snapshot.todayISO;
  });

  const newBorrowingCount30d = newBorrowings30d.length;
  const hasShortfall =
    snapshot.runway.firstShortfallDate !== null ||
    (snapshot.safeToSpend?.shortfallPaise ?? 0) > 0;
  const borrowedDuringShortfall = newBorrowingCount30d > 0 && hasShortfall;

  const repaymentDates = debtSettlements
    .filter((s) => s.direction === "repayment_out")
    .map((s) => s.settledAt?.slice(0, 10) ?? "")
    .filter((d) => d.length === 10)
    .sort();
  const earliestRepaymentDate = repaymentDates[0] ?? null;

  const borrowedAfterRepayment =
    earliestRepaymentDate !== null &&
    newBorrowings30d.some((d) => (d.createdAt?.slice(0, 10) ?? "") > earliestRepaymentDate);

  if (newBorrowingCount30d === 0 && snapshot.moneyFlow?.earnings.isIncompleteHistory) {
    return {
      status: "insufficient_data",
      newBorrowingCount30d: 0,
      borrowedDuringShortfall: false,
      borrowedAfterRepayment: false,
      summary: "Not enough recent history yet to evaluate borrowing patterns.",
    };
  }

  const isRepeated =
    newBorrowingCount30d >= 2 ||
    (borrowedDuringShortfall && borrowedAfterRepayment);

  if (isRepeated) {
    return {
      status: "detected",
      newBorrowingCount30d,
      borrowedDuringShortfall,
      borrowedAfterRepayment,
      summary:
        "Your recent records show that you have needed to borrow several times. Let's understand what is causing the cash shortages before increasing repayments.",
    };
  }

  return {
    status: "none",
    newBorrowingCount30d,
    borrowedDuringShortfall,
    borrowedAfterRepayment,
    summary:
      newBorrowingCount30d === 1
        ? "One new borrowing recorded in the last 30 days; no repeated borrowing cycle detected."
        : "No repeated borrowing pattern detected in the last 30 days.",
  };
}

/**
 * Evaluates financial stability trend only when comparable historical data exists.
 */
export function assessStabilityTrend(
  snapshot: FinancialIntelligenceSnapshot,
  repeatedBorrowing: RepeatedBorrowingSignal
): StabilityTrendSignal {
  if (
    snapshot.status === "unavailable" ||
    snapshot.status === "invalid_input" ||
    !snapshot.moneyFlow
  ) {
    return {
      status: "insufficient_data",
      summary: "Not enough comparable historical data yet to assess your stability trend.",
      comparableSignals: [],
    };
  }

  const earningsChange = snapshot.moneyFlow.earnings.earningsChangePercent;
  const spendingChange = snapshot.moneyFlow.spending.weekOverWeekChangePercent;
  const comparableSignals: string[] = [];

  if (earningsChange !== null) {
    comparableSignals.push(
      `Weekly earned income ${earningsChange >= 0 ? "up" : "down"} ${Math.abs(earningsChange)}% vs. prior week`
    );
  }
  if (spendingChange !== null) {
    comparableSignals.push(
      `Weekly spending ${spendingChange >= 0 ? "up" : "down"} ${Math.abs(spendingChange)}% vs. prior week`
    );
  }
  if (snapshot.financialHealth?.netSavingsRatePercent !== null && snapshot.financialHealth?.netSavingsRatePercent !== undefined) {
    comparableSignals.push(
      `Net savings rate: ${snapshot.financialHealth.netSavingsRatePercent}%`
    );
  }

  if (
    snapshot.moneyFlow.earnings.isIncompleteHistory ||
    (earningsChange === null && spendingChange === null)
  ) {
    return {
      status: "insufficient_data",
      summary: "Need at least two comparable weeks of records before judging whether stability is improving.",
      comparableSignals,
    };
  }

  const hasShortfall =
    snapshot.runway.firstShortfallDate !== null ||
    (snapshot.safeToSpend?.shortfallPaise ?? 0) > 0;
  const healthStatus = snapshot.financialHealth?.overallStatus ?? "insufficient_data";

  if (
    hasShortfall ||
    repeatedBorrowing.status === "detected" ||
    healthStatus === "attention" ||
    (earningsChange !== null && earningsChange <= -20)
  ) {
    return {
      status: "declining",
      summary: "Cash pressure has increased compared to your prior week, so protecting essentials comes first.",
      comparableSignals,
    };
  }

  if (
    !hasShortfall &&
    healthStatus === "healthy" &&
    (earningsChange === null || earningsChange >= 0)
  ) {
    return {
      status: "improving",
      summary: "Your recent earnings and buffer coverage are holding steady or improving without new shortfalls.",
      comparableSignals,
    };
  }

  return {
    status: "stable",
    summary: "Your week-over-week cash flow is steady, with a few obligations to keep an eye on.",
    comparableSignals,
  };
}

function deriveDataConfidence(snapshot: FinancialIntelligenceSnapshot): AdvisorConfidence {
  if (snapshot.status !== "ready") return "low";
  const hasForecast = Boolean(snapshot.incomeForecast?.hasSufficientData);
  const hasHistory = Boolean(snapshot.moneyFlow && !snapshot.moneyFlow.earnings.isIncompleteHistory);
  if (hasForecast && hasHistory) return "high";
  return "moderate";
}

function buildSupportingFacts(snapshot: FinancialIntelligenceSnapshot): string[] {
  const facts: string[] = [];
  if (snapshot.confirmedCashPaise !== null) {
    facts.push(`Confirmed cash & bank: ${formatINR(snapshot.confirmedCashPaise)}`);
  }
  if (snapshot.safeToSpendPaise !== null) {
    facts.push(`Safe-to-Spend: ${formatINR(snapshot.safeToSpendPaise)}`);
  }
  const pendingPayoutsTotal = snapshot.runway.expectedPayouts.reduce((s, p) => s + p.expected, 0);
  if (pendingPayoutsTotal > 0) {
    facts.push(`Pending payouts (not counted as cash): ${formatINR(pendingPayoutsTotal)}`);
  }
  if (snapshot.obligations.upcomingCommitmentsUntilIncomePaise > 0) {
    facts.push(
      `Upcoming commitments before next income: ${formatINR(snapshot.obligations.upcomingCommitmentsUntilIncomePaise)}`
    );
  }
  if (snapshot.obligations.totalLiabilitiesPaise > 0) {
    facts.push(`Total debt owed: ${formatINR(snapshot.obligations.totalLiabilitiesPaise)}`);
  }
  return facts;
}

/**
 * Builds a deterministic AdvisorBriefing exclusively from FinancialIntelligenceSnapshot
 * and optional peer-debt/settlement timestamps.
 */
export function buildAdvisorBriefing(
  snapshot: FinancialIntelligenceSnapshot,
  options: AdvisorContextOptions = {}
): AdvisorBriefing {
  const repeatedBorrowing = detectRepeatedBorrowing(snapshot, options);
  const stabilityTrend = assessStabilityTrend(snapshot, repeatedBorrowing);
  const dataConfidence = deriveDataConfidence(snapshot);
  const supportingFacts = buildSupportingFacts(snapshot);

  // 0. Incomplete / unavailable baseline
  if (
    snapshot.status === "unavailable" ||
    snapshot.status === "invalid_input" ||
    snapshot.confirmedCashPaise === null
  ) {
    const missing = snapshot.missingInputs.length
      ? snapshot.missingInputs.join(", ")
      : "a confirmed balance check-in";
    return {
      morningSummary: `Flova needs ${missing} before estimating what you can safely spend today.`,
      overallStatus: "insufficient_data",
      nextBestAction: `Complete ${missing} so Flova can protect your essentials and upcoming bills.`,
      priorityCategory: "insufficient_data",
      priorityReason: snapshot.reason ?? "Confirmed balance and daily spending estimates are required.",
      consequenceIfIgnored: "Without confirmed cash and estimates, spending limits cannot be verified.",
      supportingFacts,
      riskLevel: "unknown",
      dataConfidence: "low",
      repeatedBorrowing,
      stabilityTrend,
    };
  }

  const confirmedCash = snapshot.confirmedCashPaise;
  const safeToSpend = snapshot.safeToSpendPaise ?? 0;
  const shortfallPaise = snapshot.safeToSpend?.shortfallPaise ?? 0;
  const firstShortfall = snapshot.runway.firstShortfallDate;
  const overdueBills = snapshot.obligations.overdueCommitmentsPaise;

  // Imminent commitments within 7 days
  const upcoming7d = snapshot.runway.upcomingCommitments
    .filter((c) => {
      const d = diffDays(snapshot.todayISO, c.dueDate);
      return d >= 0 && d <= 7;
    })
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const nextBill = upcoming7d[0] ?? null;

  // Priority 1: Immediate essential expense or cash-shortfall protection
  if (firstShortfall !== null || shortfallPaise > 0) {
    const gapText = shortfallPaise > 0 ? formatINR(shortfallPaise) : "a cash shortfall";
    return {
      morningSummary: `You have ${formatINR(confirmedCash)} confirmed, but essentials and obligations leave a ${gapText} gap${firstShortfall ? ` around ${firstShortfall}` : ""}.`,
      overallStatus: "attention",
      nextBestAction:
        "Protect essential living and work costs first, and pause non-essential spending or new debt repayments until cash recovers.",
      priorityCategory: "shortfall_protection",
      priorityReason: firstShortfall
        ? `Projected balance runs short by ${firstShortfall} after accounting for daily essentials and due bills.`
        : "Confirmed cash is below upcoming commitments and safety cushion.",
      consequenceIfIgnored:
        "You risk missing essential daily costs or needing to borrow to cover the gap.",
      supportingFacts,
      riskLevel: "high",
      dataConfidence,
      repeatedBorrowing,
      stabilityTrend,
    };
  }

  // Priority 2: Imminent overdue or upcoming commitments (within 7 days)
  if (overdueBills > 0 || nextBill !== null) {
    const billMsg =
      overdueBills > 0
        ? `${formatINR(overdueBills)} in overdue bills`
        : `${nextBill!.title} (${formatINR(nextBill!.amount)}) due on ${nextBill!.dueDate}`;
    return {
      morningSummary: `You have ${formatINR(confirmedCash)} available, with ${billMsg} needing priority.`,
      overallStatus: overdueBills > 0 ? "attention" : "watch",
      nextBestAction:
        overdueBills > 0
          ? `Settle or plan for your ${formatINR(overdueBills)} overdue commitment before discretionary spending.`
          : `Keep ${formatINR(nextBill!.amount)} aside for ${nextBill!.title} (${nextBill!.dueDate}) before deciding today's spending.`,
      priorityCategory: "imminent_commitment",
      priorityReason: "Covering dated commitments on time prevents late fees and sudden cash crunches.",
      consequenceIfIgnored:
        "Spending your free cash now could leave you short when the bill is due.",
      supportingFacts,
      riskLevel: overdueBills > 0 ? "high" : "moderate",
      dataConfidence,
      repeatedBorrowing,
      stabilityTrend,
    };
  }

  // Priority 3: Urgent and affordable debt repayment (strictly gated by affordability)
  const debtPlan = snapshot.debtPlan;
  const hasUrgentDebt =
    debtPlan !== null &&
    debtPlan.totalOwedPaise > 0 &&
    (debtPlan.overdueTotalPaise > 0 ||
      debtPlan.obligations.some((o) => o.urgency === "due_soon"));
  const canAffordDebt =
    debtPlan !== null &&
    !debtPlan.hasInsufficientFunds &&
    safeToSpend > 0 &&
    debtPlan.recommendedDailySetAsidePaise > 0 &&
    debtPlan.recommendedDailySetAsidePaise <= safeToSpend;

  // Udhaar already kept in full inside today's spend number: say so, instead of asking to set
  // aside a separate daily amount the spend number does not know about.
  const keptDebt = snapshot.safeToSpend?.breakdown?.debtKeptPaise ?? 0;
  const debtLines = snapshot.safeToSpend?.breakdown?.debtLines ?? [];
  const sharedDebt = debtLines.some((d) => d.perDayPaise);
  if (hasUrgentDebt && debtPlan && sharedDebt && keptDebt > 0) {
    // Udhaar due later keeps a daily share: say what is kept in full and what a day, per person and date.
    const dm = (iso: string) =>
      new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
    type G = { who: string | null; due: string | null; kept: number; perDay: number; owed: number; share: boolean };
    const groups: G[] = [];
    for (const d of debtLines) {
      const share = Boolean(d.perDayPaise);
      const g = groups.find((x) => x.who === d.name && x.due === d.dueDate && x.share === share);
      if (g) {
        g.kept += d.keptPaise;
        g.perDay += d.perDayPaise ?? 0;
        g.owed += d.owedPaise ?? 0;
      } else groups.push({ who: d.name, due: d.dueDate, kept: d.keptPaise, perDay: d.perDayPaise ?? 0, owed: d.owedPaise ?? 0, share });
    }
    const parts = groups.slice(0, 3).map((g, i) => {
      const sameWho = i > 0 && groups[i - 1].who === g.who;
      const forWho = sameWho || !g.who ? "" : ` for ${g.who}`;
      const due = g.due ? ` (due ${dm(g.due)})` : "";
      return g.share ? `${formatINR(g.perDay)} a day towards ${formatINR(g.owed)}${forWho}${due}` : `${formatINR(g.kept)}${forWho}${due}`;
    });
    const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
    return {
      morningSummary: `You have ${formatINR(confirmedCash)} available and ${formatINR(debtPlan.totalOwedPaise)} in outstanding debt.`,
      overallStatus: debtPlan.overdueTotalPaise > 0 ? "attention" : "watch",
      nextBestAction: `${list} ${parts.length === 1 ? "is" : "are"} kept aside, so today's amount does not use ${parts.length === 1 ? "it" : "them"}.`,
      priorityCategory: "affordable_debt",
      priorityReason: "Borrowed money is not yours to spend. Udhaar due later is kept a little each day, so it is all there on the due day.",
      consequenceIfIgnored: "Spending it could leave you without the money when it is due.",
      supportingFacts,
      riskLevel: debtPlan.overdueTotalPaise > 0 ? "high" : "moderate",
      dataConfidence,
      repeatedBorrowing,
      stabilityTrend,
    };
  }
  if (hasUrgentDebt && debtPlan && keptDebt >= debtPlan.totalOwedPaise) {
    // Home shows only the first sentence, so every date goes inside it: one part per person and due date
    // ("₹100 for Uday (due 15 Dec) and ₹1,000 (due 20 Dec)"), never one date for all of them.
    const dayMonth = (iso: string) =>
      new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
    const groups: Array<{ who: string; due: string | null; paise: number }> = [];
    for (const o of debtPlan.obligations) {
      if (o.remainingAmountPaise <= 0) continue;
      const who = o.creditorName || "the person you owe";
      const g = groups.find((x) => x.who === who && x.due === (o.dueDate ?? null));
      if (g) g.paise += o.remainingAmountPaise;
      else groups.push({ who, due: o.dueDate ?? null, paise: o.remainingAmountPaise });
    }
    const keptLine =
      groups.length === 0 || groups.length > 3
        ? `${formatINR(debtPlan.totalOwedPaise)} for udhaar you owe is already kept aside, so today's amount does not use it.`
        : (() => {
            const parts = groups.map((g, i) => {
              const sameWho = i > 0 && groups[i - 1].who === g.who;
              return `${formatINR(g.paise)}${sameWho ? "" : ` for ${g.who}`}${g.due ? ` (due ${dayMonth(g.due)})` : ""}`;
            });
            const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
            return `${list} ${parts.length === 1 ? "is" : "are"} already kept aside, so today's amount does not use ${parts.length === 1 ? "it" : "them"}.`;
          })();
    return {
      morningSummary: `You have ${formatINR(confirmedCash)} available and ${formatINR(debtPlan.totalOwedPaise)} in outstanding debt.`,
      overallStatus: debtPlan.overdueTotalPaise > 0 ? "attention" : "watch",
      nextBestAction: keptLine,
      priorityCategory: "affordable_debt",
      priorityReason: "Borrowed money is not yours to spend, so Flova keeps it until you pay it back.",
      consequenceIfIgnored: "Spending it could leave you without the money when it is due.",
      supportingFacts,
      riskLevel: debtPlan.overdueTotalPaise > 0 ? "high" : "moderate",
      dataConfidence,
      repeatedBorrowing,
      stabilityTrend,
    };
  }

  if (hasUrgentDebt && canAffordDebt && debtPlan) {
    const setAside = Math.min(
      debtPlan.recommendedDailySetAsidePaise,
      snapshot.dailySpendingAllowancePaise ?? debtPlan.recommendedDailySetAsidePaise
    );
    const topCreditor = debtPlan.obligations[0]?.creditorName ?? "your lender";
    return {
      morningSummary: `You have ${formatINR(confirmedCash)} available and ${formatINR(debtPlan.totalOwedPaise)} in outstanding debt.`,
      overallStatus: debtPlan.overdueTotalPaise > 0 ? "attention" : "watch",
      nextBestAction: `Set aside ${formatINR(setAside)} today toward ${topCreditor} while keeping your essential buffer intact.`,
      priorityCategory: "affordable_debt",
      priorityReason:
        "Your essentials and upcoming bills are covered, so an affordable repayment reduces debt pressure without creating a shortfall.",
      consequenceIfIgnored:
        "Delaying affordable repayments increases overdue pressure and interest or relationship strain.",
      supportingFacts,
      riskLevel: "moderate",
      dataConfidence,
      repeatedBorrowing,
      stabilityTrend,
    };
  }

  // Priority 4: Low-income week protection & reserve building
  const dailyEssentials = snapshot.runway.dailyEssentialExpensePaise ?? 0;
  const conservativeWeakWeek =
    Boolean(snapshot.incomeForecast?.hasSufficientData) &&
    dailyEssentials > 0 &&
    (snapshot.incomeForecast?.netConservativePaise ?? 0) < dailyEssentials * 7;
  const earningsDropped =
    snapshot.moneyFlow?.earnings.earningsChangePercent !== null &&
    snapshot.moneyFlow?.earnings.earningsChangePercent !== undefined &&
    snapshot.moneyFlow.earnings.earningsChangePercent <= -15;
  const bufferDip = snapshot.runway.firstBufferShortfallDate !== null;
  const noCushionYet = snapshot.safetyCushionPaise === 0 && safeToSpend > 0;

  if (conservativeWeakWeek || earningsDropped || bufferDip || noCushionYet) {
    return {
      morningSummary: `You have ${formatINR(confirmedCash)} available (${formatINR(safeToSpend)} Safe-to-Spend).`,
      overallStatus: "watch",
      nextBestAction: noCushionYet
        ? dailyEssentials > 0
          ? `Start safety money: a first goal of ${formatINR(dailyEssentials * 7)} (one week of your usual spending). Keep a little from each good day on Home.`
          : `Start safety money: ${(addDailyCostAsk(missingDailyCostFromInputs(snapshot.missingInputs)) ?? "Add your daily costs in Profile.").replace(/^Add/, "add")} Then Flova can work out how much you need.`
        : "Keep a small reserve from today's Safe-to-Spend to protect against a slower earning week.",
      safetyGoalPaise: noCushionYet && dailyEssentials > 0 ? dailyEssentials * 7 : null,
      priorityCategory: "low_income_protection",
      priorityReason: bufferDip
        ? `Your projected balance dips into your safety cushion around ${snapshot.runway.firstBufferShortfallDate}.`
        : "Recent or forecasted earnings show variability, making a reserve valuable while essentials are covered.",
      consequenceIfIgnored:
        "A slow earning week could quickly tighten your cash and force borrowing.",
      supportingFacts,
      riskLevel: "moderate",
      dataConfidence,
      repeatedBorrowing,
      stabilityTrend,
    };
  }

  // Priority 5: Flexible savings goals (only when affordable)
  const wish = snapshot.wishReport;
  if (wish.activeCount > 0 && !wish.hasInsufficientSafeToSpend && safeToSpend > 0) {
    const targetGoal = wish.goalNeedingAttention ?? wish.goals.find((g) => g.isActive);
    const goalLabel = targetGoal ? `"${targetGoal.title}"` : "your WISH goal";
    return {
      morningSummary: `Good morning. You have ${formatINR(confirmedCash)} confirmed and ${formatINR(safeToSpend)} Safe-to-Spend.`,
      overallStatus: "healthy",
      nextBestAction: `Your essentials and bills are covered — consider adding an affordable amount toward ${goalLabel}.`,
      priorityCategory: "flexible_savings",
      priorityReason:
        "Essentials, upcoming bills, and your safety cushion are all protected, leaving room for flexible savings.",
      consequenceIfIgnored:
        "No immediate risk — your goal progress simply stays at its current pace.",
      supportingFacts,
      riskLevel: "low",
      dataConfidence,
      repeatedBorrowing,
      stabilityTrend,
    };
  }

  // Priority 6: General financial stability
  return {
    morningSummary: `Good morning. You have ${formatINR(confirmedCash)} confirmed and ${formatINR(safeToSpend)} Safe-to-Spend.`,
    overallStatus: snapshot.financialHealth?.overallStatus ?? "healthy",
    nextBestAction:
      "Your essentials and upcoming commitments are covered. Keep logging cash and work costs to stay on track.",
    priorityCategory: "general_stability",
    priorityReason: "No immediate shortfalls, overdue bills, or urgent debt pressures detected.",
    consequenceIfIgnored: "Staying consistent with check-ins keeps your Safe-to-Spend accurate.",
    supportingFacts,
    riskLevel: "low",
    dataConfidence,
    repeatedBorrowing,
    stabilityTrend,
  };
}

type GreetingKey =
  | "noData" | "dueSoon" | "tight" | "checkDues" | "fewDues" | "payBack"
  | "noSafetyGoal" | "noSafety" | "slowWeek" | "care" | "stable";

type GreetingTexts = Record<Exclude<GreetingKey, "noSafetyGoal">, string> & { noSafetyGoal: (goal: string) => string };

const GREETINGS: Record<string, GreetingTexts> = {
  en: {
    noData: "Complete a balance check-in first, or tell me what you earned or spent today.",
    dueSoon: "You have an upcoming payment that needs attention. Would you like me to explain?",
    tight: "Your confirmed money is tight for upcoming essentials and bills. Would you like me to explain what to protect first?",
    checkDues: "Your finances need a quick check on upcoming obligations. Would you like me to explain?",
    fewDues: "You have a few upcoming payments to keep in mind. Would you like me to explain what to prioritize?",
    payBack: "You have some money to pay back. Would you like me to explain a safe way to repay it?",
    noSafetyGoal: (g) => `Your bills are fine, but you have no safety money for slow days yet. A good first goal is ${g}, one week of your usual spending. Would you like me to explain how to build it?`,
    noSafety: "Your bills are fine, but you have no safety money for slow days yet. Would you like me to explain how to build some?",
    slowWeek: "Your bills are fine, but a slower week could make money tight. Would you like me to explain how to keep a small reserve?",
    care: "Your money needs a little care this week. Would you like me to explain?",
    stable: "Your finances look stable this week. What would you like to understand?",
  },
  hi: {
    noData: "पहले अपना कैश और बैंक बैलेंस बताइए, या बताइए कि आज कितना कमाया या खर्च किया।",
    dueSoon: "आपका एक पेमेंट आने वाला है जिस पर ध्यान देना है। क्या मैं समझाऊँ?",
    tight: "आने वाली ज़रूरतों और बिलों के लिए आपका पैसा कम पड़ रहा है। क्या मैं बताऊँ कि पहले किसे बचाएँ?",
    checkDues: "आने वाले भुगतानों पर एक नज़र डालनी चाहिए। क्या मैं समझाऊँ?",
    fewDues: "आपके कुछ पेमेंट आने वाले हैं। क्या मैं बताऊँ कि पहले कौन सा करें?",
    payBack: "आपको कुछ पैसे लौटाने हैं। क्या मैं लौटाने का सुरक्षित तरीका बताऊँ?",
    noSafetyGoal: (g) => `आपके बिल ठीक हैं, पर धीमे दिनों के लिए अभी कोई बचत नहीं है। पहला लक्ष्य ${g} अच्छा रहेगा, यानी आपके एक हफ्ते का आम खर्च। क्या मैं बताऊँ कि इसे कैसे जोड़ें?`,
    noSafety: "आपके बिल ठीक हैं, पर धीमे दिनों के लिए अभी कोई बचत नहीं है। क्या मैं बताऊँ कि थोड़ी बचत कैसे करें?",
    slowWeek: "आपके बिल ठीक हैं, पर धीमा हफ्ता आया तो पैसा तंग हो सकता है। क्या मैं बताऊँ कि थोड़ा पैसा अलग कैसे रखें?",
    care: "इस हफ्ते आपके पैसे पर थोड़ा ध्यान देना है। क्या मैं समझाऊँ?",
    stable: "इस हफ्ते आपका पैसा ठीक चल रहा है। आप क्या जानना चाहेंगे?",
  },
  kn: {
    noData: "ಮೊದಲು ನಿಮ್ಮ ನಗದು ಮತ್ತು ಬ್ಯಾಂಕ್ ಬ್ಯಾಲೆನ್ಸ್ ಹೇಳಿ, ಅಥವಾ ಇಂದು ಎಷ್ಟು ಗಳಿಸಿದಿರಿ ಅಥವಾ ಖರ್ಚು ಮಾಡಿದಿರಿ ಎಂದು ಹೇಳಿ.",
    dueSoon: "ನಿಮ್ಮ ಒಂದು ಪಾವತಿ ಹತ್ತಿರ ಬಂದಿದೆ, ಅದನ್ನು ಗಮನಿಸಬೇಕು. ವಿವರಿಸಲೇ?",
    tight: "ಮುಂದಿನ ಅಗತ್ಯಗಳು ಮತ್ತು ಬಿಲ್‌ಗಳಿಗೆ ನಿಮ್ಮ ಹಣ ಕಡಿಮೆ ಇದೆ. ಮೊದಲು ಯಾವುದನ್ನು ಉಳಿಸಬೇಕು ಎಂದು ಹೇಳಲೇ?",
    checkDues: "ಮುಂದಿನ ಪಾವತಿಗಳನ್ನು ಒಮ್ಮೆ ನೋಡಬೇಕು. ವಿವರಿಸಲೇ?",
    fewDues: "ನಿಮಗೆ ಕೆಲವು ಪಾವತಿಗಳು ಬರಲಿವೆ. ಮೊದಲು ಯಾವುದನ್ನು ಮಾಡಬೇಕು ಎಂದು ಹೇಳಲೇ?",
    payBack: "ನೀವು ಸ್ವಲ್ಪ ಹಣ ವಾಪಸ್ ಕೊಡಬೇಕಿದೆ. ಸುರಕ್ಷಿತವಾಗಿ ತೀರಿಸುವ ದಾರಿ ಹೇಳಲೇ?",
    noSafetyGoal: (g) => `ನಿಮ್ಮ ಬಿಲ್‌ಗಳು ಸರಿಯಾಗಿವೆ, ಆದರೆ ಕಡಿಮೆ ಸಂಪಾದನೆಯ ದಿನಗಳಿಗೆ ಇನ್ನೂ ಉಳಿತಾಯ ಇಲ್ಲ. ಮೊದಲ ಗುರಿ ${g} ಚೆನ್ನಾಗಿರುತ್ತದೆ, ಅಂದರೆ ನಿಮ್ಮ ಒಂದು ವಾರದ ಸಾಮಾನ್ಯ ಖರ್ಚು. ಅದನ್ನು ಹೇಗೆ ಕೂಡಿಸುವುದು ಎಂದು ಹೇಳಲೇ?`,
    noSafety: "ನಿಮ್ಮ ಬಿಲ್‌ಗಳು ಸರಿಯಾಗಿವೆ, ಆದರೆ ಕಡಿಮೆ ಸಂಪಾದನೆಯ ದಿನಗಳಿಗೆ ಇನ್ನೂ ಉಳಿತಾಯ ಇಲ್ಲ. ಸ್ವಲ್ಪ ಉಳಿಸುವುದು ಹೇಗೆ ಎಂದು ಹೇಳಲೇ?",
    slowWeek: "ನಿಮ್ಮ ಬಿಲ್‌ಗಳು ಸರಿಯಾಗಿವೆ, ಆದರೆ ಒಂದು ನಿಧಾನ ವಾರ ಬಂದರೆ ಹಣ ಬಿಗಿಯಾಗಬಹುದು. ಸ್ವಲ್ಪ ಹಣ ಬದಿಗಿಡುವುದು ಹೇಗೆ ಎಂದು ಹೇಳಲೇ?",
    care: "ಈ ವಾರ ನಿಮ್ಮ ಹಣಕ್ಕೆ ಸ್ವಲ್ಪ ಗಮನ ಬೇಕು. ವಿವರಿಸಲೇ?",
    stable: "ಈ ವಾರ ನಿಮ್ಮ ಹಣ ಸರಿಯಾಗಿದೆ. ಏನು ತಿಳಿಯಬೇಕು?",
  },
  te: {
    noData: "ముందు మీ నగదు, బ్యాంక్ బ్యాలెన్స్ చెప్పండి, లేదా ఈ రోజు ఎంత సంపాదించారో లేదా ఖర్చు చేశారో చెప్పండి.",
    dueSoon: "మీకు ఒక చెల్లింపు దగ్గరలో ఉంది, దాన్ని గమనించాలి. వివరించనా?",
    tight: "రాబోయే అవసరాలకు, బిల్లులకు మీ డబ్బు తక్కువగా ఉంది. ముందు దేన్ని కాపాడాలో చెప్పనా?",
    checkDues: "రాబోయే చెల్లింపులను ఒకసారి చూడాలి. వివరించనా?",
    fewDues: "మీకు కొన్ని చెల్లింపులు రాబోతున్నాయి. ముందు దేన్ని చేయాలో చెప్పనా?",
    payBack: "మీరు కొంత డబ్బు తిరిగి ఇవ్వాలి. సురక్షితంగా తీర్చే మార్గం చెప్పనా?",
    noSafetyGoal: (g) => `మీ బిల్లులు బాగానే ఉన్నాయి, కానీ నెమ్మదిగా ఉండే రోజులకు ఇంకా పొదుపు లేదు. మొదటి లక్ష్యం ${g} బాగుంటుంది, అంటే మీ ఒక వారం సాధారణ ఖర్చు. దాన్ని ఎలా కూడబెట్టాలో చెప్పనా?`,
    noSafety: "మీ బిల్లులు బాగానే ఉన్నాయి, కానీ నెమ్మదిగా ఉండే రోజులకు ఇంకా పొదుపు లేదు. కొంచెం ఎలా పొదుపు చేయాలో చెప్పనా?",
    slowWeek: "మీ బిల్లులు బాగానే ఉన్నాయి, కానీ ఒక నెమ్మది వారం వస్తే డబ్బు ఇబ్బంది కావచ్చు. కొంచెం డబ్బు పక్కన ఎలా పెట్టాలో చెప్పనా?",
    care: "ఈ వారం మీ డబ్బుపై కొంచెం శ్రద్ధ అవసరం. వివరించనా?",
    stable: "ఈ వారం మీ డబ్బు బాగానే ఉంది. మీరు ఏమి తెలుసుకోవాలనుకుంటున్నారు?",
  },
  ta: {
    noData: "முதலில் உங்கள் கையிருப்பு பணம், வங்கி இருப்பைச் சொல்லுங்கள், அல்லது இன்று எவ்வளவு சம்பாதித்தீர்கள் அல்லது செலவு செய்தீர்கள் என்று சொல்லுங்கள்.",
    dueSoon: "உங்களுக்கு ஒரு கட்டணம் நெருங்கி வருகிறது, அதைக் கவனிக்க வேண்டும். விளக்கட்டுமா?",
    tight: "வரும் தேவைகளுக்கும் பில்களுக்கும் உங்கள் பணம் குறைவாக உள்ளது. முதலில் எதைக் காக்க வேண்டும் என்று சொல்லட்டுமா?",
    checkDues: "வரும் கட்டணங்களை ஒருமுறை பார்க்க வேண்டும். விளக்கட்டுமா?",
    fewDues: "உங்களுக்கு சில கட்டணங்கள் வர உள்ளன. முதலில் எதைச் செய்வது என்று சொல்லட்டுமா?",
    payBack: "நீங்கள் கொஞ்சம் பணம் திருப்பித் தர வேண்டும். பாதுகாப்பாகத் திருப்பித் தரும் வழியைச் சொல்லட்டுமா?",
    noSafetyGoal: (g) => `உங்கள் பில்கள் சரியாக உள்ளன, ஆனால் வருமானம் குறைந்த நாட்களுக்கு இன்னும் சேமிப்பு இல்லை. முதல் இலக்காக ${g} நல்லது, அதாவது உங்கள் ஒரு வார வழக்கமான செலவு. அதை எப்படிச் சேர்ப்பது என்று சொல்லட்டுமா?`,
    noSafety: "உங்கள் பில்கள் சரியாக உள்ளன, ஆனால் வருமானம் குறைந்த நாட்களுக்கு இன்னும் சேமிப்பு இல்லை. கொஞ்சம் எப்படிச் சேமிப்பது என்று சொல்லட்டுமா?",
    slowWeek: "உங்கள் பில்கள் சரியாக உள்ளன, ஆனால் ஒரு மெதுவான வாரம் வந்தால் பணம் நெருக்கடியாகலாம். கொஞ்சம் பணத்தை எப்படித் தனியாக வைப்பது என்று சொல்லட்டுமா?",
    care: "இந்த வாரம் உங்கள் பணத்தில் கொஞ்சம் கவனம் தேவை. விளக்கட்டுமா?",
    stable: "இந்த வாரம் உங்கள் பணம் சீராக உள்ளது. என்ன தெரிந்துகொள்ள விரும்புகிறீர்கள்?",
  },
  ml: {
    noData: "ആദ്യം നിങ്ങളുടെ കയ്യിലുള്ള പണവും ബാങ്ക് ബാലൻസും പറയൂ, അല്ലെങ്കിൽ ഇന്ന് എത്ര സമ്പാദിച്ചു അല്ലെങ്കിൽ ചെലവാക്കി എന്ന് പറയൂ.",
    dueSoon: "നിങ്ങളുടെ ഒരു പേയ്മെന്റ് അടുത്തുവരുന്നു, അത് ശ്രദ്ധിക്കണം. വിശദീകരിക്കട്ടെ?",
    tight: "വരാനിരിക്കുന്ന ആവശ്യങ്ങൾക്കും ബില്ലുകൾക്കും നിങ്ങളുടെ പണം കുറവാണ്. ആദ്യം എന്തിനെ സംരക്ഷിക്കണം എന്ന് പറയട്ടെ?",
    checkDues: "വരാനിരിക്കുന്ന പേയ്മെന്റുകൾ ഒന്ന് നോക്കണം. വിശദീകരിക്കട്ടെ?",
    fewDues: "നിങ്ങൾക്ക് കുറച്ച് പേയ്മെന്റുകൾ വരാനുണ്ട്. ആദ്യം ഏത് ചെയ്യണം എന്ന് പറയട്ടെ?",
    payBack: "നിങ്ങൾ കുറച്ച് പണം തിരികെ നൽകാനുണ്ട്. സുരക്ഷിതമായി തിരിച്ചടയ്ക്കാനുള്ള വഴി പറയട്ടെ?",
    noSafetyGoal: (g) => `നിങ്ങളുടെ ബില്ലുകൾ ശരിയാണ്, പക്ഷേ വരുമാനം കുറഞ്ഞ ദിവസങ്ങൾക്കായി ഇതുവരെ സമ്പാദ്യമില്ല. ആദ്യ ലക്ഷ്യമായി ${g} നല്ലതാണ്, അതായത് നിങ്ങളുടെ ഒരാഴ്ചത്തെ സാധാരണ ചെലവ്. അത് എങ്ങനെ കൂട്ടാം എന്ന് പറയട്ടെ?`,
    noSafety: "നിങ്ങളുടെ ബില്ലുകൾ ശരിയാണ്, പക്ഷേ വരുമാനം കുറഞ്ഞ ദിവസങ്ങൾക്കായി ഇതുവരെ സമ്പാദ്യമില്ല. കുറച്ച് എങ്ങനെ മിച്ചം വയ്ക്കാം എന്ന് പറയട്ടെ?",
    slowWeek: "നിങ്ങളുടെ ബില്ലുകൾ ശരിയാണ്, പക്ഷേ ഒരു മന്ദമായ ആഴ്ച വന്നാൽ പണം ഞെരുക്കമാകാം. കുറച്ച് പണം എങ്ങനെ മാറ്റിവയ്ക്കാം എന്ന് പറയട്ടെ?",
    care: "ഈ ആഴ്ച നിങ്ങളുടെ പണത്തിന് കുറച്ച് ശ്രദ്ധ വേണം. വിശദീകരിക്കട്ടെ?",
    stable: "ഈ ആഴ്ച നിങ്ങളുടെ പണം സ്ഥിരമാണ്. എന്താണ് അറിയേണ്ടത്?",
  },
};

function greetingKey(briefing: AdvisorBriefing): GreetingKey {
  if (briefing.overallStatus === "insufficient_data") return "noData";
  if (briefing.overallStatus === "attention") {
    if (briefing.priorityCategory === "imminent_commitment") return "dueSoon";
    if (briefing.priorityCategory === "shortfall_protection") return "tight";
    return "checkDues";
  }
  if (briefing.overallStatus === "watch") {
    if (briefing.priorityCategory === "imminent_commitment") return "fewDues";
    if (briefing.priorityCategory === "affordable_debt") return "payBack";
    if (briefing.priorityCategory === "low_income_protection") {
      // This category also covers a weak week or falling earnings; say "no safety money" only when that is the reason.
      if (briefing.nextBestAction.startsWith("Start safety money")) {
        return briefing.safetyGoalPaise && briefing.safetyGoalPaise > 0 ? "noSafetyGoal" : "noSafety";
      }
      return "slowWeek";
    }
    return "care";
  }
  return "stable";
}

/**
 * Produces a short, non-shaming spoken greeting for VoiceScreen from the current AdvisorBriefing,
 * in the person's speaking language (English for languages without a written greeting yet).
 */
export function buildVoiceAdvisorGreeting(briefing: AdvisorBriefing | null, language = "en"): string | null {
  if (!briefing) return null;
  const texts = GREETINGS[language.split(/[-_]/)[0]] ?? GREETINGS.en;
  const key = greetingKey(briefing);
  return key === "noSafetyGoal" ? texts.noSafetyGoal(formatINR(briefing.safetyGoalPaise ?? 0)) : texts[key];
}
