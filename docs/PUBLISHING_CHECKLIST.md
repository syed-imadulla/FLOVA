# Publishing checklist (Google Play and the website)

What FLOVA needs before a public store release, and where each item stands. The older audit is
`archive/PHASE_3_1_GOOGLE_PLAY_AUDIT.md`; this list is the current state.

| Requirement | Status | Where |
|---|---|---|
| Public privacy policy URL | Done | https://myflova.vercel.app/privacy |
| Terms of use | Done | /terms |
| Cookie policy | Done | /cookies (no tracking cookies; website shows a one-time notice) |
| In-app account deletion | Done | Profile → Your data → Delete my account |
| Web page to request deletion without the app (Play rule) | Done | /delete-account |
| Data download (DPDP right of access) | Done | Profile → Your data (full JSON backup, entries as CSV) |
| Grievance / privacy contact | **TODO** | Set `CONTACT_EMAIL` in `frontend/src/legal/contact.ts` to a mailbox you read. Play needs a developer email; a public GitHub issue page is not a good place for deletion requests. |
| Data safety form | To fill in Play Console | Collected: email, name, financial info (user-entered), voice (processed, not stored), photos (optional), crash logs (app_errors). Encrypted in transit. Deletion available. No sharing for ads. |
| Target API level | Done | targetSdk 36 |
| Release signing + `.aab` | Done for APK; build an `.aab` for Play (`./gradlew bundleRelease`) | `frontend/android` |
| Content rating questionnaire | To fill in Play Console | Finance tool, no user-generated public content |
| Age | Done | 18+ consent at sign-up |
| Payments / merchant of record | Not needed | FLOVA is free with no purchases. If paid features come later on Play, Google Play Billing is required and Google is the merchant of record for those sales. |
| Ads / tracking | None | AD_ID and ad-services permissions are stripped from the manifest |
| Crash reporting | Done | Private `app_errors` table (90-day retention, 30/hour cap), no third party |
| Database backups | Run `make backup` regularly | Supabase's free plan has no automatic backups; dumps go to `backups/` (git-ignored). Keep a copy off the laptop. |

## Records FLOVA keeps

FLOVA is a record-keeping tool, not a bank, wallet or payment app, so RBI/KYC record-retention rules do
not apply. Under the DPDP Act 2023, personal data is kept only while the account exists and is erased
on deletion. Crash reports are kept 90 days. The financial audit log is deleted with the account.
