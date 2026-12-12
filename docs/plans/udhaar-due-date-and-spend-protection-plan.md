# Plan: udhaar due dates by voice, and a spend number that protects bills and udhaar

Date: 2026-12-12. Found on the phone (account "Syed"). Read-only checks only; nothing was changed.

## What happened on the phone

| Record | Value |
|---|---|
| Bank check-in | ₹180 |
| Earned today (cash, voice) | ₹500 |
| Udhaar from Uday (you owe) | ₹500, due 15 Dec (3 days), reason saved: "I took Udhar from my friend of rupees 500" |
| Rent (bill, monthly) | ₹4,000, due 28 Dec |
| Daily home / work costs | not given |
| How you get paid | every day, income about the same |

Home shows **"You can spend today ₹590"** = ₹1,180 ÷ 2 days. The Why sheet says
"You also owe ₹500 that is not due yet, so it is not kept aside today." Rent is not
mentioned. Meanwhile "FLOVA says: Set aside ₹166" (₹500 ÷ 3 days for Uday), so the
advice and the spend number disagree.

If you spent ₹590 today and ₹590 tomorrow, you would have ₹0 on 15 Dec when Uday's
₹500 is due, and nothing put away for ₹4,000 rent on 28 Dec.

Voice transcripts are not stored anywhere (database, phone storage or logcat), so the
analysis uses the saved records plus replaying the same sentences through the code.

## Problem 1: "within 3 days" is ignored and FLOVA asks for the due date

Replaying the sentences through `detectVoiceActions` (today = 2026-12-12):

| Said | Due date read | Other problems |
|---|---|---|
| I took Udhar from my friend of rupees 500 and I need to pay within 3 days | none | |
| I took udhaar of 500 from Uday, I have to return it within 3 days | none | person not read |
| borrowed 500 from Uday, pay back in 3 days | none (even "in 3 days") | |
| borrowed 500 from Uday within three days | none | |
| Uday se 500 udhaar liya, 3 din mein wapas dena hai | none | **two** udhaar entries; person not read |

Root causes:
1. **The sentence is split into clauses** at "and" / ",". The udhaar reads a due date
   only from its own clause (`voiceActions.ts:295`, `detectDueDate(clause, …)`). The
   "need to pay within 3 days" clause has no amount and no money word, so it is dropped.
2. **`detectDueDate` (`billSetup.ts`) only knows "in N days"** with digits. Not "within",
   word numbers ("three"), or Indian phrasing ("3 din mein", "teen din", "3 दिन में").
   The reply reader `readDateReply` knows more, but it is only used *after* asking.
3. **Hinglish second clause** "3 din mein wapas dena hai" is seen as another udhaar
   ("wapas dena"), giving a duplicate with no amount. "Uday se" is not read as the person.

### Fix
- In `detectVoiceActions`: when a clause has **no amount and no money action of its own**
  and carries only a time ("within 3 days", "3 din mein", "by Friday", "wapas dena hai
  15 tarikh tak"), give that date to the udhaar / bill / loan just before it in the same
  sentence that has no date yet. Never across sentences, never overwriting a date said.
- One date reader for both first sentence and replies: `detectDueDate` learns
  "within / in / after N day(s)/week(s)/month(s)", word numbers (one–twelve), and
  "N din/hafte/mahine (mein|me|ke andar|tak)", "teen din", "दिन में", plus Kannada/Tamil/
  Telugu equivalents that the onboarding work already lists.
- A clause with no amount that only says when to pay back ("wapas dena hai", "return it")
  is not a new udhaar.
- Read the person from "<Name> se" (Hinglish "from").
- Still ask when the date is really missing. Never guess a date.
- Tests: every row in the table above, plus "took udhaar from Uday 500" (no date → asks),
  "within 2 weeks", "by 20th", and a two-sentence case that must not borrow a date.

Optional (needs your OK): Whisper sometimes writes "udhaar" as **"Aadhaar"**. Treat
"Aadhaar" as udhaar only when the same clause has an amount and took/gave/from/to,
because Aadhaar is also the ID card.

## Problem 2: bills and udhaar don't lower "You can spend today"

Root cause in `engine/safeToSpend.ts`:
- Bills are kept only when due **inside the planning window** (`c.dueDate <= horizonEndDate`,
  line ~289). For a daily earner the window is 2 days, so rent on 28 Dec counts for nothing.
- Udhaar you owe is kept only when due inside the window (`debtReserve: "due_soon"`,
  set in `spendPlanInputs.ts`). Uday on 15 Dec is 3 days away, so nothing is kept.
- The **borrowed ₹500 itself is counted as your spendable money**, though it isn't yours.
- Goals already have the right idea (a per-day share for each planning day:
  `goalDailyPaise × planningHorizonDays`), but bills and udhaar don't use it.

### How it should work (proposal)
Same engine, same integer paise. No second calculation engine and no AI math.

1. **Udhaar you owe with a due date: kept in full from the day you borrow.**
   Borrowed money is not income and not yours to spend. The Why sheet says
   "Kept for Uday (due 15 Dec): ₹500".
2. **Udhaar you owe with no date: kept in full too** (today: only if "all" mode). Wording:
   "Kept for Uday (no date): ₹500".
3. **Bills due after the window: keep a daily share.** Share = remaining ÷ days left
   until due, rounded up to the rupee. Keep share × planning days now, like goals.
   Bills due inside the window are still kept in full. Only bills due in the next 31 days
   count. Paid bills drop out.
   Why line: "Rent ₹4,000 on 28 Dec: keeping ₹250 a day (₹500 for these 2 days)".
4. If the money isn't enough for these, today's number is ₹0 and the sheet says what
   is short and by when ("You need ₹X more for Rent by 28 Dec"). No balance is changed.
5. "FLOVA says", Ask FLOVA, reminders and Insights read the same breakdown, so the
   ₹166 / ₹590 kind of mismatch can't happen again.

With your numbers this gives:

| | Now | Proposed |
|---|---|---|
| Money in hand | ₹1,180 | ₹1,180 |
| Kept for Uday (due 15 Dec) | ₹0 | ₹500 |
| Kept for Rent (₹250/day × 2 days) | ₹0 | ₹500 |
| Left for 2 days | ₹1,180 | ₹180 |
| **You can spend today** | **₹590** | **₹90** |

Alternative if full keeping feels too strict: spread Uday's ₹500 too (₹167/day), giving
₹173 today. Not recommended: the borrowed cash is already in your hand, and spreading it
risks not having it on the 15th.

### Files
- `frontend/src/engine/safeToSpend.ts`: bill daily share, debt kept in full, breakdown lines.
- `frontend/src/app/spendPlanInputs.ts`: pass the bill/debt settings.
- `frontend/src/app/spendExplanation.ts`: Why-sheet lines per bill and per udhaar.
- `frontend/src/app/financialAdvisor.ts`: tip reads the same kept amounts.
- `frontend/src/voice/voiceActions.ts`, `voice/billSetup.ts`, `voice/moneyMovement.ts`: due dates.
- Tests: engine (share math, rounding, cap at money in hand, paid/overdue, no date),
  voice (table above), and a Home/Ask/tip agreement test.

### Backward compatibility
- No database change. No past transaction or balance is touched.
- Accounts with no bills or udhaar get the same number as today.
- Existing engine tests asserting "due_soon" behaviour are updated on purpose, with the
  reason in the test name.

## Open decisions
1. Udhaar you owe: keep in full (recommended) or spread daily?
2. Bills: daily share up to the due date (recommended), or keep every bill due in 31 days in full?
3. Map "Aadhaar" → udhaar in money sentences: yes / no?
4. Still open from the earlier phone test: an empty daily home cost counts as ₹0 or unknown?
