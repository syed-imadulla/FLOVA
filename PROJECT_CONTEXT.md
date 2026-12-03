# FLOVA 2.0 — Project Context

**Repository:** `/home/syed-imadulla/Desktop/FLOVA`  
**Branch:** `sprints` (base commit `5d96f7e`, with uncommitted Phase 8.2–9.2 changes)  
**Verified Baseline:** `npm run build` (`tsc -b && vite build`) passes (0 errors); `npm test` passes **247/247 tests across 22 suites**.

---

## 1. Mission & Product Principles
- **Promise:** *"Know your money. Prepare for your next week."*
- **Target Users:** Indian gig workers (delivery, cab/auto drivers), mechanics, and self-employed workers with irregular income.
- **Core Loop:** `Understand → Anticipate → Guide → Protect → Improve`.
- **Non-Shaming Rule:** Never shame users for essential, work-enabling, or family/social spending. Never invent balances or recommend savings/debt repayments that compromise essentials.

---

## 2. Tech Stack
- **Frontend:** React `18.3.1`, TypeScript `5.6.3`, Vite `6.4.6`, Tailwind CSS `3.4.19`, React Router DOM `7.18.6` (`frontend/package.json`).
- **Mobile:** Capacitor `8.6.2` (`@capacitor/android`, `@capacitor/app`, `@capgo/capacitor-social-login`) in `frontend/android/`.
- **Backend:** Supabase PostgreSQL (RLS + atomic RPCs + triggers in `backend/supabase/migrations/`) and Deno Edge Functions (`process-voice`, `speak-tts`, `extract-receipt`).

---

## 3. Architecture & Implemented Phases

### Unified Financial Intelligence (Phases 8.2–8.5)
1. **Snapshot Composition (`frontend/src/app/financialIntelligence.ts`, `useFinancialIntelligence.ts`):**
   - `useFinancialIntelligence()` loads `runwayInput`, `wishGoals`, `groupExpenses`, and a single superset `listTransactions` query covering both the active calendar month and rolling 30-day history.
   - `composeFinancialIntelligence()` produces `FinancialIntelligenceSnapshot`, including `runway`, `safeToSpend`, `debtPlan`, `financialHealth`, `wishReport`, `moneyFlow`, `incomeForecast`, and `advisorBriefing`.
   - `InsightsScreen.tsx` reuses `intel.moneyFlow`, `intel.incomeForecast`, and `intel.moneyFlow.spending` directly from the snapshot.
2. **Financial Advisor (`frontend/src/app/financialAdvisor.ts`):**
   - `buildAdvisorBriefing()` ranks priorities deterministically: `insufficient_data` → `shortfall_protection` → `imminent_commitment` → `affordable_debt` → `low_income_protection` → `flexible_savings` → `general_stability`.
   - `detectRepeatedBorrowing()` checks new `you_owe` `peerDebts` in a rolling 30-day window (ignoring updates/repayments).
   - `assessStabilityTrend()` evaluates week-over-week trends only when comparable history exists.
   - `buildVoiceAdvisorGreeting()` generates a one-time contextual greeting for `VoiceScreen.tsx`.
3. **Multi-Tool Voice & Text Q&A (`frontend/src/ai/financialTools.ts`, `sessionContext.ts`, `screens/VoiceScreen.tsx`):**
   - `planFinancialQuery()` and `runCompoundFinancialQuery()` orchestrate 7 allowlisted read-only tools (`get_safe_to_spend`, `get_runway_outlook`, `get_money_flow_summary`, `get_commitments_status`, `get_debt_overview`, `get_wish_status`, `run_what_if_scenario`) without duplicates or DB writes.
   - `synthesizeCompoundAnswer()` and `resolveConversationalQuery()` unify typed and spoken query paths and handle multi-turn follow-ups (including `advisor_followup`).
4. **HomeScreen & VoiceScreen Integration:**
   - `HomeScreen.tsx` (via `homeDashboardModel.ts`) renders the compact **FLOVA Advisor** card.
   - `VoiceScreen.tsx` speaks the advisor greeting once (`greetedRef`), never auto-starts the mic, and preserves TTS interruption and confirmation-gated writes.

### Money Allocation Engine (Phase 9.2)
- `allocateIncomingMoney(amountPaise, snapshot, options?)` in `frontend/src/app/moneyAllocation.ts`:
  - Allocates across 5 adaptive buckets (`essentials`, `upcoming_commitments`, `debt_repayment`, `low_income_reserve`, `flexible_money`) in integer paise with **zero fixed percentages**.
  - Enforces `sum(buckets) === allocatablePaise`, blocks pending payouts (`pending_payout_blocked`), requires explicit `moneySource` (`existing_confirmed` vs. `hypothetical_incoming`, else `ambiguous_source`), handles unrecorded `extraExpensePaise` once, and recalculates safely on `customOverridesPaise`.

---

## 4. Strict Safety & Engineering Constraints
- **Do NOT modify frozen engines:** `balance.ts`, `runway.ts`, `safeToSpend.ts`, `debtRepaymentPlanner.ts`, `peerDebtEngine.ts`, `groupSplitEngine.ts`, `scenarioSimulator.ts`, `wishIntelligence.ts`, `adaptiveBuffer.ts`, `financialHealth.ts`, `moneyFlowIntelligence.ts`, `incomeForecast.ts`.
- **Do NOT modify** `backend/supabase/migrations/*` or Edge Functions without explicit approval.
- **Financial invariants:** Integer paise only; pending payouts and receivables never counted as confirmed cash; borrowing ≠ income; lending ≠ expense; no automatic DB writes or transfers.
- **Commands:** Run `npm run build` and `npm test` inside `frontend/` after edits.

---

## 5. Pending Next Steps
1. **Phase 9.3:** Wire `allocateIncomingMoney()` into `financialTools.ts` (`get_money_allocation` tool + `planFinancialQuery`), `sessionContext.ts` (`synthesizeCompoundAnswer` + follow-up overrides/extra expenses), and add conversational tests.
2. **Phase 9.4:** Surface optional Money Allocation UI on `HomeScreen` / `VoiceScreen` (read-only suggestion).
3. **Future Backlog:** 3-layer Household Finance (`Work / Personal / Household`), Reminders/Notifications, manual `Transfer`/`Refund` transaction types, 5-destination navigation consolidation.
