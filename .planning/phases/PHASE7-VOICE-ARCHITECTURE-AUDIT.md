# FLOVA 2.0 — Phase 7: Voice Architecture Audit

**Date:** 2026-11-28 · **Branch:** `sprints` @ `5d96f7e` · **Status:** PLANNING (Audit Only)

---

## 1. Repository Audit Matrix (Verified Evidence)

| Component / File | Status | Verified Findings |
|---|---|---|
| **Browser STT** ([useSpeechToText.ts](file:///home/syed-imadulla/Desktop/FLOVA/frontend/src/voice/useSpeechToText.ts)) | **1. Implemented & verified** | Web Speech API across 10 Indian locales (`en-IN`, `hi-IN`, `kn-IN`, `ta-IN`, `te-IN`, `ur-IN`, `mr-IN`, `bn-IN`, `ml-IN`, `gu-IN`). |
| **Audio Recorder** ([useAudioRecorder.ts](file:///home/syed-imadulla/Desktop/FLOVA/frontend/src/voice/useAudioRecorder.ts)) | **2. Implemented, partial device QA** | MediaRecorder capture -> base64 upload via [voice.ts](file:///home/syed-imadulla/Desktop/FLOVA/frontend/src/services/voice.ts). |
| **Voice UI & Browser TTS** ([VoiceScreen.tsx](file:///home/syed-imadulla/Desktop/FLOVA/frontend/src/screens/VoiceScreen.tsx)) | **1. Implemented & verified** | Push-to-talk UI, review cards, `window.speechSynthesis` (`resolveSpeechLocale`). |
| **Capacitor Android** ([capacitor.config.ts](file:///home/syed-imadulla/Desktop/FLOVA/frontend/capacitor.config.ts), [AndroidManifest.xml](file:///home/syed-imadulla/Desktop/FLOVA/frontend/android/app/src/main/AndroidManifest.xml)) | **2. Implemented, physical APK QA pending** | `androidScheme: 'https'`, `cleartext: false`, `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`, `FlovaMicWidgetProvider`. |
| **Session Context** ([sessionContext.ts](file:///home/syed-imadulla/Desktop/FLOVA/frontend/src/ai/sessionContext.ts)) | **1. Implemented & verified** | Ephemeral in-memory (max 6 turns, 15m idle expiry, user-isolated, cleared on sign-out). Handles missing `amount`/`expenseType` clarification. Lacks explicit `cancel`/`correct`/`confirm` voice turn transitions & DB persistence. |
| **Financial Tools** ([financialTools.ts](file:///home/syed-imadulla/Desktop/FLOVA/frontend/src/ai/financialTools.ts)) | **1. Implemented & verified** | 7 deterministic read tools backed by TypeScript financial engines (frozen). |
| **Edge Gateway** ([process-voice/index.ts](file:///home/syed-imadulla/Desktop/FLOVA/backend/supabase/functions/process-voice/index.ts)) | **1. Implemented & verified** | JWT auth, rate limiting, tries `INDICCONFORMER_URL` (7s timeout) -> Groq Whisper (`whisper-large-v3-turbo`) + `groqWithModelFallback`. |
| **IndicConformer STT** ([ai-engine/stt_service/conformer_engine.py](file:///home/syed-imadulla/Desktop/FLOVA/ai-engine/stt_service/conformer_engine.py)) | **3. Partially implemented** | FastAPI + fail-closed `X-FLOVA-STT-KEY` auth; `_decode_ctc_onnx()` raises `NotImplementedError`. No Dockerfile or ONNX weights yet. |
| **LangGraph Orchestrator** | **4. Not implemented** | Zero `langgraph`/`langchain` in repo. |
| **Indic-Speak TTS** | **5. Blocked by model/GPU cost** | No TTS service in repo. `bodhan-ai/indic-speak` (~3.8B Llama 3.2 3B + SNAC + Vocos) requires GPU for real-time TTS and uses Indic Open Model License v1.0. |
| **Azure Boundary** (`rg-flova-v2`) | **1. Initialized (empty)** | `rg-flova-v2` created in `centralindia`; `acrflovav2` name available; zero compute/ACR provisioned. |

---

## 2. Current vs. Target Architecture

### Current Architecture
```mermaid
flowchart LR
  U["User (React / Capacitor)"] -->|"Web Speech (10 locales)"| T["Transcript"]
  U -->|"MediaRecorder Audio"| PV["Supabase Edge: process-voice"]
  PV -->|"7s timeout (unset today)"| IC["IndicConformer (NotImplementedError)"]
  PV -->|"Fallback (active)"| GW["Groq Whisper + Llama"]
  T & GW --> SC["sessionContext.ts (in-memory, 6 turns)"]
  SC --> FT["financialTools.ts (7 tools)"]
  SC -->|"Manual confirm"| DB["Supabase Postgres + RLS"]
  FT --> TTS["Browser speechSynthesis"]
```

### Target Phase 7 Architecture
```mermaid
flowchart LR
  U["User (React + Capacitor Push-to-Talk)"] -->|"Text / Audio (JWT)"| PV["Supabase Edge: process-voice"]
  PV -->|"1. Primary (gated on 7C)"| STT["Azure ca-flova-stt (IndicConformer ONNX)"]
  PV -->|"2. Fallback"| GW["Groq Whisper"]
  STT & GW --> ORCH["Voice Turn Orchestrator (Edge + sessionContext)"]
  ORCH -->|"Read queries"| FT["financialTools.ts (Frozen)"]
  ORCH -->|"Pending draft: clarify/correct/cancel"| UI["Review & Confirm UI"]
  UI -->|"Explicit user confirm"| DB["Supabase Postgres + RLS"]
  ORCH -->|"Grounded reply"| TTS["Browser / Capacitor TTS (ca-flova-tts deferred)"]
```

---

## 3. Audio Request & Response Sequence

```mermaid
sequenceDiagram
  actor User
  participant App as React/Capacitor
  participant Edge as process-voice (Supabase)
  participant STT as ca-flova-stt / Groq Whisper
  participant LLM as Groq LLM
  participant Tools as financialTools.ts

  User->>App: Hold/Tap Push-to-Talk & speak
  App->>Edge: POST /process-voice (JWT, audio/text, lang, session_id)
  Edge->>STT: Transcribe (7s timeout on IndicConformer -> Whisper fallback)
  STT-->>Edge: transcript + stt_provider
  Edge->>LLM: Intent + entity extraction (strict JSON schema)
  LLM-->>Edge: intent (tx | query | clarify | correct | cancel | confirm)
  Edge-->>App: Structured candidate / query intent
  App->>Tools: Execute deterministic tool (if read query)
  Tools-->>App: Grounded INR figures
  App-->>User: Render card + speak via TTS (await confirm before DB write)
```

---

## 4. Conversation State Machine

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Listening: Push-to-talk
  Listening --> Processing: Audio/Text submitted
  Processing --> Answering: Read query (financialTools)
  Processing --> Clarifying: Missing amount or expenseType
  Processing --> Confirming: Complete TxDraft
  Clarifying --> Confirming: Missing fields resolved
  Clarifying --> Correcting: User modifies field
  Confirming --> Correcting: "Actually, it was 400"
  Correcting --> Confirming: Updated TxDraft rendered
  Clarifying --> Cancelled: "Cancel that"
  Confirming --> Cancelled: "Cancel that"
  Confirming --> Committed: Explicit "Yes, save it" -> DB confirms
  Answering --> Idle: TTS complete / interrupted
  Cancelled --> Idle: Draft cleared (0 DB writes)
  Committed --> Idle: Confirmed receipt shown
```

---

## 5. Azure vs. Supabase Responsibility Matrix

| Responsibility | Supabase (Source of Truth) | Azure (`rg-flova-v2`) |
|---|---|---|
| Auth & JWT validation | Yes (`auth.users` + RLS) | No |
| Rate limiting & payload validation | Yes (`process-voice` + DB RPC) | No |
| Financial engines & writes | Yes (`financialTools.ts` + Postgres) | **Never** |
| Conversation / pending draft persistence | Yes (optional RLS `voice_sessions`) | **Never** |
| IndicConformer audio-to-text inference | Calls `INDICCONFORMER_URL` (7s) | Yes (`ca-flova-stt`, `X-FLOVA-STT-KEY`) |
| Indic-Speak TTS | Browser/Capacitor TTS primary | Deferred (`ca-flova-tts` blocked on GPU/CPU gate) |

---

## 6. Dependency Graph & LangGraph Recommendation

- **LangGraph Recommendation:** **Do NOT deploy a separate Python LangGraph runtime in Phase 7.** FLOVA's voice workflows are bounded single-turn/clarification state transitions backed by 7 deterministic read tools (`financialTools.ts`) and human-confirmed writes. Extending `process-voice` (Deno) + `sessionContext.ts` (TypeScript) as an explicit typed state machine avoids duplicate orchestration, extra network latency, and extra Azure container costs.
- **Dependency Order:** `7A` (Audit) -> `7B` (State Machine & Conversation Contract) & `7C` (IndicConformer Local Gate) & `7D` (TTS Evaluation) -> `7E` (Conditional Azure Deploy) & `7F` (Supabase Gateway) -> `7G` (React + Capacitor UI) -> `7H` (Multilingual & Android QA) -> `7I` (Phase 7 Closure).
