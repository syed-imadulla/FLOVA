// =====================================================================
// FLOVA 2.0 | Phase 8.3: Deterministic Financial Advisor & Next Best Action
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
      morningSummary: `FLOVA needs ${missing} before estimating what you can safely spend today.`,
      overallStatus: "insufficient_data",
      nextBestAction: `Complete ${missing} so FLOVA can protect your essentials and upcoming bills.`,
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
      priorityReason: "Borrowed money is not yours to spend, so FLOVA keeps it until you pay it back.",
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
          : `Start safety money: ${(addDailyCostAsk(missingDailyCostFromInputs(snapshot.missingInputs)) ?? "Add your daily costs in Profile.").replace(/^Add/, "add")} Then FLOVA can work out how much you need.`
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

/**
 * Produces a short, non-shaming spoken greeting for VoiceScreen from the current AdvisorBriefing.
 */
export function buildVoiceAdvisorGreeting(briefing: AdvisorBriefing | null): string | null {
  if (!briefing) return null;

  if (briefing.overallStatus === "insufficient_data") {
    return "Complete a balance check-in first, or tell me what you earned or spent today.";
  }

  if (briefing.overallStatus === "attention") {
    if (briefing.priorityCategory === "imminent_commitment") {
      return "You have an upcoming payment that needs attention. Would you like me to explain?";
    }
    if (briefing.priorityCategory === "shortfall_protection") {
      return "Your confirmed money is tight for upcoming essentials and bills. Would you like me to explain what to protect first?";
    }
    return "Your finances need a quick check on upcoming obligations. Would you like me to explain?";
  }

  if (briefing.overallStatus === "watch") {
    if (briefing.priorityCategory === "imminent_commitment") {
      return "You have a few upcoming payments to keep in mind. Would you like me to explain what to prioritize?";
    }
    if (briefing.priorityCategory === "affordable_debt") {
      return "You have some money to pay back. Would you like me to explain a safe way to repay it?";
    }
    if (briefing.priorityCategory === "low_income_protection") {
      // This category also covers a weak week or falling earnings; say "no safety money" only when that is the reason.
      if (briefing.nextBestAction.startsWith("Start safety money")) {
        const goal = briefing.safetyGoalPaise;
        return goal && goal > 0
          ? `Your bills are fine, but you have no safety money for slow days yet. A good first goal is ${formatINR(goal)}, one week of your usual spending. Would you like me to explain how to build it?`
          : "Your bills are fine, but you have no safety money for slow days yet. Would you like me to explain how to build some?";
      }
      return "Your bills are fine, but a slower week could make money tight. Would you like me to explain how to keep a small reserve?";
    }
    return "Your money needs a little care this week. Would you like me to explain?";
  }

  return "Your finances look stable this week. What would you like to understand?";
}
