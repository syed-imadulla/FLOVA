# FLOVA 2.0 — Phase 7: Acceptance Criteria

Phase 7 is complete only when all criteria below pass with observed evidence:

1. **Frozen Baseline Intact:** Phases 1–6 tests (`189` frontend, `135` DB, `54` rate-limit, `36` AI engine, `tsc -b && vite build`) pass with zero regressions and zero unintended edits to frozen financial engines.
2. **Multi-Turn Voice Controls (7B Implemented & Unit-Tested; 7F/7G UI/Edge Wiring Pending):**
   - [x] Clarification prompts once for missing `amount` or `expenseType` without guessing (`sessionContext.ts`, `sessionContext7B.test.ts`).
   - [x] Corrections (`"Actually, it was 400"`) update only the pending draft with zero DB writes (`applyCorrectionTransition`).
   - [x] Cancellations (`"Cancel that"`) clear pending state with zero DB writes (`applyCancelTransition`).
   - [x] Confirmation (`"Yes, save it"`) rejects ambiguous replies, prevents duplicate `candidate_id` commits, and delegates to `confirmFn` only on explicit approval (`applyConfirmTransition`).
   - [x] Language continuity (`"Tell me in Kannada"`) updates `preferred_language` across turns while preserving context (`applyLanguageContinuity`).
   - [x] Wired 7B transitions into `process-voice` (`7F`, `intentSchema.ts`) and `VoiceScreen.tsx` (`7G`) with local unit/integration tests (`199/199` frontend tests). (Live Edge deploy & physical Android APK QA pending 7H.)
3. **STT Architecture & IndicConformer (7C — DEFERRED):**
   - [x] **7C Deferred:** IndicConformer model download and `_decode_ctc_onnx()` implementation are intentionally deferred out of Phase 7 scope.
   - [x] **Active Phase 7 STT:** Browser Web Speech API (`useSpeechToText.ts`) + `process-voice` Groq Whisper (`whisper-large-v3-turbo`) fallback remain the production STT path.
4. **TTS & Fallbacks (7D Implemented & Verified; Physical Android QA Pending 7H):**
   - [x] Verified Sarvam Bulbul API (`bulbul:v3` + `bulbul:v4-flash` Hinglish) across all 10 supported languages (`kn-IN`, `hi-IN`, `te-IN`, `ta-IN`, `ml-IN`, `en-IN`, `mr-IN`, `gu-IN`, `pa-IN`, Hinglish); Urdu (`ur`) explicitly excluded.
   - [x] Fallback hierarchy (`Sarvam -> Android FlovaTtsPlugin -> Browser speechSynthesis -> Text-only`) with playback interruption, rapid-request cancellation, and resource cleanup (`203/203` frontend tests, `2/2` Deno `speak-tts` tests, `cap sync android`, `assembleDebug` APK build passed).
   - [x] Deployed `process-voice` (v12) and `speak-tts` (v1) to dev Supabase `msjzkylvafuwlkkujxpv` (`verify_jwt: true`, `401` unauthenticated verified); installed `app-debug.apk` on physical device `99c698b89ec0` (`23076RN4BI`), verified `com.google.android.tts`, `TextToSpeech` connection, `RECORD_AUDIO` grant/revoke, and bg/fg lifecycle.
   - [ ] Interactive authenticated VoiceScreen session on `99c698b89ec0` (requires user sign-in on device to speak/listen across all 10 languages & multi-turn DB confirm).
5. **Security & Privacy:** No provider secrets in frontend/APK; strict JWT + rate limits; MIME/size/timeout validation; zero raw audio retention; zero financial records stored in Azure speech containers.
6. **Azure & Cost Isolation (`rg-flova-v2`):** `rg-flova-v2` (`centralindia`) remains empty (`₹0/month`) while **7E** is deferred; `rg-tendersaathi` remains isolated and untouched.
7. **Android Physical-Device QA (7H):** Push-to-talk, `RECORD_AUDIO` permission flow, audio upload, and TTS playback verified on physical Android device.
