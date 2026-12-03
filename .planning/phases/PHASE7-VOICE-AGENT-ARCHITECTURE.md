# FLOVA 2.0 — Phase 7: Complete Multilingual Voice Agent Architecture

**Date:** 2026-11-28 · **Status:** Audit & Plan Only (no code or Azure provisioning executed)  
**Git Baseline:** `sprints` @ `5d96f7e` (Phases 1–6 frozen) · **Azure Boundary:** `rg-flova-v2` (`centralindia`, empty)

---

## 1. Current Baseline (Verified)

| Layer | Current Implementation | Verified Status |
|---|---|---|
| **Frontend Mic / STT** | [useSpeechToText.ts](file:///home/syed-imadulla/Desktop/FLOVA/frontend/src/voice/useSpeechToText.ts), [useAudioRecorder.ts](file:///home/syed-imadulla/Desktop/FLOVA/frontend/src/voice/useAudioRecorder.ts) | Web Speech API across 10 Indian BCP-47 locales + MediaRecorder audio blob fallback |
| **Voice UI & TTS** | [VoiceScreen.tsx](file:///home/syed-imadulla/Desktop/FLOVA/frontend/src/screens/VoiceScreen.tsx) | Calls `processVoice()`, renders review cards, speaks via `window.speechSynthesis` (`resolveSpeechLocale`) |
| **Capacitor Android** | [capacitor.config.ts](file:///home/syed-imadulla/Desktop/FLOVA/frontend/capacitor.config.ts) | `in.flova.app`, `androidScheme: 'https'`, `cleartext: false`, `captureInput: true` |
| **Multi-turn Context** | [sessionContext.ts](file:///home/syed-imadulla/Desktop/FLOVA/frontend/src/ai/sessionContext.ts) | Ephemeral in-memory state: max 6 turns, 15-min idle expiry, user-isolated, cleared on sign-out |
| **Deterministic Tools** | [financialTools.ts](file:///home/syed-imadulla/Desktop/FLOVA/frontend/src/ai/financialTools.ts) | 7 read tools (`safe_to_spend`, `wish_status`, `debt_overview`, `what_if`, etc.) — single source of truth |
| **Edge Gateway** | [process-voice/index.ts](file:///home/syed-imadulla/Desktop/FLOVA/backend/supabase/functions/process-voice/index.ts) | Tries `INDICCONFORMER_URL` (7s timeout) -> falls back to Groq Whisper (`whisper-large-v3-turbo`) + `groqWithModelFallback` |
| **IndicConformer Service** | [ai-engine/stt_service/](file:///home/syed-imadulla/Desktop/FLOVA/ai-engine/stt_service/conformer_engine.py) | FastAPI + fail-closed `X-FLOVA-STT-KEY` auth; `_decode_ctc_onnx()` raises `NotImplementedError` |
| **Indic-Speak TTS** | None | Not present in repo |

---

## 2. Target End-to-End Voice Flow

```text
User Voice (React / Capacitor Android)
  ├── Primary/Offline Path: Web Speech API (10 Indian locales) ──▶ text
  └── Audio Path: MediaRecorder blob ──▶ Supabase Edge Function (process-voice)
                                            ├── 1. IndicConformer (ca-flova-stt, 7s timeout) [when gated ON]
                                            └── 2. Fallback: Groq Whisper (whisper-large-v3-turbo)
                                                    │
                                                    ▼
                                       Groq LLM Intent + Extraction
                                       (strict schema, no financial math)
                                                    │
                                                    ▼
                                   Voice Turn State Machine (frontend/Edge)
                           ┌────────────────────────┼────────────────────────┐
                           ▼                        ▼                        ▼
                   Clarify / Correct        Confirm Candidate        Deterministic Read Tool
                   (amount/type/cancel)     (user explicit OK)       (financialTools.ts)
                                                    │                        │
                                                    ▼                        ▼
                                         confirmCandidateTransaction()   Grounded Reply
                                                                             │
                                                                             ▼
                                                            TTS: Browser window.speechSynthesis
                                                            / Capacitor Native TTS (Android)
                                                            (ca-flova-tts deferred until CPU-viable)
```

---

## 3. Architecture Decisions

### A. Conversation Orchestration & LangGraph Evaluation
- **Finding:** No `langgraph` or `langchain` exists in `ai-engine/`, `backend/`, or `frontend/`.
- **Decision (Ponytail / Cost-Conscious):** **Do NOT deploy a separate Python LangGraph orchestration service in Phase 7.**
  - **Why:** FLOVA's domain is deterministic financial read queries (7 typed tools in `financialTools.ts`) + single-candidate transaction logging with mandatory user confirmation. An explicit typed state machine (`idle -> listening -> transcribing -> classifying -> clarifying | confirming | answering | cancelled -> speaking`) extending `sessionContext.ts` + `process-voice` handles all turns with zero extra network hops, zero extra Container App cost, and strict TypeScript grounding.
  - **When to revisit LangGraph:** Only if FLOVA later requires multi-step autonomous server-side tool-calling workflows (e.g., background bill negotiation or multi-API agentic planning).

### B. Persistent vs. Ephemeral Multi-Turn Conversation State
- **Current (Phase 6B):** Pure in-memory `sessionContext.ts` (6 turns, 15-min idle expiry, never persisted to `localStorage` or DB).
- **Phase 7 Plan:** Keep raw audio **never persisted**. For text turn continuity across app backgrounding/reloads on Android:
  - Keep ephemeral in-memory state as default.
  - Optionally add an RLS-isolated `voice_sessions` table (`user_id = auth.uid()`, storing only structured turn summaries/pending draft state with a 24h TTL, no raw audio or PII) **only if** cross-restart persistence is explicitly approved for Phase 7 execution.

### C. Clarification, Correction, Cancellation & Confirmation
Extend `sessionContext.ts` and `process-voice` structured intents to support four explicit conversational controls in all supported languages:
1. **Clarification:** Missing `amount` or `expenseType` prompts once without guessing (existing Phase 6B behavior, localized).
2. **Correction:** Phrases like *"actually 250"*, *"change petrol to 400"*, *"make it work expense"* mutate only the pending `TxDraft` in memory and re-display for confirmation.
3. **Cancellation:** Phrases like *"cancel"*, *"never mind"*, *"छोड़ो"*, *"ಬೇಡ"*, *"వద్దు"* immediately clear `pendingClarification` / pending candidate and confirm cancellation without DB writes.
4. **Confirmation:** Explicit *"yes save it"*, *"confirm"*, *"हाँ"*, *"ಹೌದು"* triggers `confirmCandidateTransaction()` only when all required fields are valid; never auto-commits on ambiguous speech.

### D. STT & TTS Engine Strategy
1. **IndicConformer STT (`ai4bharat/indic-conformer-600m-multilingual`):**
   - HF repo supports ONNX-backed execution (`trust_remote_code=True`, `model(wav, lang, "ctc")`) across 22 Indian languages; community `int8` ONNX builds (~0.62 GB vs ~2.4 GB FP32) reduce RAM.
   - Must complete local CPU inference, accuracy gate vs. Groq Whisper, and memory profiling **before** provisioning `acrflovav2` + `ca-flova-stt`.
2. **Indic-Speak TTS (`bodhan-ai/indic-speak`):**
   - **External feasibility finding:** Indic-Speak is a ~3.8B parameter speech-language model (Llama 3.2 3B + SNAC + Vocos) licensed under **Indic Open Model License v1.0** (requires credit; restricts commercial third-party API hosting without sign-off). Real-time synthesis requires a **GPU** (~200ms TTFA on cloud GPU); CPU execution is non-real-time.
   - **Decision:** **Defer `ca-flova-tts` / Indic-Speak GPU deployment** to protect the ₹6,257 Azure student credits. Use **browser `window.speechSynthesis`** + **Capacitor native Android TTS** (`@capacitor-community/text-to-speech` evaluation) as the Phase 7 production TTS path, with an optional future CPU-lightweight TTS spike (e.g., Piper/MMS-TTS) if native Android voices lack coverage.
