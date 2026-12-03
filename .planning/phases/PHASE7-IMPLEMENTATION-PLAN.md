# FLOVA 2.0 — Phase 7: Implementation Plan (Workstreams 7A–7I)

**Date:** 2026-11-28 · **Status:** PLANNING (Awaiting Approval)  
**Freeze Rule:** Phases 1–6 engines, accounting formulas, schemas, and Phase 5 UI remain frozen.

---

## Workstream Execution Order

```text
[7A Audit (Done)] ─▶ [7B State Machine (Done)] ─▶ [7F Supabase Gateway (Done)] ─▶ [7G React + Capacitor (Done)] ─▶ [7H QA] ─▶ [7I Closure]
                  └─▶ [7D Sarvam + Android + Browser TTS (Done)] ──────────────────────────────────────────────────┘

Deferred (Out of Phase 7 Scope unless separately approved):
- [7C IndicConformer] & [7E Azure STT Deploy in rg-flova-v2] (Groq Whisper + Web Speech API active)
- [Indic-Speak TTS] (3.8B GPU-bound; Sarvam Bulbul + Android/Browser TTS active)
```

---

## Workstreams & Exact Files

| ID | Workstream | Exact Files / Scope | Key Output |
|---|---|---|---|
| **7A** | Voice Architecture & Orchestration Audit | `.planning/phases/PHASE7-VOICE-ARCHITECTURE-AUDIT.md` | Complete audit, state machine, LangGraph decision (**Done**). |
| **7B** | Conversation State & State Machine | `frontend/src/ai/sessionContext.ts`, `frontend/src/services/__tests__/sessionContext7B.test.ts` | **Implemented & tested (196/196 frontend tests, `tsc -b`, `vite build`):** Added `conversation_id`, `preferred_language`, `pending_action`, `missing_fields`, `confirmation_status`, `last_tool_result`, `committedCandidateIds`, and `clarify`/`correct`/`cancel`/`confirm`/language-continuity transitions (in-memory only). |
| **7C** | IndicConformer STT Completion | `ai-engine/stt_service/conformer_engine.py` | **DEFERRED (Out of Phase 7 scope):** Model download and ONNX decoding deferred; active STT uses browser Web Speech API + Groq Whisper (`whisper-large-v3-turbo`). |
| **7D** | Multilingual TTS Hardening (Sarvam + Android + Browser) | `backend/supabase/functions/speak-tts/index.ts`, `ttsConfig.ts`, `frontend/src/services/tts.ts`, `FlovaTtsPlugin.java`, `MainActivity.java`, `VoiceScreen.tsx`, `useSpeechToText.ts`, `sessionContext.ts` | **Implemented & locally verified (`203/203` frontend tests, `tsc -b`, `vite build`, Android `compileDebugJavaWithJavac`):** Verified Sarvam `bulbul:v3` (`kn-IN`, `hi-IN`, `te-IN`, `ta-IN`, `ml-IN`, `en-IN`, `mr-IN`, `gu-IN`, `pa-IN`) + `bulbul:v4-flash` (`hinglish` / `shubh_enhi_ads`), Urdu excluded; fallback `Sarvam -> Android FlovaTts -> Browser speechSynthesis -> Text-only`. |
| **7E** | Conditional Azure Deployment (`rg-flova-v2`) | Azure `rg-flova-v2` (currently empty, `₹0/mo`) | **DEFERRED (follows 7C deferral):** Do not provision `acrflovav2` or `ca-flova-stt` until self-hosted STT is explicitly approved. |
| **7F** | Supabase Voice Gateway Integration | `backend/supabase/functions/process-voice/index.ts`, `backend/supabase/functions/process-voice/intentSchema.ts` | **Implemented & unit-tested (local; not deployed):** Added `confirm` intent + `sanitizeVoiceExtraction`, `turn_action`, `pendingAction`/`conversationId` context, strict intent allowlist, zero transaction payloads on `cancel`/`confirm`. |
| **7G** | React + Capacitor Voice Experience | `frontend/src/screens/VoiceScreen.tsx`, `frontend/src/services/voice.ts`, `frontend/src/services/__tests__/phase7FGVoiceGatewayAndUx.test.ts` | **Implemented & unit-tested (`199/199` frontend tests, `tsc -b`, `vite build`):** Wired 7B clarify/correct/cancel/confirm/language transitions, inline Review Card, mic-denied Switch-to-Type, and gateway validation fallback. |
| **7H** | End-to-End Multilingual & Android QA | `99c698b89ec0` (`23076RN4BI`), `msjzkylvafuwlkkujxpv` (`process-voice` v12, `speak-tts` v1) | **Deployed & Device-Installed (`PARTIAL PASS`):** Installed `app-debug.apk` on physical device `99c698b89ec0` (`PID 29344` / `31824`), verified `com.google.android.tts` + `TextToSpeech` init, `RECORD_AUDIO` grant/revoke, bg/fg lifecycle, `401` JWT enforcement on `process-voice` v12 & `speak-tts` v1, and all automated suites (`203/203` frontend, `135/135` DB, `54/54` rate-limit, `36/36` AI, `2/2` Deno). Interactive spoken mic/TTS UI session on `99c698b89ec0` requires authenticated user sign-in on device. |
| **7I** | Phase 7 Final Verification & Closure | `.planning/`, `graphify-out/` | Full regression + Phase 7 acceptance sign-off. |

---

## Testing Strategy
1. **Frozen Regression:** Frontend (`189+` tests, `tsc -b && vite build`), Backend (`test:db`, `test:rate-limit`), AI Engine (`pytest`).
2. **Isolation:** Local Supabase + PGlite + synthetic test fixtures only (zero production financial writes).
3. **Adversarial & Fallback:** Verify zero fabricated INR values, 401/429/413/503 enforcement, IndicConformer-down -> Groq Whisper fallback, and TTS-unavailable graceful text fallback.

## Unresolved Decisions (Requiring User Approval)
1. **Cross-restart conversation persistence:** Keep Phase 6B/7B ephemeral in-memory state only (current default), or add an RLS-protected `voice_sessions` table in Supabase?
2. **Physical Android QA & Edge Deploy:** Approve deploying `process-voice` + `speak-tts` to Supabase and running physical Android APK verification (`7H`/`7I`).
3. **7C / 7E (Deferred):** Revisit IndicConformer + Azure `rg-flova-v2` provisioning only if Groq Whisper proves insufficient later.
