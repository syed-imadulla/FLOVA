// =====================================================================
// FLOVA 2.0 | Shared Financial Intelligence React Hook (Sprint 6B)
// Single coordinated loader + memoized composition layer for HomeScreen,
// InsightsScreen, MoneyScreen, and WishScreen.
// =====================================================================

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "../auth/useSession";
import { useDataVersion } from "../data/DataVersionProvider";
import { todayLocalISO } from "../data/dates";
import { addDays } from "../engine";
import { monthRange } from "../engine/monthSummary";
import { listTransactions, loadRunwayInput } from "../services/data";
import { listGroupExpenses } from "../services/groupExpenses";
import { listWishGoals } from "../services/wish";
import { deriveProtectionHorizon } from "../engine/adaptiveBuffer";
import type { IncomeSwingResult } from "../stability/incomeSwing";
import { STABILITY_HISTORY_DAYS } from "../stability/useStabilityData";
import { computeLeanWeekReservedPaise, learnSwingFromTransactions } from "../stability/weekPattern";
import type {
  GroupExpense,
  ISODate,
  Paise,
  RunwayInput,
  Transaction,
  WishGoal,
} from "../types/contracts";
import type { Wish } from "../wish/types";
import { getActiveWish } from "../wish/wishService";
import {
  composeFinancialIntelligence,
  type FinancialIntelligenceSnapshot,
  type FinancialIntelligenceStatus,
} from "./financialIntelligence";

export {
  composeFinancialIntelligence,
  type FinancialIntelligenceSnapshot,
  type FinancialIntelligenceStatus,
} from "./financialIntelligence";
export {
  FINANCIAL_TERMS,
  formatFinancialAmount,
  type FinancialTermDefinition,
  type FinancialTermKey,
} from "./financialTerminology";

export interface UseFinancialIntelligenceOptions {
  horizonDays?: number;
  dailyRepaymentBudgetPaise?: Paise;
  explicitReservedGoalsPaise?: Paise;
  explicitWishReservationsById?: Record<string, Paise>;
  conservativeFallbackDays?: number;
  month?: string;
}

const HISTORY_TX_LIMIT = 1000;

interface LoadedIntelligenceState {
  runwayInput: RunwayInput;
  monthTransactions: Transaction[];
  historyTransactions: Transaction[];
  /** Last 63 days of own transactions (Phase 4 income-swing learning). */
  stabilityTransactions: Transaction[];
  isPartialHistory: boolean;
  wishGoals: WishGoal[];
  localWish: Wish | null;
  creditorNamesById: Record<string, string>;
  todayISO: ISODate;
}

export interface UseFinancialIntelligenceResult {
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  status: FinancialIntelligenceStatus | "loading";
  data: FinancialIntelligenceSnapshot | null;
  rawInput: RunwayInput | null;
  /** Recent own transactions (30-day history plus current month); null while loading. */
  transactions: Transaction[] | null;
  /** Persistent savings goals (used by stability pot and wish). */
  wishGoals: WishGoal[];
  reload: () => Promise<void>;
}

export { computeLeanWeekReservedPaise };

function buildCreditorNameMap(
  runwayInput: RunwayInput,
  groupExpenses: GroupExpense[]
): Record<string, string> {
  const namesByPersonId: Record<string, string> = {};
  for (const debt of runwayInput.peerDebts ?? []) {
    if (debt.personId && debt.personName) {
      namesByPersonId[debt.personId] = debt.personName;
    }
  }
  const map: Record<string, string> = { ...namesByPersonId };
  for (const exp of groupExpenses) {
    if (!exp.paid_by_self && exp.paid_by_person_id) {
      const name = namesByPersonId[exp.paid_by_person_id];
      if (name) map[exp.id] = name;
    }
  }
  return map;
}

export function useFinancialIntelligence(
  options: UseFinancialIntelligenceOptions = {}
): UseFinancialIntelligenceResult {
  const { user } = useSession();
  const userId = user?.id;
  const { version } = useDataVersion();

  const [loaded, setLoaded] = useState<LoadedIntelligenceState | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const reqRef = useRef(0);
  const hasLoadedRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    if (!userId) {
      reqRef.current++;
      hasLoadedRef.current = false;
      if (mountedRef.current) {
        setLoaded(null);
        setLoading(false);
        setRefreshing(false);
        setError(null);
      }
      return;
    }

    const reqId = ++reqRef.current;
    setError(null);
    if (hasLoadedRef.current) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    const todayISO = todayLocalISO();
    const activeMonth = options.month ?? todayISO.slice(0, 7);
    const { from: monthFrom, to: monthTo } = monthRange(activeMonth);
    const historyFrom = addDays(todayISO, -30);
    // Phase 4: 8 completed weeks + this week, to learn how much income really swings.
    const stabilityFrom = addDays(todayISO, -STABILITY_HISTORY_DAYS);
    const fetchFrom = stabilityFrom < monthFrom ? stabilityFrom : monthFrom;
    const fetchTo = todayISO > monthTo ? todayISO : monthTo;

    try {
      const [runwayInput, fetchedTransactions, wishGoals, groupExpenses] =
        await Promise.all([
          loadRunwayInput(),
          listTransactions({ from: fetchFrom, to: fetchTo, limit: HISTORY_TX_LIMIT }),
          listWishGoals().catch(() => [] as WishGoal[]),
          listGroupExpenses().catch(() => [] as GroupExpense[]),
        ]);

      const monthTransactions = fetchedTransactions.filter(
        (t) => t.transaction_date >= monthFrom && t.transaction_date <= monthTo
      );
      const historyTransactions = fetchedTransactions.filter(
        (t) => t.transaction_date >= historyFrom && t.transaction_date <= todayISO
      );
      const isPartialHistory = fetchedTransactions.length >= HISTORY_TX_LIMIT;
      const stabilityTransactions = fetchedTransactions.filter(
        (t) => t.transaction_date >= stabilityFrom && t.transaction_date <= todayISO
      );

      let localWish: Wish | null = null;
      if (wishGoals.length === 0) {
        localWish = await getActiveWish(userId).catch(() => null);
      }

      if (!mountedRef.current || reqId !== reqRef.current) return;

      hasLoadedRef.current = true;
      setLoaded({
        runwayInput,
        monthTransactions,
        historyTransactions,
        stabilityTransactions,
        isPartialHistory,
        wishGoals,
        localWish,
        creditorNamesById: buildCreditorNameMap(runwayInput, groupExpenses),
        todayISO,
      });
    } catch (err) {
      if (!mountedRef.current || reqId !== reqRef.current) return;
      hasLoadedRef.current = false;
      setLoaded(null);
      setError(
        err instanceof Error
          ? err.message
          : "Failed to load financial intelligence"
      );
    } finally {
      if (mountedRef.current && reqId === reqRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [userId, options.month]);

  useEffect(() => {
    void load();
  }, [load, version]);

  // Phase 4: protection days learned from real gaps between earning days. Only ever adds days
  // to the work-profile default (engine deriveProtectionHorizon), capped at 18.
  const incomeSwing = useMemo<IncomeSwingResult | null>(() => {
    if (!loaded) return null;
    const p = loaded.runwayInput.profile;
    return learnSwingFromTransactions({
      transactions: loaded.stabilityTransactions,
      todayISO: loaded.todayISO,
      dailyEssentialCostPaise: (p.dailyLivingEstimate ?? 0) + (p.dailyWorkEstimate ?? 0),
      profileProtectionDays: deriveProtectionHorizon({
        workProfile: p.workProfile,
        incomeVariability: p.incomeVariability,
      }),
    });
  }, [loaded]);

  const data = useMemo<FinancialIntelligenceSnapshot | null>(() => {
    if (!loaded || error) return null;
    const effectiveReservedGoalsPaise =
      options.explicitReservedGoalsPaise ?? computeLeanWeekReservedPaise(loaded.wishGoals);
    return composeFinancialIntelligence({
      runwayInput: loaded.runwayInput,
      monthTransactions: loaded.monthTransactions,
      historyTransactions: loaded.historyTransactions,
      isPartialHistory: loaded.isPartialHistory,
      wishGoals: loaded.wishGoals,
      localWish: loaded.localWish,
      explicitReservedGoalsPaise: effectiveReservedGoalsPaise,
      explicitWishReservationsById: options.explicitWishReservationsById,
      dailyRepaymentBudgetPaise: options.dailyRepaymentBudgetPaise,
      creditorNamesById: loaded.creditorNamesById,
      todayISO: loaded.todayISO,
      horizonDays: options.horizonDays,
      conservativeFallbackDays:
        options.conservativeFallbackDays ??
        (incomeSwing?.status === "ready" ? incomeSwing.learnedProtectionDays : undefined),
    });
  }, [
    incomeSwing,
    loaded,
    error,
    options.explicitReservedGoalsPaise,
    options.explicitWishReservationsById,
    options.dailyRepaymentBudgetPaise,
    options.horizonDays,
    options.conservativeFallbackDays,
  ]);

  // Recent own transactions (30-day history plus the whole current month), for read-only agents.
  const transactions = useMemo(() => {
    if (!loaded || error) return null;
    const byId = new Map<string, (typeof loaded.historyTransactions)[number]>();
    for (const t of [...loaded.historyTransactions, ...loaded.monthTransactions]) byId.set(t.id, t);
    return [...byId.values()];
  }, [loaded, error]);

  const status: FinancialIntelligenceStatus | "loading" = loading
    ? "loading"
    : error || !data
      ? "unavailable"
      : data.status;

  return {
    loading,
    refreshing,
    error,
    status,
    data,
    rawInput: loaded?.runwayInput ?? null,
    transactions,
    wishGoals: loaded?.wishGoals ?? [],
    reload: load,
  };
}
