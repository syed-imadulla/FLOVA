# Anti-gravity task: phone reminders + website Download section fit

Copy everything below the line into Anti-gravity.

---

You are working in the FLOVA repository (`/home/syed-imadulla/Desktop/FLOVA`, branch `dev`). FLOVA is a voice-first money companion for gig workers with irregular income: a React 18 + TypeScript + Vite + Tailwind app, shipped as a Capacitor 8.6.2 Android app (`in.flova.app`). Read `CLAUDE.md` first and follow it.

You have two jobs:
- **A.** Local reminders on the phone.
- **B.** A layout fix for the website's Download section.

Do not commit, push, bump the version, deploy, or release. Leave the work uncommitted for review.

## Hard rules (stop and report instead of working around them)

1. **Privacy, security and protection come first.** If any part of this needs something on the list below, **do not build that part**. Stop, and explain the issue in your final report:
   - sending data off the phone;
   - a new server, table or edge function;
   - weakening a security setting;
   - a permission beyond those listed in rule 3.
2. **No SMS or notification-listener access**, ever. No Firebase, FCM or server push. Every reminder is scheduled on the phone only.
3. **Permissions:** add `@capacitor/local-notifications` at the version that matches `@capacitor/core` 8.6.2. After `npx cap sync android`, check the merged manifest (`android/app/build/intermediates/merged_manifests/release/...` or `aapt2 dump badging`):
   - **Allowed new permissions:** `POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED` (restores reminders after a reboot), and `WAKE_LOCK`, if the plugin brings them.
   - **Never add:** `SCHEDULE_EXACT_ALARM` or `USE_EXACT_ALARM`. Inexact timing is fine.
   - **Keep in place:** the existing `tools:node="remove"` lines for the ad permissions in `AndroidManifest.xml` must stay.
4. **Protected files: import them, never edit them.**
   - `frontend/src/engine/`, `frontend/src/runway/`
   - `frontend/src/services/data.ts`, `frontend/src/lib/money.ts`
   - `sessionContext.ts`, `homeDashboardModel.ts`
   - the logic in `AddScreen.tsx`
   - existing migrations
5. **No new money maths.** Every amount, date and runway figure comes from the existing engine and data functions:
   - `calculateDailyRunway` / `analyzeCashShortage` in `engine/runway.ts`
   - `loadRunwayInput`, `listCommitments`, `listPayouts` in `services/data.ts`
   - `listPeerDebts` in `services/peerDebts.ts`

   Money stays in integer paise and is formatted with `formatINR` from `lib/money.ts`.
6. **No new screens** and no notifications inbox. The settings live inside the existing Profile screen.
7. **Never ask for notification permission at sign-up or first launch.** Ask only when the person turns a reminder on in Profile, or right after they save a bill (one gentle prompt, at most once).
8. **The website build is untouched by this work.** Everything in job A runs only when `IS_NATIVE_APP` is true (`src/native/platform.ts`). On the web it must do nothing.

## A. Local reminders

### What to send (four types, each with its own on/off switch, all on by default)

| Type | When | Stops when |
|---|---|---|
| **Bill** | 2 days before the due date at 9:00, and on the due date at 9:00, for each upcoming commitment (`listCommitments("upcoming")`) | The bill is paid, closed, edited or deleted. Re-plan on change. |
| **Evening check-in** | Once a day at the person's chosen time (default 20:00) | Cancel today's nudge as soon as anything was logged today (a transaction or a balance check-in). |
| **Low money** | When the runway shows a shortfall (`firstShortfallDate`) **before** the next expected payout date. At most once every 3 days. | Only send it if the latest balance check-in is at most 3 days old. If the data is older, send nothing (never warn on stale data). |
| **Udhaar / coming money** | On the due date of a peer debt someone owes the person (`direction` = owed to me, `due_date` set, `remaining_amount_paise > 0`), and on the `expected_date` of a scheduled payout | The debt is settled or the payout is received. |

**Quiet hours** are 22:00 to 07:00. Anything that would land inside them moves to 07:00 or 09:00.

### How it works

1. **Planner (pure).**
   - Create `frontend/src/notifications/reminderPlan.ts` with a pure function `buildReminderPlan(input, prefs, now)`. It returns the list of reminders for the next 14 days: stable numeric id, type, fire time, title, body, deep-link route.
   - It imports no Capacitor code and does no network calls, so it can be unit-tested.
   - IDs must be stable per item, for example a hash of the type, the commitment/debt/payout id and the date. Re-planning then replaces reminders instead of duplicating them.
2. **Scheduler.**
   - Create `frontend/src/notifications/reminderScheduler.ts`. It loads the data, calls the planner, cancels FLOVA's previously scheduled reminders, and schedules the new set.
   - It should expose `refreshReminders()` and `cancelTodaysCheckinNudge()`.
3. **When to re-plan.**
   - On app start, and when the app returns to the foreground (`@capacitor/app` is already installed).
   - After a successful save in Commitments, Payouts, People/udhaar and Check-in. Call `refreshReminders()` from those screens' success paths, never from `data.ts`.
   - When Home mounts, call `cancelTodaysCheckinNudge()` if there is activity today. Don't touch `AddScreen.tsx` logic.
4. **Preferences.**
   - Store them on the device in `localStorage` under the key `flova.reminders.v1`. No database change, and nothing leaves the phone. Store the four on/off switches plus the check-in time.
5. **Notification channel and privacy.**
   - Create one Android channel, "FLOVA reminders", with default importance (no heads-up spam) and **private lock-screen visibility**. Amounts are then hidden on the lock screen.
   - Keep the text short and calm. Never use shaming or urgent wording.
6. **Language.**
   - Write the title and body in the person's `preferred_language` (en, hi, kn, ta, te).
   - Follow the existing per-language pattern in `frontend/src/onboarding/voiceOnboarding.ts` (records keyed by language).
   - Examples (English):
     - Bill: "Rent ₹5,000 is due in 2 days. Keep it aside."
     - Bill, due today: "Electricity ₹800 is due today."
     - Check-in: "How did today go? Tell FLOVA in 20 seconds."
     - Low money: "Your money may run short before your next payout on 15 Dec. Open FLOVA to see why."
     - Udhaar: "Ramesh said he would pay ₹500 today."
7. **Tapping a notification** opens the matching existing screen: bills, check-in, home, people/udhaar or payouts. Read `App.tsx` for the real route paths and use the existing in-app navigation.
8. **Profile settings.**
   - Add a "Reminders" card to `screens/ProfileScreen.tsx`, matching the existing `Card` style. It has four switches, a check-in time picker, and one line: "Reminders are set on this phone only."
   - If the switch is turned on and permission is denied, show a short note on how to allow notifications in Android settings. Don't ask again automatically.
   - Turning a type off cancels its scheduled reminders immediately.
9. **Logout and account deletion** must cancel all scheduled reminders. Delete is in Profile → Your data, through `services/privacy.ts`.

### Tests (must pass)

- Put unit tests in `frontend/src/services/__tests__/reminderPlan.test.ts`. The test glob only covers that folder and the engine folders.
- Cover at least:
  - bill reminders at 2 days and on the due day;
  - none for paid bills;
  - quiet-hours shifting;
  - stable ids across re-plans;
  - no low-money warning when the check-in is stale (more than 3 days);
  - no low-money warning when the shortfall falls after the next payout;
  - at most one low-money warning per 3 days;
  - udhaar only for money owed to the person with a remaining amount;
  - the check-in nudge is skipped for a day that has activity;
  - switches that are off produce nothing;
  - every language produces non-empty text.
- Run, from the repo root:
  - `make test`
  - `cd frontend && npx tsc -b && npm run build`
  - `cd frontend && npx cap sync android`

  All must pass. Report the real numbers.

## B. Website: Download section must fit one screen

File: `frontend/src/components/landing/FlovaInstallApp.tsx`.

**The problem.** On a laptop (about 1920×945 or 1366×768 viewport), the bottom of the section ("How to install" steps and the "All versions and older APKs" link) sits below the bottom of the screen and can't be reached.

**Root cause.** The section is `lg:sticky lg:top-0 min-h-[100svh]` inside a tall wrapper (`lg:h-[235svh] lg:-mb-[100svh]`) for the stacking-card scroll effect. When its content is taller than the viewport, the pinned part hides the rest.

**Fix**
1. **Make the content fit one screen on laptops:**
   - smaller heading on `lg` (for example `lg:text-5xl` instead of the current size);
   - less vertical padding (`lg:py-10`);
   - tighter spacing between blocks;
   - the three capability cards on one compact row;
   - the "How to install" steps in a compact style (smaller text, less spacing).

   Keep every piece of content and link. Keep the brand colours and the stacking-card effect.
2. **Safety net.** Apply the sticky behaviour only when the viewport is tall enough for the content, for example with a `min-height` media query or a measured check. Below that height the section scrolls normally, so nothing can ever be cut off.
3. Phones and tablets keep a normal scrolling layout, and nothing may overflow horizontally.
4. The navbar must not cover the "Get FLOVA for Android" badge.

**Verify** in a browser at 1920×945, 1440×900, 1366×768, 1280×720, 768×1024 and 375×812:
- all text, the Download button, the install steps and "All versions and older APKs" are fully visible and clickable;
- there is no horizontal scroll;
- the scroll effect still works.

Take a screenshot at each size.

## Final report (what to send back)

1. Files changed and created.
2. The exact new Android permissions from the merged manifest.
3. Test, typecheck and build output with real counts.
4. Screenshots of the Download section at the six sizes.
5. Anything you did **not** build because of rule 1, and why.
6. Anything unclear that you guessed.
