// =====================================================================
// FLOVA Financial Scenario Simulator (Owner: M3 / Phase 15)
// Simulates "What-If" financial perturbations (income shocks, payout delays,
// expense cuts, or emergency costs) using the deterministic runway engine.
// Invariant: Scenarios are strictly hypothetical and NEVER modify real database rows.
// =====================================================================

import type { RunwayInput, Paise, ISODate } from "../types/contracts";
import { addDays, calculateDailyRunway } from "./runway";
import { calculateConfirmedBalance } from "./balance";
import { todayLocalISO } from "../data/dates";

export interface ScenarioParameters {
  incomeChangePercent?: number; // e.g. -20 (20% less income), +20 (20% bonus)
  /** Optional forecasted income basis (paise) when no pending payouts exist. */
  expectedIncomeBasisPaise?: Paise;
  dailySpendingChangePaise?: Paise; // e.g. -10000 (spend ₹100 less each day)
  payoutDelayDays?: number; // e.g. 7 (upcoming payouts delayed by 1 week)
  oneTimeExpensePaise?: Paise; // e.g. 100000 (unexpected ₹1,000 emergency expense)
  oneTimeIncomePaise?: Paise; // e.g. 200000 (unexpected ₹2,000 extra payment)
  oneTimeEventDate?: ISODate;
  /** Optional commitment ID to simulate paying today instead of on its due date (no double-count). */
  payCommitmentEarlyId?: string;
  /** Optional local YYYY-MM-DD anchor date (defaults to todayLocalISO()). */
  todayISO?: ISODate;
}

export interface ScenarioSimulationResult {
  isHypothetical: true;
  baseline: {
    confirmedBalancePaise: Paise;
    closingBalancePaise: Paise;
    runwayDays: number;
    firstShortfallDate: ISODate | null;
    firstBufferShortfallDate: ISODate | null;
  };
  simulated: {
    confirmedBalancePaise: Paise;
    closingBalancePaise: Paise;
    runwayDays: number;
    firstShortfallDate: ISODate | null;
    firstBufferShortfallDate: ISODate | null;
  };
  deltaClosingBalancePaise: Paise;
  runwayDaysDelta: number;
  explanation: string;
}

/**
 * Executes a deterministic "What-If" scenario against the user's runway inputs.
 */
export function simulateScenario(
  input: RunwayInput,
  params: ScenarioParameters
): ScenarioSimulationResult {
  // 1. Calculate baseline
  const baselineBalanceRes = calculateConfirmedBalance(input);
  const baselineRunway = calculateDailyRunway(input);

  const baselineConfirmedPaise = baselineBalanceRes.confirmedBalancePaise ?? 0;
  const baselineProjections = baselineRunway.projections;
  const baselineLastEntry = baselineProjections[baselineProjections.length - 1];
  const baselineClosingPaise = baselineLastEntry ? baselineLastEntry.closingBalancePaise : baselineConfirmedPaise;
  const baselineRunwayDays = baselineRunway.runwayDays ?? 0;

  // 2. Clone and perturb input
  const modifiedInput: RunwayInput = JSON.parse(JSON.stringify(input));

  // A. Adjust daily baseline expenses (e.g. spend ₹100 less/more per day)
  if (params.dailySpendingChangePaise) {
    const half = Math.round(params.dailySpendingChangePaise / 2);
    if (modifiedInput.profile.dailyLivingEstimate !== null) {
      modifiedInput.profile.dailyLivingEstimate = Math.max(0, modifiedInput.profile.dailyLivingEstimate + half);
    }
    if (modifiedInput.profile.dailyWorkEstimate !== null) {
      modifiedInput.profile.dailyWorkEstimate = Math.max(0, modifiedInput.profile.dailyWorkEstimate + half);
    }
  }

  // B. Capture baseline earliest payout before applying delay
  let originalExpectedBasis = 0;
  let originalEarliestPayoutDate: ISODate | null = null;
  for (const p of input.payouts) {
    if (p.status === "cancelled" || p.status === "settled" || p.status === "unearned") continue;
    const rem = Math.max(0, (p.expected ?? 0) - (p.received ?? 0));
    if (rem > 0) {
      originalExpectedBasis += rem;
      if (p.expectedDate && (!originalEarliestPayoutDate || p.expectedDate < originalEarliestPayoutDate)) {
        originalEarliestPayoutDate = p.expectedDate;
      }
    }
  }

  // Adjust payout delay on cloned payouts
  if (params.payoutDelayDays && params.payoutDelayDays > 0) {
    for (const p of modifiedInput.payouts) {
      if (p.expectedDate) {
        p.expectedDate = addDays(p.expectedDate, params.payoutDelayDays);
      }
    }
  }

  // C. Add one-time hypothetical expense / income (and optional early commitment payment)
  const todayISO = params.todayISO || todayLocalISO();
  const eventDate = params.oneTimeEventDate || todayISO;
  const simNowISO = new Date().toISOString();

  if (params.payCommitmentEarlyId) {
    const idx = modifiedInput.commitments.findIndex((c) => c.id === params.payCommitmentEarlyId);
    if (idx !== -1) {
      const [earlyComm] = modifiedInput.commitments.splice(idx, 1);
      modifiedInput.transactionsSinceCheckin.push({
        id: `sim-early-comm-${earlyComm.id}`,
        type: "expense",
        amount: earlyComm.amount,
        ownership: "mine",
        expenseType: "living",
        payoutId: null,
        date: eventDate,
        createdAt: simNowISO,
      });
    }
  }

  if (params.oneTimeExpensePaise && params.oneTimeExpensePaise > 0) {
    modifiedInput.transactionsSinceCheckin.push({
      id: "sim-expense-1",
      type: "expense",
      amount: params.oneTimeExpensePaise,
      ownership: "mine",
      expenseType: "living",
      payoutId: null,
      date: eventDate,
      createdAt: simNowISO,
    });
  }

  if (params.oneTimeIncomePaise && params.oneTimeIncomePaise > 0) {
    modifiedInput.transactionsSinceCheckin.push({
      id: "sim-income-1",
      type: "income",
      amount: params.oneTimeIncomePaise,
      ownership: "mine",
      expenseType: null,
      payoutId: null,
      date: eventDate,
      createdAt: simNowISO,
    });
  }

  // D. Compute expected-income shift basis WITHOUT altering confirmedBalancePaise
  let expectedIncomeBasis = 0;
  let earliestPayoutDate: ISODate | null = null;
  for (const p of modifiedInput.payouts) {
    if (p.status === "cancelled" || p.status === "settled" || p.status === "unearned") continue;
    const rem = Math.max(0, (p.expected ?? 0) - (p.received ?? 0));
    if (rem > 0) {
      expectedIncomeBasis += rem;
      if (p.expectedDate && (!earliestPayoutDate || p.expectedDate < earliestPayoutDate)) {
        earliestPayoutDate = p.expectedDate;
      }
    }
  }
  if (expectedIncomeBasis === 0 && params.expectedIncomeBasisPaise && params.expectedIncomeBasisPaise > 0) {
    expectedIncomeBasis = params.expectedIncomeBasisPaise;
  }

  const hasIncomeShift = Boolean(params.incomeChangePercent && params.incomeChangePercent !== 0);
  const projectedIncomeDeltaPaise =
    hasIncomeShift && expectedIncomeBasis > 0
      ? Math.round(expectedIncomeBasis * (params.incomeChangePercent! / 100))
      : 0;

  // 3. Calculate simulated runway (confirmed cash remains strictly separated from forecasted income)
  const simulatedBalanceRes = calculateConfirmedBalance(modifiedInput);
  const simulatedRunway = calculateDailyRunway(modifiedInput);

  const simulatedConfirmedPaise = simulatedBalanceRes.confirmedBalancePaise ?? 0;
  const simulatedProjections = simulatedRunway.projections.map((entry) => ({ ...entry }));

  let simulatedFirstShortfall = simulatedRunway.firstShortfallDate;
  let simulatedFirstBufferShortfall = simulatedRunway.firstBufferShortfallDate ?? null;
  let simulatedRunwayDays = simulatedRunway.runwayDays ?? 0;

  // When payoutDelayDays > 0 and an expected payout was scheduled within the horizon,
  // simulate the cash gap during the delay window (between original date and delayed date)
  // without mutating confirmedBalancePaise.
  const delayGapPaise =
    params.payoutDelayDays && params.payoutDelayDays > 0 && originalExpectedBasis > 0 && originalEarliestPayoutDate
      ? originalExpectedBasis
      : 0;

  if ((projectedIncomeDeltaPaise !== 0 || delayGapPaise > 0) && simulatedProjections.length > 0) {
    const startIdx = earliestPayoutDate
      ? Math.max(0, simulatedProjections.findIndex((d) => d.date >= earliestPayoutDate!))
      : 0;
    const origIdx = originalEarliestPayoutDate
      ? simulatedProjections.findIndex((d) => d.date >= originalEarliestPayoutDate!)
      : -1;
    const delayedIdx =
      originalEarliestPayoutDate && params.payoutDelayDays
        ? simulatedProjections.findIndex((d) => d.date >= addDays(originalEarliestPayoutDate!, params.payoutDelayDays!))
        : -1;
    const safeBuffer = simulatedRunway.safeRunwayBufferPaise ?? 0;

    simulatedFirstShortfall = null;
    simulatedFirstBufferShortfall = null;
    let coveredDays = 0;
    let hitZero = false;

    for (let i = 0; i < simulatedProjections.length; i++) {
      if (projectedIncomeDeltaPaise !== 0 && i >= startIdx) {
        simulatedProjections[i].closingBalancePaise += projectedIncomeDeltaPaise;
        if (i > startIdx) {
          simulatedProjections[i].openingBalancePaise += projectedIncomeDeltaPaise;
        }
      }
      // During [origIdx, delayedIdx), the expected payout has NOT arrived yet -> cash is lower by delayGapPaise
      if (delayGapPaise > 0 && origIdx !== -1 && i >= origIdx && (delayedIdx === -1 || i < delayedIdx)) {
        simulatedProjections[i].closingBalancePaise -= delayGapPaise;
        if (i > origIdx) {
          simulatedProjections[i].openingBalancePaise -= delayGapPaise;
        }
      }
      const close = simulatedProjections[i].closingBalancePaise;
      if (!hitZero && close < 0) {
        hitZero = true;
        simulatedFirstShortfall = simulatedProjections[i].date;
      }
      if (!hitZero) {
        coveredDays++;
      }
      if (safeBuffer > 0 && simulatedFirstBufferShortfall === null && close < safeBuffer) {
        simulatedFirstBufferShortfall = simulatedProjections[i].date;
      }
    }
    simulatedRunwayDays = coveredDays;
  }

  const simulatedLastEntry = simulatedProjections[simulatedProjections.length - 1];
  const simulatedClosingPaise = simulatedLastEntry
    ? simulatedLastEntry.closingBalancePaise
    : simulatedConfirmedPaise + projectedIncomeDeltaPaise;

  const deltaClosingBalancePaise = simulatedClosingPaise - baselineClosingPaise;
  const runwayDaysDelta = simulatedRunwayDays - baselineRunwayDays;

  // 4. Generate plain-English explanation
  const parts: string[] = [];
  if (hasIncomeShift) {
    if (expectedIncomeBasis > 0) {
      parts.push(`expected income changes by ${params.incomeChangePercent! > 0 ? "+" : ""}${params.incomeChangePercent}%`);
    } else {
      parts.push("no expected payouts or forecast basis available for income shift");
    }
  }
  if (params.dailySpendingChangePaise) {
    const dir = params.dailySpendingChangePaise < 0 ? "spending ₹" + Math.abs(params.dailySpendingChangePaise / 100) + " less/day" : "spending ₹" + (params.dailySpendingChangePaise / 100) + " more/day";
    parts.push(dir);
  }
  if (params.oneTimeExpensePaise) {
    parts.push(`unexpected expense of ₹${params.oneTimeExpensePaise / 100}`);
  }
  if (params.payoutDelayDays) {
    parts.push(`payouts delayed by ${params.payoutDelayDays} days`);
  }
  if (params.payCommitmentEarlyId) {
    parts.push("paying an upcoming commitment early");
  }

  const scenarioDesc = parts.length > 0 ? parts.join(", ") : "custom adjustments";
  let impactDesc = "";
  if (runwayDaysDelta > 0) {
    impactDesc = `extends your financial runway by ${runwayDaysDelta} day(s).`;
  } else if (runwayDaysDelta < 0) {
    impactDesc = `shortens your financial runway by ${Math.abs(runwayDaysDelta)} day(s).`;
  } else {
    impactDesc = `changes your closing balance by ${deltaClosingBalancePaise >= 0 ? "+" : ""}₹${(deltaClosingBalancePaise / 100).toLocaleString("en-IN")}.`;
  }

  const explanation = `If ${scenarioDesc}, this ${impactDesc}`;

  return {
    isHypothetical: true,
    baseline: {
      confirmedBalancePaise: baselineConfirmedPaise,
      closingBalancePaise: baselineClosingPaise,
      runwayDays: baselineRunwayDays,
      firstShortfallDate: baselineRunway.firstShortfallDate,
      firstBufferShortfallDate: baselineRunway.firstBufferShortfallDate ?? null,
    },
    simulated: {
      confirmedBalancePaise: simulatedConfirmedPaise,
      closingBalancePaise: simulatedClosingPaise,
      runwayDays: simulatedRunwayDays,
      firstShortfallDate: simulatedFirstShortfall,
      firstBufferShortfallDate: simulatedFirstBufferShortfall,
    },
    deltaClosingBalancePaise,
    runwayDaysDelta,
    explanation,
  };
}
