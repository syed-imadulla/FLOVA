# FLOVA: fix plan for the notebook test feedback

Source: handwritten notes from testing on a phone (December 2026). Each note below is matched to a cause in the code and a fix.
Run all of these phases on `dev`, in order. Run `make test` and `make build` before every commit.

## What the tester said, and what is actually wrong

| # | Note (paraphrased) | Cause in the code | Severity |
|---|---|---|---|
| 1 | "Onboarding: if I say *everyday* it doesn't get it." | `readPayout` (`frontend/src/onboarding/voiceOnboarding.ts:350`) matches `every day` with a space, but not `everyday`, `every-day` or `har din`. Whisper often writes "Everyday." as one word. **Reproduced:** `readPayout("everyday") === null`, `readPayout("I get paid everyday") === null`, `readPayout("har din") === null`. | P0 bug |
| 2 | "If I say I want to save ₹400 by the end of this month to buy something, it doesn't connect nicely." | `detectVoiceActions` (`frontend/src/voice/voiceActions.ts:153-154`): `WISH_NEW_RE` only knows "want to **save for**", so "I want to save 400 by end of this month" falls through to `SAVE_RE` ("save"). It becomes a **`saving` action, which records that ₹400 was already put aside**. That is wrong money data. Also `detectDueDate("by end of this month")` returns `null` (only "month end" / "end of the month" work). **Reproduced** for 3 phrasings. | P0 bug (wrong data) |
| 3 | "Why do we need check-ins every day? If I say I earned this much and spent this much by cash and UPI/bank, it should work it out from that." | `calculateConfirmedBalance` (`engine/balance.ts:75`) returns `INSUFFICIENT_INFORMATION` without a cash count, so the home hero shows no number, only "Tell FLOVA your cash" (`screens/HomeScreen.tsx:281-290`). After one count the balance already rolls forward with every logged transaction (cash vs UPI/bank is tracked, `balance.ts:141-148`), yet `needsCheckinToday` (`checkin/voiceCheckin.ts:234`) shows the check-in card **every day**. | P1 design gap |
| 4 | "What can I spend? I earn about ₹1,100 a day but I don't know my average. I spend on travel and food but need to save too. This isn't clear." | The "You can spend today" number is based only on **cash in hand**: count − bills − buffer, spread to the next payout. It never uses **income**: average earnings, work costs, or how much a day goals need. Onboarding asks home costs, work costs and a cushion, but **never typical earnings**. | P1 design gap |
| 5 | "No connection between things. It should learn my average spending from what I log every day." | Average spend per category exists in pieces (`spendingIntelligence.ts`, `moneyFlowIntelligence.ts`, `incomeForecast.ts`), but nothing on Home turns it into "you usually spend ₹X a day on food and travel". Goal saving per day (`wishIntelligence.ts` `requiredDailyPaise`) is never subtracted from the spend number. Only slow-week pot balances are (`useFinancialIntelligence.ts:238`, `computeLeanWeekReservedPaise`). | P1 |
| 6 | "Keep everything connected and easy." | Follows from 3 to 5: one daily money plan that earnings, spending, bills and goals all feed into. | P2 polish |

## The approach: one daily money plan from what the person tells FLOVA

Keep the current cash engine (`safeToSpend.ts`) as it is: it is correct and tested. Add a **second, income-based** engine that needs no check-in. Home uses whichever one has data, and the stricter one when both do.

```
Today's spending limit = usual daily income
                       − usual daily work costs (fuel, phone, transport...)
                       − bills per day (due this month ÷ days left)
                       − goal saving per day (each dated goal: remaining ÷ days left)
Left today             = today's spending limit − personal spending logged today
```

How this keeps the CLAUDE.md invariants:
- Plain deterministic TypeScript in integer paise. No LLM does arithmetic.
- It is a **budget, not cash**. It lives in its own result type and never changes `confirmedAvailableCashPaise` or `safeToSpend`. The label says "based on what you usually earn", never "money in hand".
- Money held for others (`ownership: 'not_mine'`) and expected payouts are **excluded** from usual income.

---

## Phase 1 (P0): onboarding understands "everyday" (small)

**File:** `frontend/src/onboarding/voiceOnboarding.ts`

1. In `readPayout`, change the daily regex to also match:
   `everyday`, `every-day`, `evry ?day`, `day to day`, `daily basis`, `har din`, `har roz`, `har roj`, `\broj\b`, `roz ka`, `din ke din`, `रोज़ाना`, `रोजाना`.
   Use `every[\s-]?day` instead of `every day`.
2. Do it with **one normalising helper**, `normalizeSpoken(text)`, which lowercases, removes trailing `.,!?।`, and turns `-` into a space. Call it at the top of `readPayout`, `readVariability` and `readYesNo`, so that "Everyday." and "Same." both parse.
3. **Watch the order.** The `per_job` test runs first and contains the bare word `trip`. "Every day after my trips" must still give `daily`. Move the daily test before `per_job` **only when** the sentence has a daily word and no "each/every/per job/order" phrase. Add a test for this sentence.
4. Retry text: `"Say: every day, every week, or after each job."` stays as it is.

**Tests** (add to `src/services/__tests__/phase22iVoiceOnboarding.test.ts`):
- `everyday`, `Everyday.`, `every-day`, `I get paid everyday`, `har din`, `roz ka paisa`, `daily basis` → `daily`
- `every week`, `weekly`, `after each order`, `per trip` → unchanged
- `Every day after my trips` → `daily`
- `readVariability("it changes everyday")` → `variable`; `readVariability("same everyday")` → `regular`

**Done when:** speaking or typing "everyday" moves on to the next question on the first try.

---

## Phase 2 (P0): "I want to save ₹400 by month end" creates a goal, not a fake deposit

**Files:** `frontend/src/voice/voiceActions.ts`, `frontend/src/voice/billSetup.ts` (`detectDueDate`)

1. **Separate an intention from a deposit.** Before the `SAVE_RE` test, classify the clause:
   - **Intention → `wish` action** (a new goal): future or modal words such as
     `want to save`, `need to save`, `have to save`, `plan to save`, `going to save`, `will save`, `should save`, `try to save`, `goal`, `target`, `bachana hai`, `bachana chahta/chahti`, `बचाना है`, `बचाने हैं`, `ಉಳಿಸಬೇಕು`, `சேமிக்கணும்`, `దాచాలి`.
     **Or** a `save N …` clause that has a **future date** (`by …`, `before …`, `till …`, `tak`), as in "save 400 for shoes by month end".
   - **Deposit → `saving` action**: past or done words such as `saved`, `kept aside`, `put … in gullak`, `bachaya`, `बचाए`. Keep today's behaviour here.
   - **Unclear** (bare "save 400" with no date and no tense): do **not** guess. Add an ask field `saveIntent` with quick answers **"I saved it now"** and **"I want to save it"**. This follows the "AI suggests, user confirms" rule.
2. **Wish fields** for an intention: `targetPaise` = the amount (₹400). `targetDate` comes from the clause. `title` comes from `for (buying)? X` ("for buying shoes" → "Shoes"). With no title, the existing `wishTitle` ask runs ("What are you saving for?"). Default to "Savings" if the person skips.
3. **Dates** in `detectDueDate`: add `end of (this|the) month`, `this month end`, `month end tak`, `mahine ke (end|aakhir) tak`, `is mahine`, `महीने के अंत तक`, `next week`, `end of (this|the) week`, `in N days/weeks/months`. "End of month" = the last day of the current month in `Asia/Kolkata`. If today **is** the last day, use today and still accept it.
4. **Saving the wish:** `voiceActionSave.ts` → `createWishGoal` must store `target_date` in `WishGoal`. Check that `WishScreen` shows the date and **"₹X a day to reach it"** (`ceil(remaining / daysLeft)`, rounded up to whole rupees for display).
5. **Spoken confirmation:** "New goal: ₹400 for shoes by 31 Dec. That's about ₹19 a day. I'll keep it out of your spending money."

**Tests** (new `src/services/__tests__/voiceSaveIntent.test.ts`, today = 2026-12-10):
| Said | Expected |
|---|---|
| I want to save 400 rupees by end of this month for buying shoes | `wish`, ₹400, 2026-12-31, "Shoes"; **no** `saving` |
| I want to save 400 by end of this month | `wish`, ₹400, 2026-12-31, title asked |
| save 400 for shoes by month end | `wish` |
| mujhe mahine ke end tak 400 bachana hai | `wish`, ₹400, 2026-12-31 |
| I saved 400 today | `saving` ₹400 (unchanged) |
| put 200 in gullak | `saving` ₹200 (unchanged) |
| save 400 | an action with the `saveIntent` question asked |
| `detectDueDate("by end of this month")` | 2026-12-31 |

**Done when:** no future-tense sentence can create a contribution row. Before you finish, run the existing `voiceActions` / loan / bill test suites again to check they still pass.

---

## Phase 3 (P1): ask for usual earnings in onboarding (optional question)

The tester said "my average income is, I don't know." Ask for one rough number. Allow "don't know". Learn the real figure later from what they log.

1. **DB migration** `backend/supabase/migrations/2026121200xxxx_daily_income_estimate.sql`:
   `alter table profiles add column daily_income_estimate numeric(12,2) check (daily_income_estimate >= 0 and daily_income_estimate <= 1000000);`
   It is nullable, and null means "not known". Never treat it as 0. Add a test in `backend` `test:db`: the column exists, the check rejects negatives, and RLS still allows only the owner to read and write it.
2. **Contracts / data:** `types/contracts.ts` (next to `daily_living_estimate`); `services/data.ts` patch mapper (`money(...)`) and the runway profile mapper (`dailyIncomeEstimate: toPaiseOrNull(...)`).
3. **Onboarding step** `earning`, placed right after `variability` and optional (add it to `isOptionalStep`). Word the question by the payout answer:
   - daily / per_job / variable: "On a normal day, about how much do you earn? Some days more, some less is fine. Or say: don't know."
   - weekly: "…in a normal week…" (store ÷ 7, floored, in paise)
   - milestone (monthly): "…in a month…" (store ÷ 30, floored)
   Ranges such as "800 to 1200" or "800-1200" → the midpoint (1000). Add `readRupeeRange` next to `readRupees`. Add the line in all 5 languages (`LINES`, `retry`, summary `ROW`, and `readChangeTarget` with "earn / income / कमाई").
4. **Tests:** step order with and without COD; "1100" → 110000 paise; "800 to 1200" → 100000; weekly "7000" → 100000; "don't know" → null; the summary shows the row.

---

## Phase 4 (P1): the daily-plan engine (works without a check-in)

**New pure file:** `frontend/src/engine/dailyPlan.ts`, exported from `engine/index.ts`.

```ts
export interface DailyPlanInput {
  todayISO: ISODate;                     // Asia/Kolkata day
  transactions: Transaction[];           // last 30 days, confirmed, ownership 'mine' only (caller filters; engine re-checks)
  profile: { dailyIncomeEstimate: Paise | null; dailyWorkEstimate: Paise | null; dailyLivingEstimate: Paise | null };
  commitments: Commitment[];             // unpaid bills
  goals: Array<{ id: string; title: string; remainingPaise: Paise; targetDate: ISODate | null }>;
}
export interface DailyPlanResult {
  status: "READY" | "NEEDS_INCOME";      // NEEDS_INCOME = no logs and no estimate: never invent a number
  usualDailyIncomePaise: Paise | null;
  incomeSource: "learned" | "estimate" | "blend" | null;
  usualDailyWorkCostPaise: Paise;
  billsPerDayPaise: Paise;
  goalsPerDayPaise: Paise;  goalLines: Array<{ id; title; perDayPaise }>;
  dailySpendLimitPaise: Paise | null;    // floor 0
  spentTodayPaise: Paise;  earnedTodayPaise: Paise;
  spentTodayByMethod: { cash: Paise; upiBank: Paise; other: Paise };
  leftTodayPaise: Paise | null;          // may be 0; overspend reported separately
  overspentTodayPaise: Paise;
  usualDailySpendByCategory: Array<{ category; perDayPaise }>;   // top 4, for "you usually spend…"
  shortfallPerDayPaise: Paise;           // when bills+goals+work > income: say so, never hide it
  observationDays: number;
  explanation: string[];                 // plain sentences, built from the numbers
}
```

Rules (every one needs a unit test):
- **Usual income:** earned income only (`inflow_category` is `earned` or missing). Exclude `not_mine`, loans, udhaar received, refunds and transfers. Days observed = days from the first logged day in the window to today, between 1 and 30.
  - 7 or more days observed: `learned = floor(totalEarned / observedDays)`. Count calendar days, not working days, so days off lower the average. That is the honest number for irregular income.
  - 1 to 6 days and an estimate exists: `blend = floor((learned * d + estimate * (7 - d)) / 7)`.
  - No logs but an estimate: `estimate`. No logs and no estimate: `NEEDS_INCOME`.
- **Work cost:** expenses in work categories (`fuel`, `phone`, `transport`, `vehicle`, `tools`, `stock`; use the `suggests: "work"` list in `app/categories.ts`, not a second copy). Same learned / estimate / blend rule.
- **Bills per day:** (overdue + unpaid bills due before the end of this month) ÷ days left in the month, rounded **up** (`ceil`). Never count a bill twice: if a bill is already logged as an expense, it is no longer unpaid.
- **Goals per day:** for each active goal with a `targetDate` ≥ today: `ceil(remaining / max(1, daysLeft))`. Goals without a date add 0 and show as "no date set". Overdue goals: list them, add 0, and add an explanation line.
- **Limit:** `max(0, income − work − bills − goals)`. If the result is negative, `shortfallPerDayPaise = abs(...)`, so the UI can say "Your bills and goals need ₹X more a day than you usually earn."
- **Today:** personal spending today = expenses that are `mine` and **not** work category. Work costs are already in the plan. Split by `payment_method` (cash vs upi/bank).
- Use `safeAdd` / `safeSub` from `engine/validation.ts`. No floats. Fuzz test: the sum of parts never exceeds income when the shortfall is 0.

**Tests:** `src/engine/__tests__/dailyPlan.test.ts` with at least these cases:
1. The tester's case: 10 days logged at ₹1,100 earned on 8 of them, ₹100/day fuel, a ₹400 goal due on the 31st (21 days left), no bills → income ₹880/day, goals ₹20/day (₹19.05 rounded up to whole rupees ₹20 for display; the engine keeps exact paise), limit ≈ ₹760.
2. No logs and no estimate → `NEEDS_INCOME`, all money fields null.
3. Only an estimate (₹1,000) → `estimate` source.
4. A COD collection of ₹5,000 (`not_mine`) does not change income.
5. Bills plus goals bigger than income → limit 0 and the shortfall is right.
6. Today: ₹200 cash food + ₹300 UPI travel → `spentTodayByMethod` {cash: 20000, upiBank: 30000}.
7. Last day of the month: bills are divided by 1, not 0.

---

## Phase 5 (P1): Home shows one connected number; check-ins become optional

**Files:** `app/useFinancialIntelligence.ts`, `app/financialIntelligence.ts` (snapshot gets `dailyPlan`), `app/homeDashboardModel.ts`, `screens/HomeScreen.tsx`, `checkin/voiceCheckin.ts`, `notifications/reminderPlan.ts`.

1. **Choosing the hero number** (in `homeDashboardModel`, a pure function with unit tests):
   - Fresh cash count (≤ 7 days) **and** the plan is READY → show `min(cashDailyAllowance, plan.leftToday)`. The stricter number wins, and the "why" sheet shows both.
   - No count, or a count older than 7 days, and the plan is READY → show `plan.leftToday` with the label **"You can spend today"** and the subtitle **"Based on what you usually earn"**.
   - Plan is `NEEDS_INCOME` and no count → the empty state changes from "Tell FLOVA your cash" to **"Tell me what you earned today"** (mic button). A cash count becomes the secondary link: "or count your money".
2. **Today card ("Today" slide)** shows the whole chain on one card, so everything is visibly connected:
   `Earned ₹1,100 · Spent ₹500 (cash ₹200 · UPI ₹300) · Kept for bills ₹0 · Kept for Shoes ₹20 · Left ₹580`
   Add one line from `usualDailySpendByCategory`: "You usually spend ₹150 a day on food, ₹90 on travel."
   If there is a shortfall, add one plain warning line; do not use alarming red unless today is overspent.
3. **Check-in prompts:** replace `needsCheckinToday` with `checkinPrompt(checkedAt, todayISO, planStatus)` → `"none" | "soft" | "needed"`:
   - `needed`: no plan possible (NEEDS_INCOME) and no count ever.
   - `soft`: last count is more than 7 days old, or none ever but the plan is ready ("Optional: count your money to make this exact"). At most once a week.
   - `none`: otherwise. **Never every day.**
   Change the daily `checkin` reminder in `reminderPlan.ts` to send only for `needed` or a weekly `soft`. Keep the user's on/off setting. Update the copy to "Count your money (optional), 20 seconds".
4. **After any confirmed save in `/add` or the voice flow**, the spoken or written confirmation ends with the new **"Left today ₹X"** (and "₹Y kept for <goal>" when a goal exists). This is the connection the tester asked for.
5. Don't touch `safeToSpend.ts` or `balance.ts` maths. Their tests must still pass unchanged.

**Tests:** hero choice for all 4 situations; `checkinPrompt` table (none / 3 days / 8 days × plan ready / not ready); reminder plan sends no check-in nudge on day 2 after a count when transactions exist.

---

## Phase 6 (P2): goal ↔ spend connection on the Wish screen

- Each goal card shows "₹19 a day until 31 Dec" and "On track / ₹X behind". "Behind" = expected saved by today (straight line from creation) − saved.
- "Save today's ₹19" button → an existing contribution flow (a `saving` action, confirmed).
- When the person says "I saved 50 for shoes", the plan's goals-per-day is recalculated straight away.
- Check that the local `wish/` (`Wish`, no date field) and the DB `WishGoal` (has `target_date`) don't diverge. New goals from voice must be `WishGoal` with `target_date`. If the local `Wish` is still shown anywhere, either give it the date field or move it over. Report which one you chose.

---

## Order and size

| Phase | Size | Depends on |
|---|---|---|
| 1 Onboarding "everyday" | S (≈1 hr) | none |
| 2 Save intention vs deposit | M | none |
| 3 Usual earnings question + column | M | none |
| 4 `dailyPlan` engine | M–L | 3 (estimate field) |
| 5 Home + check-ins optional | L | 4 |
| 6 Wish screen connection | M | 2, 4 |

Ship 1 and 2 first as one release: they are bugs, and 2 writes wrong money data. Ship 3 to 5 together as the "connected money plan" release.

Commits (conventional): `fix(onboarding): understand "everyday" and Hinglish daily words`, `fix(voice): "want to save ₹X by <date>" creates a goal, not a deposit`, `feat(profile): optional usual daily earnings`, `feat(engine): income-based daily plan`, `feat(home): one connected daily number; check-ins become optional`, `feat(wish): per-day goal pace`.

## What to send back for review

For each phase, paste: the diff, the new and changed test files, and the full output of `make test` and `make build`. I will check these points:
- No float maths and no `Number(...) * 100` outside `lib/money.ts`. Every amount stays in paise until it is displayed.
- `not_mine`, expected payouts and loans never enter usual income.
- Future-tense sentences never create `saving` rows. Unclear ones ask the person.
- `safeToSpend.ts` and `balance.ts` and their tests are unchanged.
- The hero never shows a number when status is `NEEDS_INCOME`.
- Check-in UI or nudges never show on consecutive days once a plan exists.
- All 5 languages have the new lines (en, hi, kn, ta, te).
- The migration is reversible, nullable, has a range check, and RLS tests pass.
