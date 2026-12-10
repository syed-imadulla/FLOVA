// =====================================================================
// FLOVA Phase A | Ask-anything agents: shared types
// Agents are read-only. They turn already-computed financial data into
// labelled facts. They never write data and never call an LLM.
// =====================================================================

import type { FinancialIntelligenceSnapshot } from "../../app/financialIntelligence";
import type { DebtSettlement, GroupExpenseSplit, LoanWithKisht, ISODate, Paise, PeerDebt, RunwayInput, Transaction, WishGoal } from "../../types/contracts";

export type AgentId = "money_flow" | "future" | "savings" | "debt_people" | "capture";

export const AGENT_IDS: AgentId[] = ["money_flow", "future", "savings", "debt_people", "capture"];

export type FactKind = "money" | "days" | "count" | "percent" | "date" | "text";

export interface Fact {
  /** Stable id, e.g. "flow.today.income". */
  id: string;
  agent: AgentId;
  /** Plain-English meaning of the value, written for the composer. */
  label: string;
  kind: FactKind;
  /** For kind="money": integer paise. */
  paise?: Paise;
  /** For days / count / percent. */
  value?: number;
  /** For kind="date": YYYY-MM-DD. */
  date?: ISODate;
  /** For kind="text": short text, e.g. a bill name. */
  text?: string;
  /** True when the money is expected or hypothetical, not in hand. */
  notInHand?: boolean;
}

export interface AgentContext {
  snapshot: FinancialIntelligenceSnapshot | null;
  runwayInput: RunwayInput | null;
  /** Recent own transactions (about 30 days). Null when not loaded. */
  transactions: Transaction[] | null;
  todayISO: ISODate;
  /** Good-week / lean-week inputs (9 weeks of earnings, slow-week pot, udhaar). Optional. */
  stability?: AgentStabilityContext | null;
}

export interface AgentStabilityContext {
  transactions: Transaction[];
  wishGoals: WishGoal[];
  peerDebts: PeerDebt[];
  debtSettlements: DebtSettlement[];
  groupSplits?: GroupExpenseSplit[];
  loans?: LoanWithKisht[];
}

export interface AgentReport {
  agent: AgentId;
  facts: Fact[];
  /** Plain reasons the agent could not answer fully (e.g. "no balance check-in yet"). */
  missing: string[];
}
