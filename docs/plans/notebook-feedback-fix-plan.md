# FLOVA 2.0: connecting what people say to the numbers on Home

This replaces the earlier notebook-feedback plan, which proposed a new `dailyPlan` engine. The
investigation showed the existing engines were mostly correct on their own; they failed as a system
because information was lost before reaching them, and what one engine learned never reached the next.
So every fix below extends an existing engine. No new financial calculation engine was added.

## Rules kept throughout

- AI suggests, the person confirms. Nothing is saved without a "yes".
- All money is integer paise, calculated in deterministic TypeScript. The LLM never does arithmetic.
- Expected money (payouts, rhythm, forecasts) is never counted as cash.
- Borrowed money is never income. Moving money between your own cash and bank is never income or spending.
- A plan to save ("I want to save ₹400 by month end") is never recorded as money already saved.
- The person's own onboarding answers are never overwritten. Learned values live in their own columns.
- New engine inputs are optional and default to the old behaviour, so existing callers are unchanged.

## Root causes found

| Symptom | Cause |
|---|---|
| A very small "You can spend today" with no bills | With no payout record, the daily figure was `min(per-day until a fallback horizon, cash ÷ days left in month)`; the month pace always won. The onboarding payout answer was read by no engine. |
| Cash/bank split never changed after spoken entries | Voice dropped `payment_method` and `inflow_category`. |
| A check-in prompt every day | `needsCheckinToday` asked whenever today had no check-in. |
| "Moved money from ATM" saved nothing | Transfers were detected, then dropped with "Nothing was saved". |
| Skipped costs counted as ₹0 | Slow-week target and reserve used `?? 0` daily essentials. |
| Goal savings shown again as spendable | Only slow-week pots were reserved; per-goal reservations were never passed. |
| A bill paid by voice stayed reserved | Nothing matched the expense to the open bill. |
| "No safety money" with no amount | The target existed but was ₹0 without costs and never shown on Home. |
| Ask FLOVA silent on saving questions | The savings answer led with a check-in requirement; "safety"/"slow week" did not route to it. |

## Decisions

- Learned daily costs take over after 14 days of history (7 days with entries); the person can choose "my numbers" in Profile.
- A cash count is asked only on drift: never counted, over 14 days old, unmarked cash/bank money, or a negative balance. Never on back-to-back days.
- Debt in the spend number: only what is due before the next expected money (overdue included). The rest stays visible as owed.

## Phases and status

| Phase | What changed | Status |
|---|---|---|
| 1. Voice captures what people say | Save plan vs saved; month-end and "in N days" dates; daily payout words; cash/UPI/bank and inflow source asked when missing; no pre-selected payment method; "Is this your Rent bill?" closes the bill on yes | Done |
| 2. Money moves and check-ins | `money_transfers` table and balance engine support; voice transfers confirmed in the sheet; drift-based check-in card | Done |
| 3. Learn from real life | `learnDailyEssentials` + `resolveDailyEssentials` (`engine/spendingIntelligence.ts`); `learned_*` profile columns; Profile shows learned vs stated; `learnInflowRhythm` (`stability/weekPattern.ts`) | Done |
| 4. An honest spend number | `calculateSafeToSpend` takes the rhythm, `debtReserve: "due_soon"`, goal saved + per-day amounts; shared `app/spendPlanInputs.ts`; "Why this amount?" sheet | Done |
| 5. Home and Ask FLOVA | "Next week" card; safety-money goal with amount, per-earning-day keep and weeks (`stability/safetyPlan.ts`); warnings name an amount; upcoming payments card on Insights; savings agent answers without a check-in | Done |
| 6. One daily number that protects slow days | `stability/slowPeriods.ts` learns slow weekdays (after 4 weeks), weeks of the month (~3 months) and months (a year) from money coming in; gaps on slow days after the planning window are kept aside (at most half of what is left); "Why this amount?" and Ask FLOVA say which days; onboarding reads "everyday" in any script; the one-time check-in after onboarding stays, later counts only on drift | Done |

## Deploy notes

- Apply migrations `20261212000100_money_transfers.sql` and `20261212000200_learned_essentials.sql`. Without the second, learning stays off and the app behaves as before.
- Redeploy the `process-voice` Edge Function (new `payment_method` / `inflow_category` fields).

## Left as is, on purpose

- `engine/insights.ts` (`generateFinancialInsights`) overlaps the advisor and risk messages already shown; wiring it would repeat warnings.
- The money allocation card stays in voice answers only; it was taken off Home in the Phase 22 redesign.
- The evening reminder still asks "how did today go" daily when nothing was logged; it can be turned off in reminder settings.
