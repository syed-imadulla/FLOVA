# CLAUDE.md — FLOVA Engineering Guide

Read this first, whether you are a new engineer or an AI agent. It covers what FLOVA is, where each thing lives, the rules that must not break, and how to check a change.

---

## 1. Graphify Knowledge Graph

This project keeps a knowledge graph at `graphify-out/`.
- Run `graphify query "<question>"` before broad searches or code exploration.
- Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for one concept.
- After code changes, run `graphify update .`. Large diffs in `graphify-out/graph.json` are expected.

---

## 2. Architecture & Invariants

FLOVA (*"Every rupee has a story. FLOVA remembers."*) is a voice-first money companion for gig workers with irregular income. It runs as an Android app (Capacitor 8 around a React web app) on Supabase (Postgres with RLS, Deno edge functions). The website on Vercel is the same React build.

### Core Invariants (never break these)
1. **AI Suggests, User Confirms:** speech, vision and the LLM only make reviewable candidates. Nothing is written to the database until the user confirms ("Is this right?" sheet on Voice, or `/add`).
2. **Deterministic Mathematics:** balances, runway, "spend today" and limits are computed in TypeScript (`frontend/src/engine/`, `runway/`, `stability/`) in **integer paise** (`100 paise = ₹1.00`). LLMs never do authoritative arithmetic, and an amount the person did not say is never kept (`voice/amountsSaid.ts`).
3. **Strict Money Segregation:** personal money, custodial money (`ownership: 'not_mine'`, e.g. COD) and expected payouts stay separate in memory and in Postgres.
4. **Candidate UUID Stability:** a client-generated candidate UUID stays the same from capture through review to the saved row.
5. **Idempotent Ingestion:** confirming the same UUID again returns the saved row (Postgres `23505` handler). It never errors and never duplicates.
6. **₹10 Lakh Safeguards:** at most ₹10,00,000 per transaction and per India calendar day (`Asia/Kolkata`), enforced by database triggers with row locks.
7. **Tenant isolation:** the client never sends `user_id`. The column defaults to `auth.uid()`, and every table has RLS written as `(select auth.uid()) = user_id` (the DB test `SCALE-01` fails on the per-row form `auth.uid()`).

### Where things live (frontend/src)
| Folder | What is there |
|---|---|
| `screens/` | One file per screen. `VoiceScreen.tsx` is the voice conversation (largest file; see §7). |
| `voice/` | Voice logic as pure functions: spoken numbers (`spokenNumbers.ts`), follow-up questions (`batchFollowUp.ts`), yes/no/discard words (`spokenCommands.ts`), echo guard, lines FLOVA speaks (`voiceActionText.ts`, `voiceMessages.ts`), speech recognition hook (`useSpeechToText.ts`). |
| `ai/` | Conversation state across turns (`sessionContext.ts`) and the deterministic money answers (`financialTools.ts`). |
| `engine/` | Candidate types, extraction contract, balance and buffer maths (integer paise). |
| `runway/`, `stability/`, `owed/`, `wish/` | "Spend today" and runway, slow weeks, udhaar and loans, savings goals. |
| `services/` | **All** database and edge function calls (`data.ts`, `voice.ts`, `askFlova.ts`, `tts.ts`). Screens never query Supabase directly. |
| `native/`, `notifications/` | Android bridges (back button, deep links, haptics, share intent) and reminders. |
| `lib/money.ts` | `toPaise`, `formatINR`, `money`: use these for every amount. |
| `ui/` | Shared components (`kit.tsx`), icons, labels. Theme tokens are in `frontend/tailwind.config.js` (brand green, haldi gold, terra, ink, canvas). |

Backend: `backend/supabase/migrations/` (ordered SQL; each file is one change, never edit an applied one) and `backend/supabase/functions/<name>/index.ts` (`process-voice`, `speak-tts`, `ask-flova`, `extract-receipt`, `understand-work`; shared helpers in `_shared/`). Android native code is in `frontend/android/`.

### How one voice entry flows
1. **Hear:** `useSpeechToText` uses the WebView's speech recognition (Google, e.g. `hi-IN`). If that is missing, audio is recorded and sent to Groq Whisper.
2. **Understand:** `services/voice.ts` calls `process-voice` (Groq LLM) and the client's deterministic parsers run too. Amounts not in the sentence are dropped, and a note that only copies the sentence is not a purpose (`dropCopiedNote`).
3. **Ask:** `nextBatchAsk` picks the next missing detail (what for → home/work → bill → cash/UPI → funds). FLOVA says it aloud, spoken or typed.
4. **Confirm and save:** "हाँ / yes" or **Yes, save** → `confirmCandidateTransaction` (idempotent on the UUID).
5. **Speak:** `services/tts.ts` → `speak-tts`. Every line is Sarvam Bulbul v3 "Shubh" (the user chose this voice; keep it): short questions without numbers are saved once in Storage, questions with amounts and answers each have a per-person daily limit. Bhashini only when Sarvam fails or a limit is reached; the phone's own voice if the server voice fails.

### Design trade-offs
Every design call helps some of **reliable**, **scalable** and **maintainable** and usually costs another. Say which, in the commit or PR. FLOVA's scale comes from Supabase (managed Postgres, stateless edge functions, per-user rate limits in `edge_function_rate_limits`). Prefer one more index, or the `(select auth.uid())` form, over new services, queues or servers: each new moving part is one more thing to break and maintain.

---

## 3. Speech & AI

- **Speech to text (phone):** Android WebView SpeechRecognition (Google). It often glues words ("आजहजार") or writes English in Hindi letters ("ट्वेंटी"); `voice/spokenNumbers.ts` handles both.
- **Speech to text (fallback):** Groq Whisper (`whisper-large-v3-turbo`, then `whisper-large-v3`). IndicConformer (`ai-engine/stt_service/`, port 8001) is designed but **not implemented**: it returns 503 and is not hosted (`docs/indicconformer-production-plan.md`).
- **Understanding:** Groq, picked from a live preference list in each function (`openai/gpt-oss-120b` first, then Kimi K2 and Llama 4). Retired models are skipped. `GROQ_CHAT_MODEL` / `GROQ_VISION_MODEL` / `GROQ_STT_MODEL` secrets pin a model.
- **Receipts:** `extract-receipt` with a Groq vision model (Qwen `qwen3.8-27b` / `qwen3-vl-32b` first, then Llama 3.2 vision). Photos are downscaled in `services/imageOptimizer.ts` (up to 20 MB in, 1920 px, JPEG 0.85).
- **Voice replies:** `speak-tts`: Sarvam Bulbul v3, speaker "shubh", in every language (Hinglish: V4 Flash `shubh_enhi_ads`); Bhashini (AI4Bharat, IIT Madras) only as backup. V4 Flash speakers and Bhashini prompts sounded robotic and were undone in v2.12.0. FLOVA's name is spoken as one word (`speakableBrand`).
- **Keys:** `GROQ_API_KEY`, `SARVAM_API_KEY`, Bhashini keys, `SUPABASE_SERVICE_ROLE_KEY` and `FLOVA_STT_INTERNAL_KEY` live only in Supabase secrets. `.env` files are not the source of truth.

---

## 4. Coding Conventions

- **Frontend:** React 18, TypeScript 5.6 (strict, `noUnusedLocals`), Tailwind 3.4 with the tokens in `tailwind.config.js`. Don't add one-off colours.
- **Money:** always through `lib/money.ts`. Never use floating-point rupees in logic.
- **Database access:** only through `services/data.ts` and the other services. Reads that may hit a flaky network use `retryRead`; loads shared by several screens use `sharedInFlight`.
- **Secrets:** only `VITE_*` variables in the client.
- **User-facing text:** plain words, the person's language for spoken lines, and no build numbers (versionCode) in README, manual, website or release notes.
- **Voice text:** new spoken words in any language go in `voice/` with a test in `services/__tests__/phase22hVoiceLanguages.test.ts`.

---

## 5. Development & Testing

```bash
make dev        # frontend :5173, STT service :8001 and a public HTTPS tunnel (TUNNEL=0 for offline)
make test       # every suite; run before each commit
make build      # production frontend build (always before `npx cap sync android`)
```
Suites: `make test-frontend` (about 850 service, voice and UI tests, plus engine tests), `make test-backend` (PGlite database schema, triggers and RLS, about 285; demo seeding), `make test-stt` (Python), `npm --prefix backend run test:deno` (edge functions).

Frontend tests run on node's test runner with `src/services/__tests__/mockLoader.mjs`; DB tests run every migration in PGlite (`backend/scripts/test-db.mjs`).

**On the phone:** the `flova-phone-debug` skill installs a debug build and records what speech recognition heard, what `process-voice` returned and what FLOVA spoke. **Releasing:** the `flova-release` skill.

**Production:** `npx supabase db push --remote --workdir backend --dry-run` before every release. Edge functions deploy by hand: `npx supabase functions deploy <fn> --project-ref msjzkylvafuwlkkujxpv --use-api --workdir backend`.

**Test a server function before it is live:** `make smoke FN=speak-tts` deploys `speak-tts-smoke` beside the live one (same secrets and database, no user calls it). Point only the test phone at it (`flova-phone-debug` skill, `smoke-redirect.js`), test, deploy the real function, then `make smoke-delete FN=speak-tts`. **Roll one back:** `make rollback FN=speak-tts REF=v2.11.3` deploys it as it was at that release (never the working tree; the database is untouched).

---

## 6. Git Workflow

- Work on `dev` with conventional commits (`feat:`, `fix:`, `docs:`, `test:`, `perf:`).
- **No AI co-author lines:** never add `Co-Authored-By: Claude` (or any AI assistant) to a commit or PR. A local `commit-msg` hook also strips them.
- Release: merge `dev` into `main` with `git merge dev --no-ff` after the full suite passes, then watch CI on both.
- **Never** force push to `dev` or `main`, and never commit credentials. CI scans every commit for leaked keys (Gitleaks) and current files with `scripts/ci-security-scan.mjs`.
- `marketing/` stays uncommitted.

---

## 7. Known Pitfalls

- **`VoiceScreen.tsx` is about 2,800 lines** with many refs and states shared between speaking, listening and the entry sheet. Change it in small steps, and check on a phone. Put new logic in `voice/` as pure functions with tests, not inline.
- **Spoken replies:** the WebView `<audio>` element can end at 0 s without a sound, so playback goes through Web Audio (`playWithWebAudio`). A new line replaces what is playing, and nothing is spoken after leaving the screen (`aliveRef`).
- **LLM notes:** the online helper often copies the whole sentence into `description`. Never treat that as a purpose.
- **Word lists** (`FILLER_WORDS`, `NUM_WORDS`) are never complete. Prefer structural rules (copied sentence, amount inside the note) over adding one more word.
- **Old documents** are in `docs/archive/` and are history, not the current design.
