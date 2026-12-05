# FLOVA 2.0 | Phase 6: AI Agent Architecture — Audit & Implementation Plan

- **Status**: Complete (Workstreams 6A–6C Verified & Closed)
- **Date**: 2026-11-28
- **Branch / Commit**: `sprints` at `18cc15d` (with uncommitted Phase 1–5E changes)

---

## 1. Current AI Architecture Audit

Audited actual repository files on disk (`frontend/src/voice/`, `frontend/src/services/voice.ts`, `frontend/src/screens/VoiceScreen.tsx`, `frontend/src/screens/AddScreen.tsx`, `backend/supabase/functions/process-voice/`, `backend/supabase/functions/extract-receipt/`, `backend/supabase/functions/_shared/payload-validator.ts`, and `ai-engine/`).

### What Exists and Works Today
- **Speech-to-Text (`frontend/src/voice/useSpeechToText.ts`, `useAudioRecorder.ts`)**:
  - Primary: Browser `SpeechRecognition` / `webkitSpeechRecognition` across **10 Indian BCP-47 locales** (`en-IN`, `hi-IN`, `kn-IN`, `ta-IN`, `te-IN`, `ur-IN`, `mr-IN`, `bn-IN`, `ml-IN`, `gu-IN`) with 45s bounded capture.
  - Fallback: MediaRecorder audio capture sent to `process-voice` Edge Function → optional `INDICCONFORMER_URL` (when configured with `INDICCONFORMER_KEY`) → **Groq Whisper** (`whisper-large-v3-turbo`, `whisper-large-v3`).
- **Text-to-Speech (`frontend/src/screens/VoiceScreen.tsx`)**:
  - Browser `window.speechSynthesis` (`SpeechSynthesisUtterance`) with mic-tap cancellation (`window.speechSynthesis.cancel()`).
- **Server-Side AI Inference (`backend/supabase/functions/process-voice/index.ts`, `extract-receipt/index.ts`)**:
  - Strictly **read-only inference** (never mutates database tables).
  - Fail-closed JWT auth (`supabase.auth.getUser(token)`), bounded stream reader (`MAX_REQUEST_BODY_BYTES = 10MB`), magic-byte payload validation (`_shared/payload-validator.ts`), atomic rate limiting (`check_and_consume_rate_limit` RPC: `503` fail-closed, `429` on quota), and self-healing `groqWithModelFallback` across Groq chat/vision/STT models.
- **Deterministic Local Fallback & Query Resolution (`frontend/src/voice/extractTransaction.ts`, `frontend/src/services/voice.ts`)**:
  - Zero-API local regex/keyword extractor supporting English, Hindi, Kannada, Urdu, Telugu, and Tamil with Indic numeral normalization.
  - `resolveFinancialQuery()` computes confirmed balance, 7-day runway/shortfall, and expected payouts deterministically without LLM math.
- **Python `ai-engine/` (`udaan_engine/`, `stt_service/`)**:
  - `udaan_engine` passes 36 pytest tests (pure Python smoother/forecast/profiles/backtest) but is **not wired** into the live TypeScript/Supabase runtime.
  - `stt_service` (FastAPI + AI4Bharat IndicConformer) is **dormant** unless `INDICCONFORMER_URL` and `INDICCONFORMER_KEY` are deployed.
- **Not Present on Disk**:
  - No `groqGateway.ts` or `groq-voice` Edge Function exists.
  - No multi-turn conversation memory, tool-calling orchestrator, or LangGraph runtime exists.

### Main Architectural Weaknesses
1. **Single-turn stateless voice loop**: `VoiceScreen.tsx` treats every utterance independently; users cannot ask follow-up questions ("What if I pay rent early?" → "Okay, add ₹500 fuel") or resolve clarifications conversationally.
2. **Narrow query coverage**: `resolveFinancialQuery()` only covers confirmed balance, runway/shortfall, and expected payouts; it does not expose `Safe-to-Spend`, `Money Flow`, `WISH`, `Peer Debt`, `Commitments`, or `What-If` simulations.
3. **Duplicated extraction vocabulary**: Multilingual category keywords exist in both `process-voice` LLM prompts and `extractTransaction.ts` regex maps without a shared evaluation suite across all 10 locales.
4. **No unified tool/action boundary**: Voice intents route directly to screen prefill states (`/add`, `/payouts`, `/checkin`), leaving no structured read-tool interface for conversational financial Q&A.

---

## 2. Capability Matrix (Baseline vs. Phase 6 Implemented)

| Capability | Pre-Phase 6 Baseline | Current Status (Post-6C) | Notes |
|---|---|---|---|
| 10-locale Browser STT + Groq Whisper fallback | **Implemented** | **Implemented & Verified** | `useSpeechToText.ts` + `process-voice` |
| Browser `speechSynthesis` TTS | **Implemented** | **Implemented & Verified** | Bound to `resolveSpeechLocale(lang)` + mic/unmount cancel |
| Single/multi-tx voice extraction + `/add` confirm | **Implemented** | **Implemented & Verified** | Client UUID idempotency + explicit `living`/`work` gate |
| Offline regex/keyword fallback (6 languages) | **Implemented** | **Implemented & Verified** | `extractTransaction.ts` |
| Deterministic balance/runway voice query | **Partial** | **Implemented & Verified** | Expanded to Safe-to-Spend, WISH, Debt, Money Flow, What-If |
| Multi-turn conversation state & clarification | **Missing** | **Implemented & Verified** | Ephemeral 6-turn / 15-min memory (`sessionContext.ts`) |
| Typed Financial Tool Registry | **Missing** | **Implemented & Verified** | 7 allowlisted read tools (`financialTools.ts`), no auto-writes |
| Grounded plain-language explanations over tools | **Missing** | **Implemented & Verified** | Tool-backed explanations in `services/voice.ts` |
| LangGraph / multi-agent runtime | **Not Implemented** | **Not Adopted** | Lightweight TS orchestrator chosen instead |

---

## 3. Proposed Target Architecture Diagram

```
[User Voice / Text (10 Indian Locales)]
   │  Browser SpeechRecognition (primary) ─or─ AudioRecorder ─▶ Groq Whisper (process-voice)
   ▼
[VoiceTurnController (Frontend)] ── maintains ephemeral turn state (max 6 turns, session-only)
   │
   ▼
[AI Orchestrator Edge Function: `assistant-turn` (Groq LLM + Fallback)]
   ├─▶ 1. Classify Intent & Extract Slots (read query | staged write | clarify | general help)
   ├─▶ 2. Never compute balances/forecasts in LLM
   │
   ├── Read Intent ──▶ [Typed Deterministic Tool Layer (Frontend/Shared TS Engines)]
   │                      ├─ get_safe_to_spend()      (safeToSpend.ts)
   │                      ├─ get_runway_outlook()     (runway/adapter.ts)
   │                      ├─ get_money_flow_summary() (moneyFlowIntelligence.ts)
   │                      ├─ get_commitments_status() (insightsCommitmentsModel.ts)
   │                      ├─ get_debt_overview()      (peerDebtEngine.ts / groupSplitEngine.ts)
   │                      ├─ get_wish_status()        (wishIntelligence.ts)
   │                      └─ run_what_if_scenario()   (scenarioSimulator.ts)
   │                      ▼
   │                   [Authoritative JSON Result] ─▶ Plain-language explanation + optional Browser TTS
   │
   └── Write Intent ─▶ [Staged Draft Builder (Never auto-commits)]
                          ├─ stage_transaction_draft()   ─▶ /add (Review & Confirm, UUID idempotent)
                          ├─ stage_payout_draft()        ─▶ /payouts
                          ├─ stage_checkin_draft()       ─▶ /checkin
                          ├─ stage_commitment_draft()    ─▶ /commitments
                          └─ stage_wish_contribution()   ─▶ /wish (explicit confirmation)
```

---

## 4. Agent & Tool Responsibility Matrix

Separate autonomous LLM agents for Money Flow, Commitments, Debt, WISH, etc. are **not justified** — they add round-trip latency, token cost, and prompt-drift risk. Instead, FLOVA should use **one lightweight Orchestrator** paired with **domain-scoped deterministic tools**:

| Domain | Specialist Agent Needed? | Recommended Mechanism | Authoritative Source |
|---|---|---|---|
| Intent Routing & Clarification | **Yes (Single Orchestrator)** | Thin Groq router + local regex fallback | `process-voice` / `extractTransaction.ts` |
| Safe-to-Spend & Liquidity | No | Read tool `get_safe_to_spend` | `engine/safeToSpend.ts` |
| Runway & Shortfall | No | Read tool `get_runway_outlook` | `runway/adapter.ts`, `cashShortage` |
| Money Flow & Spending | No | Read tool `get_money_flow_summary` | `engine/moneyFlowIntelligence.ts` |
| Commitments & Bills | No | Read + Staged Draft tools | `useCommitments` + `insightsCommitmentsModel.ts` |
| Borrowing & Lending | No | Read tool `get_debt_overview` | `peerDebtEngine.ts`, `groupSplitEngine.ts` |
| WISH Savings | No | Read + Staged Contribution tool | `wishIntelligence.ts`, `services/wish.ts` |
| What-If Simulation | No | Read-only tool `run_what_if_scenario` | `engine/scenarioSimulator.ts` |

---

## 5. LangGraph vs. Simpler Orchestrator Comparison

| Criterion | LangGraph (`@langchain/langgraph`) | Lightweight Deterministic Orchestrator (Recommended) |
|---|---|---|
| **Runtime fit** | Heavy dependency tree; awkward in Deno Edge Functions & browser | Native TypeScript in existing Supabase Edge Function + frontend |
| **Latency** | Higher (graph compilation, checkpoint serialization, multi-hop LLM calls) | Low (1 intent/slot call + local deterministic TS tool execution) |
| **Determinism & Safety** | Requires strict guardrails to prevent LLM looping on tools | Explicit finite-state turn handler (`clarify` \| `tool_read` \| `stage_write`) |
| **Confirmation Checkpoints** | Built-in `interrupt()` requires persistent checkpoint DB | Already solved natively via React Router review screens (`/add`, `/wish`, etc.) |
| **Cost & Complexity** | High maintenance, extra packages, harder debugging | Zero new runtime dependencies; aligns with Ponytail simplicity |

**Decision:** **Do NOT adopt LangGraph** in Phase 6. Implement a **simple, explicit TypeScript state-machine orchestrator** with typed tool contracts. Re-evaluate LangGraph only if asynchronous multi-step background workflows (>5 autonomous hops) are ever introduced.

---

## 6. Conversation State & Memory Design

- **Session-only, bounded short-term memory** (in React state / `sessionStorage`, max **6 turns** or 15 minutes idle, cleared on sign-out):
  ```ts
  interface AssistantTurnState {
    sessionId: string;
    language: string; // e.g. "auto" | "hi" | "kn" ...
    turns: Array<{ role: "user" | "assistant"; text: string; intent?: string; ts: number }>;
    pendingClarification: {
      intent: "transaction" | "query" | "scenario";
      partialDraft?: Partial<TxDraft>;
      missingFields: string[];
    } | null;
  }
  ```
- **Why ephemeral by default**: Avoids storing raw voice transcripts or sensitive financial chat logs in new database tables without explicit user consent and retention controls.
- **Interruption & Resumption**: Starting a new mic recording cancels active `speechSynthesis`, preserves `pendingClarification` if the user is answering a follow-up ("It was living cost"), or resets it if a fresh intent is detected.

---

## 7. Financial Tool Contracts & Permission Model

### Permission Tiers
- **Tier 0 — Read-Only Queries (No confirmation needed, user-scoped via RLS)**:
  - `get_safe_to_spend()`, `get_runway_outlook(horizonDays)`, `get_money_flow_summary()`, `get_commitments_status()`, `get_debt_overview()`, `get_wish_status()`, `run_what_if_scenario(params)`
  - Executed **locally on confirmed client snapshot** (`useFinancialIntelligence`) or via RLS-scoped Supabase queries — **raw transaction tables are never dumped into LLM context**.
- **Tier 1 — Staged Writes (Mandatory Human Confirmation + Client UUID Idempotency)**:
  - `stage_transaction_draft`, `stage_payout_draft`, `stage_checkin_draft`, `stage_commitment_draft`, `stage_wish_contribution`
  - Orchestrator **only returns prefill parameters**; user must explicitly tap Confirm on `/add`, `/payouts`, `/checkin`, `/commitments`, or `/wish`.
  - Own expenses **always** require explicit `living` vs `work` confirmation before DB write.
- **Tier 2 — Strictly Forbidden (Hard-blocked in architecture)**:
  - Executing UPI payments, collecting/storing UPI PINs or bank passwords, moving bank funds, originating loans, modifying `received_amount` directly, or bypassing RLS.

---

## 8. Voice Pipeline Architecture

Preserve the verified baseline without replacing providers (no Sarvam, no Edge TTS, no paid APIs):
1. **Capture & STT**:
   - Browser `SpeechRecognition` (`SPEECH_LOCALES` 10 Indian locales) for real-time interim transcript at zero cost.
   - Automatic fallback to `useAudioRecorder` → `process-voice` Edge Function → Groq Whisper (`whisper-large-v3-turbo`) when browser STT is unavailable.
2. **Understanding & Turn Management**:
   - Online: `process-voice` / `assistant-turn` Edge Function (Groq free/existing tier with model fallback).
   - Offline / Quota Exceeded (`429`/`503`): Graceful fallback to `extractTransaction.ts` + deterministic `resolveFinancialQuery()`.
3. **TTS Response**:
   - Browser `window.speechSynthesis` with `utter.lang = SPEECH_LOCALES[lang] ?? "en-IN"` (fixing current default-voice-only behavior) and automatic `cancel()` on mic start or navigation away.
4. **Privacy & Retention**:
   - Audio blobs are sent only for immediate transcription and discarded; not persisted to storage buckets.

---

## 9. Security & Safety Threat Model

| Threat | Mitigation |
|---|---|
| **Prompt injection** (malicious text in receipt/voice) | Edge Functions are read-only inference; no direct DB write tool exists; strict JSON schema validation on LLM output |
| **Unauthorized financial actions** | Tier 1 staged-draft pattern: LLM can never write to Supabase; only authenticated user confirmation on UI screens writes |
| **Incorrect/hallucinated financial numbers** | Deterministic TS engine is sole source of truth; LLM only formats/explains `ToolResult` numbers |
| **Duplicate transactions** | Client-generated UUID (`candidateId`) + `submittingRef` synchronous UI guards + DB primary key constraint |
| **Cross-user data leakage** | Fail-closed JWT validation in Edge Functions + Supabase RLS (`auth.uid() = user_id`) on all tables |
| **Tool permission escalation** | Allowlisted tool router; Tier 2 actions (UPI payments, PINs, bank transfers) do not exist in codebase |
| **Credential / key exposure** | `GROQ_API_KEY` stays strictly in Edge Function secrets; zero API keys in frontend bundle |
| **Malformed / ambiguous voice commands** | Bounded 10MB body + magic-byte checks + `needsReview` / clarification prompt instead of guessing |

---

## 10. Testing & Evaluation Strategy

- **Deterministic Tool & Guardrail Tests (Vitest / Node test)**:
  - Verify every read tool returns exact `useFinancialIntelligence` / engine paise values.
  - Verify Tier 1 staged writes never write to DB before confirmation and reject missing `living`/`work`.
  - Verify prompt-injection strings cannot alter tool outputs or trigger writes.
- **Multilingual Intent & Fallback Evaluation**:
  - Expand `voiceIntent.test.ts` across all 10 supported locales + code-mixed Hinglish/Kanglish phrases + Indic numerals.
- **Edge Function Security & Rate-Limit Tests**:
  - Maintain `test:rate-limit` (54 checks) and `payload-validator` magic-byte/413 tests.
- **Live Browser & Voice-Turn Walkthrough**:
  - Test text + simulated speech turns, clarification follow-up, TTS cancellation on mic tap, and offline fallback.

---

## 11. Incremental Implementation Roadmap

1. **[x] Workstream 6A — Deterministic Financial Tool Layer (Completed 2026-11-28)**:
   - Implemented `frontend/src/ai/financialTools.ts` with 7 allowlisted, strictly read-only typed tools (`get_safe_to_spend`, `get_runway_outlook`, `get_money_flow_summary`, `get_commitments_status`, `get_debt_overview`, `get_wish_status`, `run_what_if_scenario`), strict argument/auth validation, null-preserving insufficient-data handling, and separate `peerReceivablePaise` / `groupReceivablePaise` classification via `calculatePeerDebtSummary` + `calculateGroupCashAndBalances` (with `receivableBreakdownAvailable: false` + `null` split when only combined `snapshot` is available).
   - Added `frontend/src/services/__tests__/phase6aFinancialTools.test.ts`; verified `183/183` frontend tests and `tsc -b && vite build`.
2. **[x] Workstream 6B — Multi-Turn Session Context & Clarification Loop (Completed 2026-11-28)**:
   - Implemented `frontend/src/ai/sessionContext.ts` (ephemeral in-memory state capped at 6 turns with 15-minute idle expiry, user-id isolation, sign-out cleanup in `AuthProvider.tsx`, 1-step amount/living-work clarification without guessing, follow-up query resolution via 6A tools, and `resolveSpeechLocale` for `SpeechSynthesisUtterance.lang`).
   - Updated `VoiceScreen.tsx` with clarification flow, stale-response sequence guard, TTS cancel on mic/unmount, and 3-chip deterministic suggested-prompt strip.
   - Added `frontend/src/services/__tests__/phase6bSessionContext.test.ts`; verified `186/186` frontend tests, `tsc -b && vite build`, and live Chrome walkthrough on `/voice` (`390x844` & `1280x800`).
3. **[x] Workstream 6C — Edge Function Intent & Explanation Polish (Completed 2026-11-28)**:
   - Extended `process-voice/index.ts` and `extractionTypes.ts` with `safe_to_spend`, `wish_status`, `debt_overview`, and `what_if` (plus validated `scenario_params`), strict allowlisted structured-output sanitization, and read-only enforcement.
   - Wired `resolveFinancialQuery` in `services/voice.ts` and `VoiceScreen.tsx` to resolve all 4 expanded intents via Phase 6A deterministic tools with grounded plain-language explanations and null-safe insufficient-data prompts.
   - Added `frontend/src/services/__tests__/phase6cIntentAndGrounding.test.ts` and `phase6AdversarialGrounding.test.ts`; verified `189/189` frontend tests, `tsc -b && vite build`, `backend` `test:db` & `test:rate-limit` (`54/54`), and live local `process-voice` Edge Function + Groq classification for all 4 expanded intents (`safe_to_spend`, `wish_status`, `debt_overview`, `what_if`, `401` unauth).

---

## 12. Risks, Unresolved Questions & Recommended Priorities

- **Risks**:
  - Groq free-tier rate limits (`429`) during peak usage → mitigated by `groqWithModelFallback` + local deterministic fallback.
  - Browser `speechSynthesis` voice availability varies by Android WebView OEM → mitigated by always showing the full text answer card alongside optional audio playback.
- **Unresolved Questions**:
  1. Should `VoiceScreen` remain focused on fast voice/text entry + Q&A, or also add a small 1-tap "Ask about my week" chip strip? (Recommend simple 3-chip prompt strip in 6B.)
  2. Should local `ai-engine/udaan_engine` Python formulas remain reference/backtest-only, or be retired in favor of the live TypeScript `engine/`?
- **Recommended Priority**: Implement **6A** first (high user value, zero external API cost, 100% deterministic), then **6B**, then **6C**.
