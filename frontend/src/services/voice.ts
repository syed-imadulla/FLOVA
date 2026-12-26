// =====================================================================
// FLOVA Voice Service (Owner: M1)
// Connects frontend to Supabase Edge Function 'process-voice'.
// Zero API keys in frontend code. Server-side Groq Whisper + Llama 3.3.
// Includes deterministic financial query resolution using M3 runway engine.
// Graceful fallback to local extraction if Edge Function is offline.
// =====================================================================

import { supabase } from "../lib/supabase";
import { formatINR, toPaise } from "../lib/money";
import { calculateConfirmedBalance } from "../engine/balance";
import { extractTransaction } from "../voice/extractTransaction";
import {
  executeFinancialTool,
  formatSlowWeekAnswer,
  type DebtOverviewToolData,
  type SafeToSpendToolData,
  type SlowWeekStatusToolData,
  type WhatIfScenarioToolData,
  type WishStatusToolData,
} from "../ai/financialTools";
import type { FinancialIntelligenceSnapshot } from "../app/financialIntelligence";
import { parseSlowWeekCommand } from "../stability/slowWeekCommand";
import type { MoneyAllocationResult } from "../app/moneyAllocation";
import type {
  ExtractedQueryData,
  DebtSettlement,
  GroupExpenseSplit,
  LoanWithKisht,
  FinancialExtractionDTO,
  PeerDebt,
  Transaction,
  WishGoal,
  RunwayInput,
  VoiceTransactionCandidate,
} from "../types/contracts";
import type { ProcessedRunway } from "../runway/adapter";

export interface VoiceProcessInput {
  audioBlob?: Blob;
  mimeType?: string;
  text?: string;
  candidateId?: string;
  language?: string;
  conversationId?: string;
  pendingAction?: {
    candidateId: string;
    type: string;
    amount: string;
    category: string;
    expenseType: string;
  };
}

export interface VoiceProcessResult {
  transcript: string;
  extraction: FinancialExtractionDTO;
  candidate: VoiceTransactionCandidate | null;
  candidates?: VoiceTransactionCandidate[];
  stt_provider?: "indicconformer" | "whisper" | "manual_text";
  turn_action?: {
    action_intent: "create" | "correct" | "clarify" | "cancel" | "confirm" | "unknown";
    explicit_confirmation: boolean;
  };
  source: "edge_function" | "local_fallback";
  /** Why the online helper was not used, in plain words; only on local_fallback. */
  offlineReason?: string;
}

/** Plain words for why process-voice failed: the limit, the network, or the server. */
async function describeEdgeFailure(error: unknown): Promise<string> {
  const ctx = (error as { context?: Response } | null)?.context;
  let status = 0;
  let body: { error?: string; code?: string; reason?: string; retryAfter?: number } = {};
  if (ctx && typeof ctx === "object" && "status" in ctx) {
    status = Number(ctx.status) || 0;
    try {
      body = await ctx.clone().json();
    } catch {
      body = {};
    }
  }
  if (status === 429 || body.code === "RATE_LIMIT_EXCEEDED") {
    if (body.reason === "daily_window_exceeded") return "Today's AI limit is used up. Basic matching works until tomorrow.";
    const mins = Math.max(1, Math.ceil((Number(body.retryAfter) || 60) / 60));
    return `Too many requests in a short time. FLOVA AI is back in about ${mins} minute${mins === 1 ? "" : "s"}.`;
  }
  if (status === 401) return "Your sign-in expired. Sign out and sign in again to use FLOVA AI.";
  if (status === 0) return "No internet connection, or the server could not be reached.";
  if (body.error) return `FLOVA AI server error (${status}): ${body.error}`;
  return `FLOVA AI server error (${status}).`;
}

export interface QueryResolutionResult {
  queryType: string;
  answer: string;
  details: string[];
  status: "CONFIRMED" | "INSUFFICIENT_INFORMATION" | "NO_DATA";
  confirmedBalanceRupees?: string | null;
  runwayDays?: number | null;
  shortfallDate?: string | null;
  shortfallAmountRupees?: string | null;
  allocationResult?: MoneyAllocationResult | null;
}

/**
 * Converts a Blob to a base64 Data URL string.
 */
export async function blobToBase64(blob: Blob): Promise<string> {
  if (typeof FileReader !== "undefined") {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = reader.result as string;
        resolve(res);
      };
      reader.onerror = (err) => reject(err);
      reader.readAsDataURL(blob);
    });
  } else if (typeof blob.arrayBuffer === "function") {
    const arrayBuf = await blob.arrayBuffer();
    const bytes = new Uint8Array(arrayBuf);
    let binary = "";
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    const b64 = typeof btoa === "function" ? btoa(binary) : (globalThis as any).Buffer?.from(arrayBuf).toString("base64");
    return `data:${blob.type || "audio/webm"};base64,${b64}`;
  } else {
    throw new Error("No Blob conversion mechanism available in this runtime.");
  }
}

/**
 * Processes spoken audio or typed text via the secure 'process-voice' Edge Function.
 * If unconfigured or offline, gracefully falls back to local extraction pattern matching.
 */
function slowWeekExtraction(text: string): FinancialExtractionDTO | null {
  const cmd = parseSlowWeekCommand(text);
  if (!cmd) return null;
  return {
    entry_intent: cmd.action === "keep" ? "slow_week_keep" : "slow_week_use",
    action_intent: "create",
    slow_week_action: { action: cmd.action, amount: cmd.amountRupees },
  } as unknown as FinancialExtractionDTO;
}

export async function processVoice(input: VoiceProcessInput): Promise<VoiceProcessResult> {
  const candidateId = input.candidateId || (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `cand-${Date.now()}`);

  let audioBase64: string | undefined = undefined;
  if (input.audioBlob) {
    try {
      audioBase64 = await blobToBase64(input.audioBlob);
    } catch (err) {
      console.warn("Failed to convert audio blob to base64, proceeding with text fallback if available:", err);
    }
  }

  let offlineReason: string | undefined;
  // 1. Attempt invocation via Supabase Edge Function
  if (audioBase64 || (input.text && input.text.trim())) {
    try {
      const { data, error } = await supabase.functions.invoke("process-voice", {
        body: {
          audioBase64,
          mimeType: input.mimeType || input.audioBlob?.type || "audio/webm",
          text: input.text?.trim(),
          candidateId,
          language: input.language,
          conversationId: input.conversationId,
          pendingAction: input.pendingAction,
        },
        // Transcribe (≤25 s) + understand (≤20 s) on the server; past that, fall back to the phone's parser.
        timeout: 50_000,
      });

      const validGateway =
        !error &&
        data &&
        typeof data === "object" &&
        data.extraction &&
        typeof data.extraction === "object" &&
        typeof data.extraction.entry_intent === "string";

      if (validGateway) {
        const transcript: string = data.transcript || input.text || "";
        // "Keep 1000 for slow week" / "use 500 from slow week money": the amount is taken from the
        // user's own words, and the result is only an offer that the user must confirm.
        const slowWeekLocal =
          data.extraction.entry_intent === "slow_week_keep" || data.extraction.entry_intent === "slow_week_use"
            ? null
            : slowWeekExtraction(transcript);
        if (slowWeekLocal) {
          return {
            transcript,
            extraction: slowWeekLocal,
            candidate: null,
            stt_provider: data.stt_provider,
            source: "edge_function",
          };
        }
        return {
          transcript,
          extraction: data.extraction,
          candidate: data.candidate || (data.candidates && data.candidates[0]) || null,
          candidates: data.candidates || (data.candidate ? [data.candidate] : undefined),
          stt_provider: data.stt_provider,
          turn_action: data.turn_action,
          source: "edge_function",
        };
      }
      if (error) {
        offlineReason = await describeEdgeFailure(error);
        console.warn("Edge Function process-voice returned error, falling back to local extractor:", offlineReason);
      } else {
        offlineReason = "FLOVA AI sent back an answer the app could not read.";
      }
    } catch (err) {
      offlineReason = await describeEdgeFailure(err);
      console.warn("Failed to call Edge Function process-voice, falling back to local extractor:", offlineReason);
    }
  }

  // 2. Graceful Local Fallback (ensures demo reliability under unstable network)
  const fallbackText = input.text?.trim() || "";

  // Slow-week keep / use commands are parsed deterministically (also when offline).
  const slowWeekLocal = slowWeekExtraction(fallbackText);
  if (slowWeekLocal) {
    return {
      transcript: fallbackText,
      extraction: slowWeekLocal,
      candidate: null,
      source: "local_fallback",
      offlineReason,
    };
  }

  if (/\b(slow\s*week|buffer)\b|agla\s*hafta|kam\s*kamai|धीमे\s*हफ्ते/i.test(fallbackText)) {
    return {
      transcript: fallbackText,
      extraction: {
        entry_intent: "financial_query",
        action_intent: "unknown",
        financial_query: { query_type: "slow_week_status", target_date: null, target_entity: null, scenario_params: null },
      } as unknown as FinancialExtractionDTO,
      candidate: null,
      source: "local_fallback",
      offlineReason,
    };
  }

  const repayEn = fallbackText.match(/paid\s+back\s+(\d+(?:\.\d{1,2})?)\s+to\s+(.+)/i);
  const repayHi = fallbackText.match(/(.+?)\s+ko\s+(\d+(?:\.\d{1,2})?)\s+wapas\s+diye/i);
  const repayKn = fallbackText.match(/(.+?)\s+(\d+(?:\.\d{1,2})?)\s+ವಾಪಸ್\s+ಕೊಟ್ಟೆ/i);
  if (repayEn || repayHi || repayKn) {
    const amt = Number(repayEn ? repayEn[1] : repayHi ? repayHi[2] : repayKn![2]);
    const rawName = (repayEn ? repayEn[2] : repayHi ? repayHi[1] : repayKn![1])
      .replace(/ಗೆ$/u, "")
      .trim();
    if (Number.isFinite(amt) && amt > 0 && amt <= 1000000) {
      return {
        transcript: fallbackText,
        extraction: {
          entry_intent: "debt_repayment",
          action_intent: "create",
          debt_repayment_action: { amount: amt, person_name: rawName || null },
        } as unknown as FinancialExtractionDTO,
        candidate: null,
        source: "local_fallback",
        offlineReason,
      };
    }
  }

  const localDTO = extractTransaction(fallbackText, input.language);

  const localCandidates: VoiceTransactionCandidate[] = [];
  const localTxList = Array.isArray(localDTO.transactions) && localDTO.transactions.length > 0
    ? localDTO.transactions
    : localDTO.transaction ? [localDTO.transaction] : [];

  if (localDTO.entry_intent === "transaction" && localTxList.length > 0) {
    for (let i = 0; i < localTxList.length; i++) {
      const tx = localTxList[i];
      let amountPaise: number | null = null;
      if (tx.amount) {
        try {
          amountPaise = toPaise(tx.amount);
        } catch {
          amountPaise = null;
        }
      }

      const missingFields: string[] = [];
      if (amountPaise === null) missingFields.push("amount");
      if (!tx.type) missingFields.push("type");
      if (tx.type === "expense" && (!tx.ownership || tx.ownership === "mine") && !tx.expense_type) {
        missingFields.push("expenseType");
      }

      const candId =
        i === 0
          ? candidateId
          : typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `${candidateId}-${i}`;

      localCandidates.push({
        id: candId,
        transcript: fallbackText,
        type: tx.type,
        amountPaise,
        category: tx.category || (tx.type === "income" ? "earnings" : "other"),
        expenseType: tx.expense_type,
        date: tx.date,
        ownership: tx.ownership || "mine",
        confidence: localDTO.metadata.certainty,
        needsReview: missingFields.length > 0 || localDTO.metadata.clarification_required,
        missingFields,
      });
    }
  }

  return {
    transcript: fallbackText,
    extraction: localDTO,
    candidate: localCandidates[0] || null,
    candidates: localCandidates.length > 0 ? localCandidates : undefined,
    source: "local_fallback",
    offlineReason,
  };
}

/**
 * Deterministically resolves natural language financial queries using authenticated
 * database inputs and the M3 deterministic runway engine.
 * The LLM only classifies the intent; balance calculations and shortfall checks are 100% deterministic.
 */
/** Optional data for answers that need more than the snapshot (slow-week status). */
export interface ResolveFinancialQueryExtra {
  transactions?: Transaction[];
  wishGoals?: WishGoal[];
  peerDebts?: PeerDebt[];
  debtSettlements?: DebtSettlement[];
  groupSplits?: GroupExpenseSplit[];
  loans?: LoanWithKisht[];
  lang?: string;
}

export function resolveFinancialQuery(
  query: ExtractedQueryData,
  runwayInput: RunwayInput | null,
  processedRunway: ProcessedRunway | null,
  snapshot: FinancialIntelligenceSnapshot | null = null,
  userId: string | null = "local-session",
  extra: ResolveFinancialQueryExtra = {}
): QueryResolutionResult {
  const queryType = query.query_type || "general";
  const toolCtx = {
    userId,
    snapshot,
    runwayInput,
    ...(extra.transactions ? { transactions: extra.transactions } : {}),
    ...(extra.wishGoals ? { wishGoals: extra.wishGoals } : {}),
    ...(extra.peerDebts ? { peerDebts: extra.peerDebts } : {}),
    ...(extra.debtSettlements ? { debtSettlements: extra.debtSettlements } : {}),
    ...(extra.groupSplits ? { groupSplits: extra.groupSplits } : {}),
    ...(extra.loans ? { loans: extra.loans } : {}),
  };

  if (queryType === "safe_to_spend") {
    const res = executeFinancialTool("get_safe_to_spend", {}, toolCtx);
    if (!res.ok) {
      return { queryType, status: "INSUFFICIENT_INFORMATION", answer: res.error, details: [] };
    }
    const d = res.data as SafeToSpendToolData;
    if (res.status !== "ready" || d.safeToSpendPaise === null || d.confirmedCashPaise === null) {
      return {
        queryType,
        status: "INSUFFICIENT_INFORMATION",
        answer: "Complete a balance check-in first so FLOVA can calculate your Safe-to-Spend.",
        details: d.missingInputs.length ? [`Missing: ${d.missingInputs.join(", ")}`] : [],
      };
    }
    return {
      queryType,
      status: "CONFIRMED",
      answer: `Your Safe-to-Spend is ${formatINR(d.safeToSpendPaise)}${d.safeToSpendThisWeekPaise !== null ? ` (this week: ${formatINR(d.safeToSpendThisWeekPaise)})` : ""}.`,
      details: [
        `Confirmed cash: ${formatINR(d.confirmedCashPaise)} (excludes expected payouts and receivables)`,
        ...(d.dailyAllowancePaise !== null ? [`Daily allowance: ${formatINR(d.dailyAllowancePaise)}/day`] : []),
        ...d.explanation.slice(0, 3),
      ],
      confirmedBalanceRupees: formatINR(d.confirmedCashPaise),
    };
  }

  if (queryType === "wish_status") {
    const res = executeFinancialTool("get_wish_status", {}, toolCtx);
    if (!res.ok) {
      return { queryType, status: "INSUFFICIENT_INFORMATION", answer: res.error, details: [] };
    }
    const d = res.data as WishStatusToolData;
    if (res.status === "unavailable") {
      return {
        queryType,
        status: "INSUFFICIENT_INFORMATION",
        answer: "WISH goal details are unavailable right now. Complete a check-in or refresh your goals.",
        details: [d.recommendationExplanation],
      };
    }
    return {
      queryType,
      status: res.status === "ready" ? "CONFIRMED" : "NO_DATA",
      answer:
        d.goals.length === 0
          ? "You haven't created any WISH savings goals yet."
          : `You have ${d.activeCount} active WISH goal(s) with ${formatINR(d.totalSavedPaise)} saved toward ${formatINR(d.totalTargetPaise)}.`,
      details: [
        d.recommendationExplanation,
        "Goal progress does not move cash or bank balances unless explicitly reserved.",
      ],
    };
  }

  if ((queryType as string) === "slow_week_status") {
    const res = executeFinancialTool("get_slow_week_status", {}, toolCtx);
    if (!res.ok) {
      return { queryType, status: "INSUFFICIENT_INFORMATION", answer: res.error, details: [] };
    }
    const d = res.data as SlowWeekStatusToolData;
    if (res.status === "unavailable") {
      return {
        queryType,
        status: "INSUFFICIENT_INFORMATION",
        answer: "Slow-week status is unavailable right now. Complete a check-in first.",
        details: [],
      };
    }
    return {
      queryType,
      status: "CONFIRMED",
      answer: formatSlowWeekAnswer(d, extra.lang === "hi" ? "hi" : "en"),
      details: [
        `Normal week: ${formatINR(d.normalWeekPaise)} · This week: ${formatINR(d.thisWeekEarnedPaise)}`,
      ],
    };
  }

  if (queryType === "debt_overview") {
    const res = executeFinancialTool("get_debt_overview", {}, toolCtx);
    if (!res.ok) {
      return { queryType, status: "INSUFFICIENT_INFORMATION", answer: res.error, details: [] };
    }
    const d = res.data as DebtOverviewToolData;
    if (res.status === "unavailable") {
      return {
        queryType,
        status: "INSUFFICIENT_INFORMATION",
        answer: "Debt and receivable details are unavailable until your financial profile loads.",
        details: [],
      };
    }
    return {
      queryType,
      status: "CONFIRMED",
      answer: `You owe ${formatINR(d.youOweTotalPaise)}, and ${formatINR(d.totalReceivablesPaise)} is owed to you.`,
      details: [
        `Peer debt liability: ${formatINR(d.peerDebtLiabilityPaise)} · Group liability: ${formatINR(d.groupLiabilityPaise)}`,
        ...(d.loansLeftPaise > 0
          ? [
              `Loans: ${formatINR(d.loansLeftPaise)} left${d.loansInterestLeftPaise > 0 ? ` (${formatINR(d.loansInterestLeftPaise)} of it interest)` : ""}${d.nextKishtDue ? `, next kisht ${formatINR(d.nextKishtPaise)} on ${d.nextKishtDue}` : ""}`,
            ]
          : []),
        `Debt pressure: ${d.debtPressureLevel}`,
        "Receivables are kept separate and never counted as available cash.",
      ],
    };
  }

  if (queryType === "what_if") {
    const sp = query.scenario_params;
    const rawArgs: Record<string, number> = {};
    if (sp?.income_change_percent !== undefined && sp.income_change_percent !== null) {
      rawArgs.incomeChangePercent = sp.income_change_percent;
    }
    if (sp?.payout_delay_days !== undefined && sp.payout_delay_days !== null) {
      rawArgs.payoutDelayDays = sp.payout_delay_days;
    }
    if (sp?.one_time_expense_rupees !== undefined && sp.one_time_expense_rupees !== null) {
      rawArgs.oneTimeExpensePaise = Math.round(sp.one_time_expense_rupees * 100);
    }
    if (sp?.one_time_income_rupees !== undefined && sp.one_time_income_rupees !== null) {
      rawArgs.oneTimeIncomePaise = Math.round(sp.one_time_income_rupees * 100);
    }
    if (Object.keys(rawArgs).length === 0) {
      return {
        queryType,
        status: "INSUFFICIENT_INFORMATION",
        answer: "Tell me what change you want to test, like a ₹1,000 expense or a 5-day payout delay.",
        details: ["Hypothetical scenarios never modify your real transactions or balances."],
      };
    }
    const res = executeFinancialTool("run_what_if_scenario", rawArgs, toolCtx);
    if (!res.ok) {
      return { queryType, status: "INSUFFICIENT_INFORMATION", answer: res.error, details: [] };
    }
    const d = res.data as WhatIfScenarioToolData;
    if (res.status !== "ready") {
      return {
        queryType,
        status: "INSUFFICIENT_INFORMATION",
        answer: d.explanation,
        details: ["Complete a balance check-in before running hypothetical scenarios."],
      };
    }
    return {
      queryType,
      status: "CONFIRMED",
      answer: `Hypothetical scenario: ${d.simulatedRunwayDays} days of runway (baseline ${d.baselineRunwayDays} days), ending balance ${formatINR(d.simulatedClosingBalancePaise)}.`,
      details: [
        d.explanation,
        "Strictly hypothetical — does not change your real balance or transactions.",
      ],
      runwayDays: d.simulatedRunwayDays,
    };
  }

  if (!runwayInput || !runwayInput.latestCheckin) {
    return {
      queryType,
      status: "INSUFFICIENT_INFORMATION",
      answer: "No balance check-in found. Please complete a balance check-in first to verify your cash in hand and bank balance.",
      details: ["A verified check-in baseline is required before calculating balances or runway."],
    };
  }

  // 1. Calculate confirmed balance deterministically via M3 balance engine
  const balanceResult = calculateConfirmedBalance(runwayInput);
  const confirmedBalancePaise = balanceResult.confirmedBalancePaise;
  const confirmedRupees = confirmedBalancePaise !== null ? formatINR(confirmedBalancePaise) : null;

  // 2. Query: Balance Check
  if (queryType === "balance_check") {
    if (balanceResult.status !== "CONFIRMED" || confirmedBalancePaise === null) {
      return {
        queryType,
        status: "INSUFFICIENT_INFORMATION",
        answer: "Your confirmed balance cannot be determined accurately.",
        details: [balanceResult.reason || "Missing baseline data."],
      };
    }

    const starting = balanceResult.breakdown?.startingPersonalPaise ?? 0;
    const income = balanceResult.breakdown?.confirmedIncomePaise ?? 0;
    const expenses = balanceResult.breakdown?.confirmedExpensePaise ?? 0;
    const custodial = balanceResult.custodialOwedPaise ?? 0;

    const details = [
      `Starting personal baseline: ${formatINR(starting)}`,
      `Confirmed income added: +${formatINR(income)}`,
      `Confirmed expenses deducted: -${formatINR(expenses)}`,
    ];

    if (custodial > 0) {
      details.push(`Custodial COD liability owed to platform: ${formatINR(custodial)} (segregated, not included in personal balance)`);
    }

    return {
      queryType,
      status: "CONFIRMED",
      answer: `Your current confirmed personal liquid balance is ${confirmedRupees}.`,
      details,
      confirmedBalanceRupees: confirmedRupees,
    };
  }

  // 3. Query: Runway or Shortfall Check
  if (queryType === "runway_check") {
    if (!processedRunway || processedRunway.status !== "PROJECTED") {
      const missing = processedRunway?.missingInputs.join(", ") || "daily living/work estimates";
      return {
        queryType,
        status: "INSUFFICIENT_INFORMATION",
        answer: `Cannot compute daily runway. Missing essential baseline: ${missing}.`,
        details: ["Both daily living estimate and daily work estimate are required for deterministic cash runway projections."],
      };
    }

    const runwayDays = processedRunway.runwayDays;
    const shortfallDate = processedRunway.firstShortfallDate;

    let answer = "";
    const details: string[] = [
      `Confirmed personal balance: ${confirmedRupees}`,
      `Daily essential baseline: ${formatINR(processedRunway.dailyEssentialExpensePaise ?? 0)}/day`,
    ];

    if (shortfallDate) {
      // Find projection on shortfall date
      const shortfallProj = processedRunway.projections.find((p) => p.date === shortfallDate);
      const shortfallPaise = shortfallProj ? Math.abs(shortfallProj.closingBalancePaise) : 0;
      const shortfallRupees = formatINR(shortfallPaise);

      answer = `You have ${runwayDays} days of confirmed runway. A projected shortfall of ${shortfallRupees} occurs on ${shortfallDate}.`;
      details.push(`First projected deficit date: ${shortfallDate}`);
      if (shortfallProj && shortfallProj.commitmentsApplied.length > 0) {
        const commNames = shortfallProj.commitmentsApplied.map((c) => `${c.title} (${formatINR(c.amount)})`).join(", ");
        details.push(`Commitments due on this date: ${commNames}`);
      }

      return {
        queryType,
        status: "CONFIRMED",
        answer,
        details,
        confirmedBalanceRupees: confirmedRupees,
        runwayDays,
        shortfallDate,
        shortfallAmountRupees: shortfallRupees,
      };
    } else {
      answer = `You have ${runwayDays}+ days of confirmed runway with no projected shortfall over the next 7 days.`;
      return {
        queryType,
        status: "CONFIRMED",
        answer,
        details,
        confirmedBalanceRupees: confirmedRupees,
        runwayDays,
      };
    }
  }

  // 4. Query: Payout Check
  if (queryType === "payout_check") {
    const activePayouts = runwayInput.payouts.filter((p) => p.status === "scheduled" || p.status === "estimated" || p.status === "unearned");
    if (activePayouts.length === 0) {
      return {
        queryType,
        status: "CONFIRMED",
        answer: "You have no upcoming platform payouts scheduled.",
        details: ["All previous payouts have been settled or no upcoming payouts are recorded."],
        confirmedBalanceRupees: confirmedRupees,
      };
    }

    const payoutList = activePayouts
      .map((p) => `${formatINR(p.expected)} from ${p.kind}${p.expectedDate ? ` expected on ${p.expectedDate}` : ""}`)
      .join("; ");

    return {
      queryType,
      status: "CONFIRMED",
      answer: `You have ${activePayouts.length} upcoming expected payout(s): ${payoutList}.`,
      details: [
        "Expected payouts are forward-looking and do not modify your current confirmed balance until received.",
      ],
      confirmedBalanceRupees: confirmedRupees,
    };
  }

  // 5. Query: Commitment / Bill Check
  if (queryType === "commitment_check") {
    const upcoming = runwayInput.commitments;
    if (upcoming.length === 0) {
      return {
        queryType,
        status: "CONFIRMED",
        answer: "You have no upcoming commitments or bills scheduled.",
        details: ["Zero upcoming commitments recorded."],
        confirmedBalanceRupees: confirmedRupees,
      };
    }

    const commList = upcoming
      .map((c) => `${c.title}: ${formatINR(c.amount)} due ${c.dueDate}`)
      .join("; ");

    return {
      queryType,
      status: "CONFIRMED",
      answer: `Upcoming commitments: ${commList}.`,
      details: ["Commitments are deducted on their due dates in the daily runway projection."],
      confirmedBalanceRupees: confirmedRupees,
    };
  }

  // 6. General Overview
  return {
    queryType: "general",
    status: "CONFIRMED",
    answer: `Confirmed balance: ${confirmedRupees}. ${processedRunway?.runwayDays !== null ? `${processedRunway?.runwayDays} days of runway.` : ""}`,
    details: [
      `Confirmed balance: ${confirmedRupees}`,
      `Upcoming commitments: ${runwayInput.commitments.length}`,
      `Scheduled payouts: ${runwayInput.payouts.filter((p) => p.status === "scheduled").length}`,
    ],
    confirmedBalanceRupees: confirmedRupees,
    runwayDays: processedRunway?.runwayDays,
  };
}
