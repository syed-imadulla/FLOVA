# Changelog

All notable changes to the FLOVA platform are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.12.1] - 2027-01-02

### Changed
- The app's name is written **Flova** everywhere: the app icon, widgets, screens, website, manuals and README (it was all capitals, FLOVA). The voice still says it as one word.
- Home greets you by time of day ("Good morning, Syed") instead of "Namaste", and voice onboarding opens with "Welcome" in your language (स्वागत है, ಸ್ವಾಗತ, வரவேற்கிறேன், స్వాగతం): greetings that suit everyone, whatever their religion or region.

## [2.12.0] - 2027-01-02

### Changed
- **FLOVA's own voice is back.** Sarvam Bulbul v3 "Shubh" says every line again: questions, "Save it?" and answers, as in v2.10. Bhashini is only the backup when Sarvam fails or a daily limit is reached. Questions with an amount in them have their own daily limit (200 a day), apart from answers.
- The voice says FLOVA like "Flo-va" (not "Flava").
- Home loads faster: all nine of its queries start together (one waited for another before), and screens opening at the same moment share one load instead of sending it twice.
- On a weak network, loading your data tries again twice (after 0.5 s and 1.5 s) before showing an error. Real errors are not retried.
- With animations turned off in Android settings, FLOVA no longer slides, pulses or animates.
- Security rules on invoices, wish goals, loans, money transfers, crash reports and rate limits work out who you are once per query instead of once per row (the Supabase-recommended form). Same rule, faster at scale.

### Fixed
- "Yes, save" said and tapped at the same moment saves once.

### For developers
- Server functions can be tested on production before anyone uses them (`make smoke FN=<function>` deploys a `-smoke` copy only the test phone calls) and put back in one step (`make rollback FN=<function> REF=<release>`, deployed from that release, never from unfinished work). Both show what they will deploy and ask before doing it.
- The voice screen's question cards, entry list and helpers are in their own files (`components/voice/`, `voice/voiceScreenModel.ts`, with tests); behaviour is unchanged.
- CLAUDE.md rewritten as the starting guide for new engineers and AI agents: current models and voices, where each thing lives, how one voice entry flows, design trade-offs and known pitfalls.
- A database test fails if a security rule goes back to the slow per-row form.
- Automated checks scan every commit for leaked keys (Gitleaks).
- 25 old plans, sprint notes and phase reports moved to `docs/archive/` (history, not the current design).

### Removed
- 38 unused files: two old website designs, old demo screens and hooks nothing used.

## [2.11.3] - 2026-12-31

### Changed
- **Lower voice costs.** Answers to your questions use Sarvam's newer Bulbul V4 Flash voice (a third cheaper, faster), with a voice made for each language. FLOVA's own questions and prompts ("Cash or bank?", "Say yes to save") use Bhashini, which is free.
- Short prompts with no amounts are spoken by Sarvam once and saved for everyone, so they sound human, play at once and cost nothing after the first time. Prompts with amounts use Bhashini (male voice, to match).
- English text is read by an English voice even when another language is chosen (it sounded like no language before).
- The voice greeting is in Hindi, Kannada, Telugu, Tamil or Malayalam when that is your voice language.

### Fixed
- "50 खर्च हुए", "20 रुपए लग गए", "आई स्पेंट ट्वेंटी रुपीस": FLOVA asks what the money was for again. A note that only copies the sentence back is never taken as the purpose, and the odd "₹50 on 50 खर्च हुए" label is gone.
- English numbers in Hindi letters ("ट्वेंटी", "फाइव हंड्रेड") are read, so their amount is kept.
- Questions are spoken when you type too, and the first question is no longer swallowed by the greeting still playing.
- Leaving the voice screen or switching to Type stops FLOVA talking; a late reply no longer speaks over another screen.
- Tapping an answer button keeps FLOVA in your language (it switched to English).
- The save question is now "₹20 खर्च हुए। सेव करूँ? हाँ या नहीं बोलिए।": short words the phone hears reliably, with no "0 आए".
- FLOVA's name is spoken as one word ("Flova", फ्लोवा, ಫ್ಲೋವಾ…), not spelt out letter by letter.
- The undo message after deleting an entry is now a white FLOVA card (what was deleted, a green Undo button and a thin bar showing the time left), centred above the bottom bar instead of a black strip that ran off the screen.
- **Spoken replies were silent on some phones:** the phone's audio player stopped every reply at 0 seconds while FLOVA thought it had spoken. Replies now play through Web Audio (like the listening sound), and fall back to the phone's own voice if that ever fails.
- "मैंने आज 1000 रुपए खर्च किए" (nothing about what it was for) asks "किस चीज़ पर खर्च किया?" again before home or work; words like "रुपए खर्च किए" no longer count as a purpose, in any language.
- Number words that the phone's Hindi speech recognition runs together ("आजहजार", "हजाररुपए", "पांचसौ") are split and read, instead of losing the amount.
- Hindi amounts with डेढ़, ढाई, साढ़े, सवा and पौने ("डेढ़ हज़ार" = 1,500, "साढ़े तीन सौ" = 350) are read right.
- An answer that reuses words from FLOVA's question ("यह काम के लिए था" to "घर के लिए या काम के लिए?") was taken for FLOVA's own voice and ignored.
- When FLOVA does not understand an answer, it now always says sorry and asks the same question again in your language, for every question (cash or bank, home or work, who paid, the amount, and the rest), instead of going quiet or asking in English.
- Sarvam replies are limited to 15 per 10 minutes and 40 a day per person; after that answers use Bhashini instead of the phone's voice.

## [2.11.2] - 2026-12-31

### Added
- **Settle group shares from Udhaar.** Each person you owe (or who owes you) for group expenses gets one row with **I paid back** / **Got it back**: one amount, one question, one **Yes, save** settles all their shares, oldest first.
- Paying back or getting back money (udhaar or group share) asks **Cash, UPI or bank**. Cash moves your cash; UPI and bank move your bank balance.
- **Split a shared bill by voice:** "Lunch 900 with Ravi and Asha, I paid, split equally" saves one group expense with everyone's share. FLOVA asks who shared it and who paid when you don't say.
- More money talk on the big mic: "I gave Ravi 500, he will return" (lent), "Ravi gave back 200" (money in), "I settled my group share with Ravi" (settles group shares), "Put 200 in my phone wish" (saves into that wish), and questions about your next kisht.
- Ask what happens if you spend more than today's safe money: FLOVA explains that the extra is shared over the days until your next money (each of those days gets a little less), nothing is blocked, expected money is not touched, and the limit is worked out fresh every morning.

### Changed
- **New listening sound:** a soft breath with a low hum when the mic starts and stops, instead of the two clicks.
- **Spoken replies:** Sarvam's voice first, Bhashini (Government of India, a voice trained for each language) as its backup, then the phone's own voice.
- Questions asked in plain English are answered in English, whatever voice language is set.
- The repayment card scrolls into view when opened, instead of opening above the list.
- When the voice service refuses for a lasting reason (out of credit, or the per-person limit), FLOVA uses the phone's voice straight away for 10 minutes instead of waiting on each reply.
- The website's first download is about 75% smaller (155 KB → 38 KB compressed): Home, the money engine, reminders and the phone's Google sign-in now load only when needed.

### Fixed
- "Ravi gave back 200" was saved as you paying Ravi.
- "When is my next kisht?" answered with a bill.

## [2.11.1] - 2026-12-26

### Added
- **Show older entries** at the end of Activity (it stopped at the newest 200 before).
- Spoken replies (Sarvam, a paid API) have a per-person limit: 40 per 10 minutes, 300 a day. Past it, FLOVA speaks with the phone's own voice.
- A database test fails if any table is ever left without row-level security.

### Changed
- Activity asks for entries, cash counts and coming money at once instead of one after another.
- Voice, receipt and spoken-reply requests give up after a set time (50 s, 70 s, 15 s) and fall back, instead of waiting forever; the voice server also limits its own calls to Groq.
- The UPI duplicate check matches `%` and `_` literally.

## [2.11.0] - 2026-12-25

### Added
- **Touch feedback.** A soft system tick on taps, a click when an entry is saved, a buzz when something goes wrong, and start/stop feedback on the mic. Uses the phone's own effects and follows its touch-vibration setting; Profile → Touch feedback turns it off.
- **Undo after deleting an entry.** The confirm step shows the amount; after Delete the entry leaves the list and an Undo bar shows for 6 seconds before anything is removed.
- **Download entries as a spreadsheet (CSV)**, next to the full JSON backup.
- **Private crash reports** saved to your own account (no outside tracker, personal details stripped, kept 90 days).
- **Cookie Policy** and **Delete your account** pages; a one-time "no tracking" notice on the website.
- **FLOVA's own listening sounds.** A soft rising sound when the mic starts and a falling one when it stops, instead of the speech service's stock beeps.
- **Raised mic button** on the Speak widget and on the Speak tile of the 3×2 and 4×2 widgets, with one light buzz on tap.
- `make backup` saves a dated copy of the production database.

### Changed
- "Download my data" now includes invoices, Wish goals and crash reports.
- Widget cards ripple when pressed; the widget picker shows the new mic button.
- The "screen could not load" page matches the app's light design.
- The 404 page is hidden from search engines.

## [2.10.0] - 2026-12-24

### Added
- **Home screen widgets, redesigned.** **Speak** (2×2): a big mic button and the word Speak; tap it and FLOVA starts listening. **Quick actions** comes in three sizes: 2×2 (four buttons), 3×2 and 4×2 (a big Speak tile with Add, Receipt and History). They follow your phone's light or dark mode, use FLOVA's haldi gold only on the mic, and on Xiaomi phones sit square with the system widgets with the name "FLOVA" underneath. Each size shows a real picture in the widget list.

### Fixed
- **Tapping a widget when FLOVA is closed opens the right screen.** It used to land on Home; now Speak opens the voice screen and Add, Receipt and History open theirs.

### Docs
- The README, User Manual, Tester Guide and website mention the widgets.

## [2.9.0] - 2026-12-22

### Changed
- **"You can spend today" is a limit for the day.** It used to be worked out again from the money left, so spending ₹65 lowered it by only ₹35 and nobody could tell why. Now FLOVA works out today's limit from the money you had before today's spending, and every spend comes off it rupee for rupee: **Left to spend today ₹16** (of ₹119 · spent ₹103). Money that comes in later raises the limit. Paying a bill you mark paid today is not counted as spending. Going over is said plainly: "₹37 over today's ₹56", and **Why this amount?** adds "tomorrow will be about ₹19 lower". Home, Ask FLOVA and reminders show the same number.
- **Bills fill up a pot.** A bill due after the days FLOVA plans for now fills up a little each day from the day it was added (a repeating bill from its previous due day): ₹3,000 rent added 30 days before it is due keeps ₹100 a day, so by day 23 ₹2,300 is kept, not only two days' share. The money builds up instead of being needed all at once. A bill added today keeps the daily share, as before. **Why this amount?** shows it: "Rent ₹3,000 is due 31 Dec. Since 1 Dec, ₹100 a day goes into it, so ₹2,300 of it is kept now."
- **Ask FLOVA's bill tip uses the same pot.** "How much should I keep aside for my bill?" now gives the same daily amount as the sheet (₹6 a day for ₹59 added 10 days before it is due, not ₹9), and says how much is already kept.

### Docs
- The User Manual and Tester Guide explain the day's limit and bill pots.

## [2.8.2] - 2026-12-13

### Changed
- **Udhaar due later is shared over the days, like bills.** "₹1,000 from Uday, pay back in a week" no longer takes all ₹1,000 out of today's number: FLOVA keeps ₹143 a day (what is owed ÷ days until due, rounded up to the rupee) for each day until money comes, so the full amount is there on the due day. Udhaar due before money comes, overdue, or with no date is still kept in full; group shares stay in full. **Why this amount?** and the FLOVA tip show each part ("₹143 a day towards ₹1,000 for Uday (due 20 Dec)"). Balances and entries are not changed.

### Fixed
- **Voice never uses an amount you did not say.** "मैं उधर के पैसे सारे खर्च कर दिए" had saved a ₹2,000 spend nobody said. Now FLOVA asks "how much?". Amounts said in words still work ("दो हज़ार", "डेढ़ सौ", "ढाई हजार", "ಐನೂರು", "2k"), and paying back by voice also needs a said amount.
- **Every spoken entry gets the full check.** Entries that went through the older one-at-a-time path now open the same "Is this right?" list, so cash or UPI, category and the "more than your money" question are always asked.
- **Bills tile shows only bills.** Udhaar, group shares and loan kisht show on the **Udhaar & loans** tile, with the next one and a days-left badge.
- **Paying back asks cash or bank.** Both voice paths ask "in cash, or from your bank / UPI?" (Record waits for an answer), and the repayment moves that balance instead of "not marked".
- **The same udhaar said twice is asked about.** Same person, side and amount on the same day: "You already saved ₹50 from Uday today. Is this another udhaar?" No drops it; yes keeps it. In English, Hinglish, Hindi, Kannada, Tamil and Telugu.
- **Names are read from more sentences:** "उदय को 50 वापस दिए", "मैंने उदय से 500 उधार लिए", "paid Uday back 50".
- **The FLOVA tip names each udhaar due date:** "₹100 for Uday (due 15 Dec) and ₹1,000 (due 20 Dec) are already kept aside".

### Docs
- New 2-page **Tester Guide** (PDF) for people testing the app; the User Manual is updated for 2.8.2.

## [2.8.1] - 2026-12-13

### Added
- **FLOVA asks before saving a spend bigger than your money.** After a cash count, a spend larger than what FLOVA counts is asked about before anything is saved (money coming in earlier in the same sentence counts first):
  - Bank or cash alone is short, but you have enough in all: "FLOVA counts only ₹180 in bank / UPI. You also have ₹500 in cash. How did you pay ₹680?" → **My bank had more**, **Part cash, part bank** (two lines you check) or **Udhaar / loan**.
  - Not enough anywhere: "FLOVA counts only ₹680 with you in all. Where did the other ₹507 come from? Did you take udhaar or a loan?" → **I had more money** or **Udhaar / loan**.
  - **Udhaar / loan** adds an udhaar and asks who, how much, cash or bank, and when you pay it back. Asked in English, Hinglish, Hindi, Kannada, Tamil and Telugu.
- **Udhaar keeps cash or bank.** Every udhaar asks "in cash, or to your bank / UPI?" ("not sure" is fine), so borrowed or lent money moves the right balance instead of showing as "not marked". Older udhaar stay as they were.

### Fixed
- **"Zero" and "don't know" are different.** A daily cost said as "zero", "nothing", "kuch nahi" is ₹0; skipped or "don't know" stays unknown and FLOVA learns it from your entries. Home, Ask FLOVA, reminders, safety money and Insights now all treat an unknown cost the same way, and ask for the missing one in one plain line ("Add your daily home cost… Put 0 if it is nothing").
- **Cash or bank below zero is asked about at once.** Home's "Check in by voice" card now shows when cash or bank goes below zero, even if you counted earlier the same day. Your entries and balances are never changed.

### Database
- `20261213000100_peer_debt_money_method`: optional `peer_debts.money_method` (`cash` | `bank`); existing rows stay empty. Already applied to production.

## [2.8.0] - 2026-12-12

### Changed
- **One daily number: "You can spend today".** Home, Ask FLOVA and reminders show the same amount. It spreads your money over the days until money usually comes (learned from your entries, or your "how do you get paid" answer) and first keeps aside:
  - **Udhaar you owe, in full**, whatever its date: borrowed money is not yours to spend.
  - **Bills due soon, in full**, and a **daily share of later bills** (what is left ÷ days until due, up to 31 days ahead): rent ₹4,000 in 16 days keeps ₹250 a day.
  - Goals, and slow weekdays / weeks of the month / months learned from your income history.
  - Money you expect is never counted until it arrives. Your balances are never changed.
- **"Why this amount?"** on Home shows each part: what you have, every amount kept and for whom ("Kept for Uday (due 15 Dec)"), each bill's daily share, the days covered, and how much more is needed when money is short.
- **FLOVA says** agrees with the number: "₹500 for Uday (due 15 Dec) is already kept aside" instead of a separate set-aside amount.
- Ask FLOVA's "How much can I spend today?" answers with Home's daily number (it gave the amount until money comes).
- Money-in-hand check-in appears only when needed: first time, after 14 days, when money is not marked cash or bank, or when it goes below zero.

### Added
- **Moves between your own money** (bank → cash, cash → bank) are recorded as transfers, never income or spending. Voice: "Withdrew 200 from ATM", "Took out 200 from bank", "bank se 200 nikale", "200 bank me jama kiya".
- **FLOVA learns your daily home and work costs** from real entries after 14 days. Profile shows learned vs. your own number, with a choice of which to use.
- **Safety money for slow weeks** with a named amount (about a week of usual spending), **Start safety money** and **I kept ₹Y aside** on the slow-week card, a **Next week** card on Home, upcoming expenses in Insights, and Ask FLOVA answers for slow-week, safety and next-week questions.
- Onboarding understands "every day / everyday / day by day" (also Hindi, Kannada, Tamil, Telugu) for "how do you get paid".
- Migrations `20261212000100_money_transfers.sql` and `20261212000200_learned_essentials.sql` (already applied to production).

### Fixed
- Voice: "I want to save 500" becomes a goal, never money already saved.
- Voice asks cash / UPI / bank when the method is not said, and earned vs. given for money coming in. Paying a known bill by voice offers to mark that bill paid.
- Voice: a pay-back date in the same sentence is kept: "…and I need to pay within 3 days", "3 din mein wapas dena hai". "3 days" is no longer read as ₹3 (which also made a second udhaar). Dates understand "within", "in the next", number words and "din / hafte / mahine mein". "Uday se" / "Ravi ko" and "took udhaar from Uday" read the person.

## [2.7.0] - 2026-12-10

### Changed
- **One Udhaar & loans screen.** Udhaar and Lend & borrow were two screens over the same records; now there is one (More → Udhaar & loans), with two tabs that always say which way the money goes: **I have to give** and **I will get**. Adding, paying back, getting back, editing and deleting all start from there; tap a name for the history, or "Everyone" to add or edit a person. Old links to Lend & borrow open the new screen.
- **Same "still to give" everywhere.** Home's tile shows **Give ₹X · Get ₹Y** (never netted), and the slow-week card and Ask FLOVA say **This month: took ₹X · gave back ₹Y** and **Still to give ₹Z**, now including your open group shares. "Debt this month" and the Hindi "इस महीने उधार" (which also meant money owed to you elsewhere) are gone.
- "When was it?" on new udhaar uses the real date, so old udhaar typed in today is not counted as taken this month.
- Words: Group is "ग्रुप" in Hindi (was "टीम"); help text in Bills and Month points to Udhaar & loans.

### Added
- **Loans & EMI.** Bank, finance-company and app loans now live in Udhaar & loans under **I have to give**: "Bike · ₹38,400 left · 12 kisht left · next 5 Jan", with **I paid this kisht** (asks first, then offers to record the expense) and **Close this loan**. Each remaining kisht is an ordinary bill, so only the kisht due soon are kept out of safe to spend, never the whole loan. Existing "Debt / EMI" bills can be moved in with **Move my EMIs here**. Bills lists only each loan's next kisht with "₹ left". Loan kisht left count in **Still to give** on Home, the slow-week card and Ask FLOVA; kisht paid this month count as **gave back**.
- **Loan interest, without guessing.** Add the amount borrowed (after any down payment) and FLOVA shows the exact interest (kisht × kisht count − amount borrowed), how much of what is left is interest, and the real yearly rate. A "10% flat" dealer loan shows as about 18% a year. Don't know your EMI yet? Choose **I know amount & rate** (flat or reducing) and FLOVA works out an approximate kisht to check against your loan papers. The kisht you really pay always stays the number used for planning. You can add details to a loan later from its detail sheet.
- Voice: "I took a bike on EMI, 80,000 at 12% for 2 years" or "Bajaj se bike li EMI pe, 3200 ki kisht, 24 mahine" (English, Hinglish, Hindi) becomes a loan in the "Is this right?" sheet. FLOVA asks only what is missing, one question at a time, and listens for the answer like udhaar and bills: who gave it, how many kisht are left, flat or reducing (only when the kisht must be worked out), the kisht, and the next date. Questions in English, Hinglish, Hindi, Kannada, Tamil and Telugu; nothing is saved until you say or tap **yes**.
- Voice: "bike ki kisht di" (kisht / kist / qist) is treated as an EMI payment, never as udhaar.
- Migration `20261211000200_loan_details.sql`: optional `principal_paise`, `total_kisht`, `interest_rate_bp`, `rate_type` on loans (checked so the kisht never add up to less than the amount borrowed), `set_loan_details`, `create_loan` takes the details.
- Migration `20261211000100_loans.sql`: `loans` table (owner-only), `commitments.loan_id` and `paid_on`, `create_loan`, `convert_commitment_to_loan`, `close_loan`, audit log and Download my data include loans.
- **Reminders for money you have to give back**: 2 days before and on the "give back by" date at 9:00, named and gentle, in 5 languages (Profile → Reminders → "Money I have to give"; the old udhaar switch is now "Money I'll get").

## [2.6.0] - 2026-12-10

### Added
- **Good week, lean week: break the borrow-repay loop.** FLOVA learns each person's normal week from their own earnings (median of the last 8 Mon–Sun weeks, Asia/Kolkata; customer money never counts).
  - **Good week:** "Keep ₹1,400 for a slow week?" moves part of the extra into **Slow-week money**, which is then kept out of safe to spend. The same extra is never offered twice.
  - **Short week:** "Use your slow-week money instead of borrowing?" A new `withdraw_from_wish_goal` function takes money out safely (owner check, row lock, never below zero).
  - **Debt down:** in a good week FLOVA also suggests paying back part of what you owe (top-priority udhaar first, more if it is overdue or due within 7 days) and Home shows "Debt this month: down ₹X". Recording a payment always asks "Only after you have paid".
- **Learned income swing:** the slow-week target is sized from the worst run of short weeks (1 to 3 weeks of costs), and safe to spend protects longer when income often stops for many days (only ever adds days to the work-profile default, max 18).
- **Sunday 7 pm reminder** when a good week still has money to keep or udhaar to pay back (5 languages, switch in Profile → Reminders). It updates itself after you act and never carries an old week's amount.
- **Ask and speak it:** "Am I ready for a slow week?" answers with the same numbers as Home; "Keep 1000 for slow week", "Use 500 from slow week money" and "Paid back 700 to Anil bhai" each show a confirm card first.
- **Home stays simple:** Slow-week money is the second card in the top carousel; the four shortcut tiles stay in view. Hindi card text when the app language is Hindi.
- Migration `20261210000300_wish_withdrawals.sql` (table readable only by its owner; written only by the withdraw function).

### Fixed
- The headline wish and plain "save 500" no longer pick the slow-week pot.
- A full slow-week pot stays protected after reaching its goal.

## [2.5.0] - 2026-12-09

### Added
- **Reminders on the phone**: bill reminders (2 days before and on the due day, 9:00), one evening check-in nudge at a chosen time (skipped on days something was logged), a low-money heads-up (only when the last balance check-in is at most 3 days old, at most once in 3 days, at 9:00 or 18:00), and udhaar / coming-money reminders on the promised or expected date. Written in the person's language; tapping one opens the matching screen.
- **Reminder settings in Profile**: one switch per type, a check-in time between 7:00 and 21:30, and "Turn on reminders", which is the only place notification permission is asked (plus one gentle offer after saving a bill). Never asked at sign-up.
- **Private by design**: reminders are planned and set on the phone only (`@capacitor/local-notifications`), nothing is sent to a server, amounts are hidden on the lock screen, and quiet hours are 22:00 to 07:00. Signing out or deleting the account cancels all reminders. Money figures come from the existing runway engine (`src/notifications/reminderPlan.ts`, `reminderScheduler.ts`).
- New permissions: notifications, restore reminders after restart, wake lock. No exact-alarm permission: reminders are inexact on purpose, so Android never opens the "Alarms and reminders" settings page.

### Fixed
- **Website Download section fits the screen**: on laptops the install steps and "All versions and older APKs" link were cut off below the pinned section. The section is more compact and only pins when it fits the screen height.

## [2.4.0] - 2026-12-09

### Added
- **Any work, in your own words**: onboarding accepts any answer to "What work do you do?" ("mehendi at weddings", "सिलाई का काम", "bamboo baskets at the weekly market"). FLOVA keeps the person's words (`profiles.work_description`), picks the nearest work type instantly for known words, and reads anything else with the new `understand-work` edge function (Groq, rate limited 15 per 10 min / 60 per day). The work-cost question then uses costs of that work ("like henna cones or travel"), and the voice assistant files purchases for that work as work expenses. Profile has an "In your own words" field. Migration `20261210000200_work_in_own_words.sql`.
- **The website is only a landing page**: no sign-in or sign-up on the web; the navbar, call-to-action and footer download the latest APK, link to all older versions (GitHub releases) and explain how to install. Login, sign-up and every app screen exist only in the Android app. `/privacy`, `/terms` and `/reset-password` (opened from password-reset emails) stay on the web.
- **Same look on every phone (Android app)**: screens are laid out at one design width (390 px) and scaled down to fit narrower phones (never below 86 %), so cards, text and the bottom bar keep their proportions instead of wrapping (`src/native/fitViewport.ts`, `setUseWideViewPort` in `MainActivity`). The Voice screen's mic shrinks on short screens.
- **Your data in Profile**: "Download my data" saves everything FLOVA stores as one JSON file (a download on the web, the Android share sheet in the app), and "Delete my account" removes the account, every record, the audit history and receipt photos after typing DELETE (`20261210000100_data_access_and_deletion.sql`: `export_my_data`, `delete_my_account`).
- **Privacy Policy and Terms of Use** (`/privacy`, `/terms`), written for the DPDP Act 2023: what is collected, the services that process it (Supabase, Groq, Sarvam AI, Google, Vercel), no ads or trackers, no AI training, 18+, rights and contact. Linked from sign-up, login, Profile and the website footer.
- **Consent at sign-up**: an "I am 18 or older and agree" box is required before email or Google sign-up; the time and terms version are saved with the account.
- **Social preview image** (1200×630) and Open Graph / Twitter tags, and a new 404 page in the app style.

### Removed
- **Installable web app (PWA)**: no web manifest, install button or offline cache. Browsers that installed the old web app get a self-removing service worker that clears its cache on the next visit. Sharing to FLOVA stays on Android.

### Fixed
- **APK is 5.8 MB instead of 67 MB**: the website's download folder (with the previous APK) was being packed into every APK; the Android build now skips it (`ignoreAssetsPattern` `!download:!*.apk`). Faster download and install, and one less reason for scanners to look twice.
- **Typing still listening**: after "Type instead" (onboarding, voice check-in) or the Type tab (Voice screen), the mic no longer starts by itself, and focusing a text box stops any listening.
- **Onboarding and check-in footer position**: the Type / Skip area sat too low on some phones and off-screen on others; the screens now fill exactly the visible height above the gesture bar (shared `TalkFooter`).
- **Play Protect / "might be harmful" warnings**: the APK no longer contains the unused Facebook sign-in SDK, which added advertising-ID, ad-services (Topics, attribution, custom audience) and install-referrer permissions. Only Google sign-in is bundled, and the manifest blocks those permissions.
- **Faster first screen**: Baloo 2 and Hind are bundled with the app instead of loaded from Google Fonts (and eight unused Google font families were dropped); `/assets` is cached for a year.
- **Readability**: faint text is darker (`#766C5E`) and passes WCAG AA on cream and white.
- **Website claims**: voice languages are listed correctly (English, Hindi, Kannada, Tamil, Telugu; not "10+"), "Offline voice" removed, APK size corrected.
- **Plain error messages** on login and sign-up ("That email and password don't match…" instead of raw server text).
- **Receipt reading** gives up after 30 seconds instead of waiting forever, and offers manual entry.

## [2.3.0] - 2026-12-09

### Added
- **Voice onboarding**: pick one of five languages (English, Hindi, Kannada, Tamil, Telugu), then FLOVA asks short questions out loud and reads spoken replies. Unclear replies get a simpler question with examples; nothing is saved until the person says yes to the summary. Redo it from Profile → "Answer these by voice".
- **Voice check-in**: right after onboarding, and from a new "Check in by voice" card on Home when today's check-in is not done, FLOVA asks for cash in hand, bank / UPI and money held for others, reads back the total and saves only after a yes (`/checkin/voice`).
- **Spoken numbers and dates in all five languages** for voice follow-ups ("five hundred", "पांच सौ", "ಐನೂರು", "1.5 lakh", "9 तारीख", "20 ನೇ ತಾರೀಖು"); follow-up questions and confirmations are asked in the chosen language.
- **Coming money and cash counts work offline** with local matching when FLOVA AI is unavailable.
- **Website in the Haldi & Peacock look**: the landing page uses the app palette (peacock green, haldi, chalk cream, warm ink), and every phone mockup now shows the current app screens (Home with the peacock band and voice check-in card, the Speak screen, a bill set up by voice with the review sheet, and the voice cash count).

### Fixed
- **Dates taken as money**: "9th of December" given as an amount is refused and asked again; as a due date it is read correctly.
- **Invented amounts**: AI candidates with an amount the person never said are dropped.
- **"FLOVA AI is offline"** now shows the real reason (daily limit, too many requests, sign-in expired, no internet). The process-voice limit is raised to 40 per 10 minutes and 400 per day (`20261209000100_raise_voice_rate_limit.sql`).
- **Status bar** now takes the actual colour of the top of every screen (read from the page on navigation and scroll) with matching light or dark icons, replacing the per-screen list.
- **Onboarding reply bubble** no longer shows the previous answer under the next question, and replies appear sooner. Onboarding understands words the phone writes in local script ("स्विगी", "डेली", "मैं सैयद हूँ", "illa").

## [2.2.1] - 2026-12-08

### Fixed
- **Adaptive Android Status Bar & Theme Colour**: Replaced the fixed `#f6f7f4` status-bar overlay with `--status-bar-bg`, dynamically syncing the top bar background (`#0B5D4F` peacock green on Home `/app`, `#FBF6EC` chalk cream on all other screens), `<meta name="theme-color">`, and native Android status bar icon contrast (`FlovaSystemUI` bridge in `MainActivity.java`).

## [2.2.0] - 2026-12-08

### Added
- **Haldi & Peacock UI Redesign (Phase 22)**: Warm chalk/peacock/haldi/terracotta/indigo visual system with `Baloo 2` + `Hind` typography, floating pill navigation with raised centre mic, swipeable 3-card Home hero carousel, 2×2 action tiles (`Bills`, `Udhaar`, `Gullak`, `Bill photo`), bilingual English + Hindi sub-labels, and `ListenButton` TTS playback across Home and Insights.
- **Readable Insights Charts & Battery Runway**: Weekly/monthly `Earned / Spent / Kept` summary trio, `Money in and out` dual-bar chart with single best-day label, 7-segment `How long will money last?` battery, top-4 `Where money went` bars, and Gullak jar progress.
- **Redesigned Activity, Voice & More**: Day-grouped Activity cards with daily net chips and `not_mine` COD custody callout, peacock radial-gradient Voice listening card with high-contrast haldi confirmation card, and 3-column `IconTile` grid on More.
- **Voice Actions & Batch Follow-Ups (Phase 22e)**: Structured voice action saving and batch follow-up handling with unit test coverage.
- **Native Android Release (`v2.2.0`)**: Signed production APK (`in.flova.app`, `versionCode 7`, `versionName 2.2.0`).

## [2.1.0] - 2026-12-06

### Added
- **Follow-Up Conversations & Auto-Listen (Phase E2)**: Contextual follow-ups (*"and this week?"*, *"why?"*) over the last 3 `financial_query` exchanges (numbers strictly grounded in current facts), plus quiet post-TTS mic reopening and multilingual end-of-conversation phrases.
- **Reply Language by Voice (Phase E2)**: Voice commands (*"Reply in Kannada"*, *"हिंदी में बताओ"*, *"Reply in my language"*) set the reply language independently of input recognition.
- **Any-Script Voice Commands & Localised Status Prompts (Phase E3)**: Normalises Indian-script spellings of English command words (*"कन्फर्म एंड सेव"*, *"डिस्कार्ड"*, *"ರಿಪ್ಲೈ..."*) and speaks draft confirm/saved/cancelled prompts in all 10 supported languages.
- **404 NotFoundScreen**: Unknown routes render `NotFoundScreen` with a role-aware *"Go to home"* action instead of silently redirecting to `/`.

### Fixed
- **Voice Confirmation & Discard Safety (QA-1)**: Utterances mentioning digits/amounts (e.g. *"confirm and save 500"*) never trigger confirmation, polite/negated discard phrases (*"अभी सेव मत करो"*, *"no please don't save"*) reliably cancel drafts, and `draftSummary` guards non-numeric amounts safely.
- **Advisor Greeting & Speaker UI (QA-1)**: `buildVoiceAdvisorGreeting` now reflects `imminent_commitment`, `affordable_debt`, and `low_income_protection` accurately, and only the actively speaking card shows `"■ Stop"`.
- **Mobile & Laptop Layout Polish (QA-1 & Landing)**: Improved `AppLayout` bottom mic clearance (`112px`), added `"No date (optional)"` hint + Clear button on `WishScreen`, added `maxLength` bounds on auth inputs, made `FlovaPillars` opaque with reading dwell plateaus, added scroll-driven switching to `FlovaClarityShowcase`, and tightened `Clarity` and `Stories` vertical spacing to fit `650px+` laptop viewports.

## [2.0.0] - 2026-12-05

### Added
- **"Tell Me Your Day" Voice Capture (Phase E)**: Dedicated Home & Voice action opening a longer listening window (4s pause tolerance, 90s max) for speaking a full day's earnings and expenses into batch `/add` review, plus the `"How did my day go?"` prompt chip.
- **Bills by Voice (Phase E)**: Voice/text setup detection (`"Rent 3000 every month on the 5th"`, `"School fee 4500 every 6 months due 10 June"`) that opens the Commitments form pre-filled for user confirmation without auto-saving.
- **Multi-Agent Financial Q&A (`ask-flova`, Phases A–B)**: Read-only deterministic agents (`money_flow`, `future`, `savings`, `debt_people`, `capture`) with strict number grounding, language-script verification, and offline fallback.
- **Repeating Commitments (Phase C)**: Weekly, monthly, quarterly, term, 6-monthly, and yearly bill recurrence with idempotent `close_commitment_occurrence` database handling.
- **Savings Pots (Phase D)**: Purpose-aware savings goals (`kids_fees`, `festival`, `emergency`) with daily set-aside guidance.
- **Smart CSV Bank Statement Import, Peer Debts & Group Splits**: Client-side CSV import review, personal lending/borrowing isolation, and group expense splitting.
- **Native Android Release (`v2.0.0`)**: Signed production APK (`in.flova.app`, `versionCode 5`, `versionName 2.0.0`) signed with the permanent `flova-release` RSA 4096-bit keystore.

### Fixed
- **`ask-flova` Language Guard**: Rejects Indian-script replies when the user asked in English or Hinglish, falling back cleanly when needed.
- **Dependency Security**: Patched `cross-spawn` and `tar` advisories in `frontend/package-lock.json` (0 high/critical npm vulnerabilities).

## [1.0.1] - 2026-11-24

### Added
- **Native Android Home-Screen Widgets**:
  - **Compact Microphone Widget (2×2)**: Dark green rounded widget with dedicated 68dp microphone button, FLOVA branding, and subtitle deep-linking directly to voice transaction capture with one-shot recording (`in.flova.app://voice?autoRecord=true`).
  - **Extended Quick-Actions Widget (2×2 Default & 4×2 Resizable)**: Four distinct shortcut tiles arranged in a balanced 2-column × 2-row grid (Row 1: Voice | Add, Row 2: Receipt | History) deep-linking to core workflows (`/voice?autoRecord=true`, `/add`, `/catch`, `/activity`).
  - **Responsive Launcher Resizing**: Full support for launcher resizing from 2×2 to 4×2 using Android 12+ responsive `RemoteViews(Map<SizeF, RemoteViews>)` and options changed callbacks, expanding tile horizontal touch targets to 414px while strictly preserving the 2-row × 2-column muscle memory layout.
- **Android ACTION_SEND Share Ingestion**:
  - Registered intent filters for `text/plain` and `image/*` enabling direct user sharing of payment confirmations and receipt screenshots from external UPI applications (Google Pay, PhonePe, Paytm, BHIM).
  - Background stream copying off Android's main thread with strict 15MB file size boundary enforcement while transient URI permissions remain valid.
- **App-Private Durable Share Store**:
  - Cryptographically secure one-time tokens (`UUID.randomUUID()`) storing share payloads in app-private native internal storage (`shared_payloads/`).
  - 15-minute absolute payload TTL with automatic proactive directory pruning on every access.
  - Concurrency-safe atomic claim lease protocol (30-second lease with 20-second heartbeat renewal) and recoverable native claim tracking surviving Android process death and WebView recreation.
  - Zero permanent storage of payment text, amounts, or merchant metadata; atomic payload cleanup immediately upon consumption acknowledgment or expiration.
- **Frontend Catch & Voice Integration**:
  - Auto-record one-shot execution guard in `VoiceScreen` preventing infinite recording loops or duplicate triggers upon component remount.
  - Native share plugin bridge with `Capacitor.convertFileSrc()` for secure WebView image rendering without exposing raw private file paths to browser contexts.
  - Explicit candidate confirmation gate guaranteeing zero transaction rows are created without user review.

## [1.0.0] - 2026-11-24

### Added
- **Native Android Release**: Production signed APK (`in.flova.app`, versionCode `1`, versionName `1.0.0`) signed with a permanent RSA 4096-bit release keystore.
- **Android App Links**: Verified Digital Asset Links (`/.well-known/assetlinks.json`) deployed to `https://myflova.vercel.app` enabling direct, verified URL deep-link routing.
- **Native Google Sign-In**: Integrated Android Credential Manager (`androidx.credentials`) via `@capgo/capacitor-social-login` with cryptographic SHA-256 raw nonce replay protection and Supabase native automatic account linking.
- **Voice Intelligence (STT & NLP)**: Natural voice transaction entry supporting Hindi, Kannada, Tamil, Telugu, Malayalam, and English via Groq Whisper (`whisper-large-v3-turbo`) and structured Llama 3.3 extraction pipeline.
- **Smart Capture & OCR**: Paper receipt scanning and UPI screenshot intelligence with arithmetic line-item reconciliation, automatic 12-digit UTR de-duplication, and client-side image optimization.
- **Invoice & Payout Management**: Accounts receivable and payable tracking with partial settlements, contract lifecycle status (`unpaid`, `partially_paid`, `paid`, `overdue`), and database-enforced compound foreign key isolation.
- **Deterministic Financial Engine**: Pure integer paise math (`100 paise = ₹1.00`) with zero floating-point drift across all cash runway, balance check-in, and budget projections.
- **Custodial Cash Isolation**: Dedicated `not_mine` ownership tagging for third-party cash (e.g. Cash on Delivery / COD) ensuring custodial funds never inflate spendable personal runway.
- **Adaptive Safety Buffer**: Dynamic 3-to-21 day emergency buffer sized to worker profile (freelancer, gig delivery partner, driver, daily earner).
- **WISH 2.0 Savings Goals**: Persistent database-backed micro-savings goals absorbing surplus income during high-earning cycles.
- **Database Hardening & Concurrency Safety**: Row Level Security (RLS) across all public tables, atomic `FOR UPDATE` payout synchronization, and fail-closed rate-limiting buckets.

### Changed
- Refactored category label resolution to ensure context-aware display (e.g. "other" expenses labeled as "Other expense" rather than "Other income").
- Minified and optimized Android release bundle with R8 shrinking and ProGuard rules.
- Upgraded Capacitor Android target SDK to API 36 with portrait orientation lock.

### Security
- Excluded release keystores, signing properties, and database dumps from version control.
- Hardened Edge Functions with authenticated JWT enforcement and per-user sliding-window rate limits.
- Audited zero hardcoded secrets or service-role keys in frontend and Android distribution bundles.
