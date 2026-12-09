// =====================================================================
// FLOVA 2.0 | Phase 7F: Strict Structured Intent Schema & Sanitizer
// Shared by Supabase Edge Function `process-voice` and Node unit tests.
// =====================================================================

export const ALLOWED_ENTRY_INTENTS = new Set([
  "transaction",
  "expected_payout",
  "balance_checkin",
  "financial_query",
  "query",
  "slow_week_keep",
  "slow_week_use",
  "debt_repayment",
  "unknown",
]);

export const ALLOWED_ACTION_INTENTS = new Set([
  "create",
  "correct",
  "clarify",
  "cancel",
  "confirm",
  "unknown",
]);

export const ALLOWED_QUERY_TYPES = new Set([
  "runway_check",
  "balance_check",
  "payout_check",
  "commitment_check",
  "safe_to_spend",
  "wish_status",
  "slow_week_status",
  "debt_overview",
  "what_if",
  "general",
  "other",
]);

const HEDGE_OR_NEGATION_RE =
  /\b(no|not|don'?t|do\s+not|never|cancel|discard|maybe|might|perhaps|think|guess|later|wait|hold|check|change|edit|instead|actually|नहीं|मत|ಬೇಡ|వద్దు|வேண்டாம்|വേണ്ട)\b/i;

const EXPLICIT_CONFIRM_UTTERANCE_RE =
  /(?:\b(?:confirm(?:\s+(?:and|&)\s+save)?|save(?:\s+(?:it|this(?:\s+transaction)?|the\s+transaction))?|proceed)\b|हाँ|सेव\s*करो|ಹೌದು|ಸೇವ್\s*ಮಾಡಿ|అవును|ஆம்|അതെ)/i;

function isExplicitConfirmUtterance(utterance: string): boolean {
  const trimmed = utterance.trim();
  if (!trimmed || HEDGE_OR_NEGATION_RE.test(trimmed)) return false;
  return EXPLICIT_CONFIRM_UTTERANCE_RE.test(trimmed);
}

export interface SanitizedTurnAction {
  action_intent: "create" | "correct" | "clarify" | "cancel" | "confirm" | "unknown";
  explicit_confirmation: boolean;
}

/**
 * Validates and sanitizes raw LLM extraction JSON from Groq.
 * Rejects unknown intents, bounds scenario parameters, and prevents
 * confirm/cancel turns from emitting accidental transaction payloads.
 */
export function sanitizeVoiceExtraction(
  raw: unknown,
  transcript: string
): { extraction: Record<string, any>; turnAction: SanitizedTurnAction } {
  let extraction: Record<string, any> =
    raw && typeof raw === "object" ? { ...(raw as Record<string, any>) } : {};

  if (!ALLOWED_ENTRY_INTENTS.has(extraction.entry_intent)) {
    extraction = {
      entry_intent: "unknown",
      action_intent: ALLOWED_ACTION_INTENTS.has(extraction.action_intent)
        ? extraction.action_intent
        : "unknown",
      target_id: null,
      transactions: [],
      transaction: null,
    };
  }

  const rawAction =
    typeof extraction.action_intent === "string" &&
    ALLOWED_ACTION_INTENTS.has(extraction.action_intent)
      ? (extraction.action_intent as SanitizedTurnAction["action_intent"])
      : "unknown";
  extraction.action_intent = rawAction;

  // Confirmation must be explicit both in model intent and spoken/typed utterance.
  const explicitConfirmation =
    rawAction === "confirm" && isExplicitConfirmUtterance(transcript);

  if (rawAction === "cancel" || rawAction === "confirm") {
    extraction.transaction = null;
    extraction.transactions = [];
  }

  if (extraction.entry_intent === "debt_repayment") {
    const rawAmt =
      extraction.debt_repayment_action?.amount ??
      extraction.amount ??
      extraction.transaction?.amount ??
      null;
    const rawName =
      extraction.debt_repayment_action?.person_name ??
      extraction.person_name ??
      null;
    const numAmt = typeof rawAmt === "string" ? Number(rawAmt) : typeof rawAmt === "number" ? rawAmt : NaN;
    if (!Number.isFinite(numAmt) || numAmt <= 0 || numAmt > 1000000) {
      extraction.entry_intent = "unknown";
      extraction.debt_repayment_action = null;
    } else {
      extraction.debt_repayment_action = {
        amount: Math.round(numAmt * 100) / 100,
        person_name: typeof rawName === "string" && rawName.trim() ? rawName.trim().slice(0, 80) : null,
      };
    }
    extraction.transaction = null;
    extraction.transactions = [];
  }

  if (extraction.entry_intent === "slow_week_keep" || extraction.entry_intent === "slow_week_use") {
    const rawAmt =
      extraction.slow_week_action?.amount ??
      extraction.amount ??
      extraction.transaction?.amount ??
      null;
    const numAmt = typeof rawAmt === "string" ? Number(rawAmt) : typeof rawAmt === "number" ? rawAmt : NaN;
    if (!Number.isFinite(numAmt) || numAmt <= 0 || numAmt > 1000000) {
      extraction.entry_intent = "unknown";
      extraction.slow_week_action = null;
    } else {
      extraction.slow_week_action = {
        action: extraction.entry_intent === "slow_week_keep" ? "keep" : "use",
        amount: Math.round(numAmt * 100) / 100,
      };
    }
    extraction.transaction = null;
    extraction.transactions = [];
  }

  if (extraction.entry_intent === "debt_repayment") {
    const rawAmt =
      extraction.debt_repayment_action?.amount ??
      extraction.amount ??
      extraction.transaction?.amount ??
      null;
    const rawName =
      extraction.debt_repayment_action?.person_name ??
      extraction.person_name ??
      null;
    const numAmt = typeof rawAmt === "string" ? Number(rawAmt) : typeof rawAmt === "number" ? rawAmt : NaN;
    if (!Number.isFinite(numAmt) || numAmt <= 0 || numAmt > 1000000) {
      extraction.entry_intent = "unknown";
      extraction.debt_repayment_action = null;
    } else {
      extraction.debt_repayment_action = {
        amount: Math.round(numAmt * 100) / 100,
        person_name: typeof rawName === "string" && rawName.trim() ? rawName.trim().slice(0, 80) : null,
      };
    }
    extraction.transaction = null;
    extraction.transactions = [];
  }

  if (
    (extraction.entry_intent === "financial_query" || extraction.entry_intent === "query") &&
    extraction.financial_query
  ) {
    const fq = extraction.financial_query;
    const qType = ALLOWED_QUERY_TYPES.has(fq.query_type) ? fq.query_type : "general";
    let sanitizedScenario: Record<string, number | null> | null = null;
    if (qType === "what_if" && fq.scenario_params && typeof fq.scenario_params === "object") {
      const sp = fq.scenario_params;
      const incPct =
        typeof sp.income_change_percent === "number" &&
        Number.isFinite(sp.income_change_percent) &&
        sp.income_change_percent >= -100 &&
        sp.income_change_percent <= 200
          ? sp.income_change_percent
          : null;
      const delayDays =
        typeof sp.payout_delay_days === "number" &&
        Number.isInteger(sp.payout_delay_days) &&
        sp.payout_delay_days >= 0 &&
        sp.payout_delay_days <= 60
          ? sp.payout_delay_days
          : null;
      const expRs =
        typeof sp.one_time_expense_rupees === "number" &&
        Number.isFinite(sp.one_time_expense_rupees) &&
        sp.one_time_expense_rupees >= 0
          ? sp.one_time_expense_rupees
          : null;
      const incRs =
        typeof sp.one_time_income_rupees === "number" &&
        Number.isFinite(sp.one_time_income_rupees) &&
        sp.one_time_income_rupees >= 0
          ? sp.one_time_income_rupees
          : null;
      sanitizedScenario = {
        income_change_percent: incPct,
        payout_delay_days: delayDays,
        one_time_expense_rupees: expRs,
        one_time_income_rupees: incRs,
      };
    }
    extraction.financial_query = {
      query_type: qType,
      target_date: typeof fq.target_date === "string" ? fq.target_date : null,
      target_entity: typeof fq.target_entity === "string" ? fq.target_entity : null,
      scenario_params: sanitizedScenario,
    };
    extraction.transaction = null;
    extraction.transactions = [];
  }

  if (extraction.entry_intent === "debt_repayment") {
    const rawAmt =
      extraction.debt_repayment_action?.amount ??
      extraction.amount ??
      extraction.transaction?.amount ??
      null;
    const rawName =
      extraction.debt_repayment_action?.person_name ??
      extraction.person_name ??
      null;
    const numAmt = typeof rawAmt === "string" ? Number(rawAmt) : typeof rawAmt === "number" ? rawAmt : NaN;
    if (!Number.isFinite(numAmt) || numAmt <= 0 || numAmt > 1000000) {
      extraction.entry_intent = "unknown";
      extraction.debt_repayment_action = null;
    } else {
      extraction.debt_repayment_action = {
        amount: Math.round(numAmt * 100) / 100,
        person_name: typeof rawName === "string" && rawName.trim() ? rawName.trim().slice(0, 80) : null,
      };
    }
    extraction.transaction = null;
    extraction.transactions = [];
  }

  if (extraction.entry_intent === "slow_week_keep" || extraction.entry_intent === "slow_week_use") {
    const rawAmt =
      extraction.slow_week_action?.amount ??
      extraction.amount ??
      extraction.transaction?.amount ??
      null;
    const numAmt = typeof rawAmt === "string" ? Number(rawAmt) : typeof rawAmt === "number" ? rawAmt : NaN;
    if (!Number.isFinite(numAmt) || numAmt <= 0 || numAmt > 1000000) {
      extraction.entry_intent = "unknown";
      extraction.slow_week_action = null;
    } else {
      extraction.slow_week_action = {
        action: extraction.entry_intent === "slow_week_keep" ? "keep" : "use",
        amount: Math.round(numAmt * 100) / 100,
      };
    }
    extraction.transaction = null;
    extraction.transactions = [];
  }

  if (extraction.entry_intent === "debt_repayment") {
    const rawAmt =
      extraction.debt_repayment_action?.amount ??
      extraction.amount ??
      extraction.transaction?.amount ??
      null;
    const rawName =
      extraction.debt_repayment_action?.person_name ??
      extraction.person_name ??
      null;
    const numAmt = typeof rawAmt === "string" ? Number(rawAmt) : typeof rawAmt === "number" ? rawAmt : NaN;
    if (!Number.isFinite(numAmt) || numAmt <= 0 || numAmt > 1000000) {
      extraction.entry_intent = "unknown";
      extraction.debt_repayment_action = null;
    } else {
      extraction.debt_repayment_action = {
        amount: Math.round(numAmt * 100) / 100,
        person_name: typeof rawName === "string" && rawName.trim() ? rawName.trim().slice(0, 80) : null,
      };
    }
    extraction.transaction = null;
    extraction.transactions = [];
  }

  extraction.metadata = extraction.metadata || {
    certainty: 0.7,
    clarification_required: false,
    clarification_reason: null,
    clarification_questions: [],
    raw_utterance: transcript,
  };
  extraction.metadata.raw_utterance = transcript;

  return {
    extraction,
    turnAction: {
      action_intent: rawAction,
      explicit_confirmation: explicitConfirmation,
    },
  };
}
