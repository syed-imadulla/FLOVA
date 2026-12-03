# FLOVA 2.0 — Phase 7: Risk Register & Cost Governance

---

## 1. Technical & Product Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| **IndicConformer OOM / Slow CPU Cold Start** (`1.5–3 GB` RSS, >7s load) | High | High | Benchmark `int8` ONNX locally in Docker (`--memory=2g`) before Azure deploy; `process-voice` already falls back to Groq Whisper after 7s. |
| **Indic-Speak TTS Unviable on CPU** (~3.8B Llama 3.2 3B model) | Confirmed | High | Defer `ca-flova-tts` / Indic-Speak; use browser `window.speechSynthesis` + Capacitor native Android TTS at ₹0 cloud cost. |
| **Indic Open Model License v1.0 Restriction** (Indic-Speak hosted API) | Confirmed | Medium | Do not expose Indic-Speak as a third-party hosted API without Bodhan AI sign-off; not deployed in Phase 7. |
| **Android WebView SpeechRecognition / TTS Gaps** on OEM devices | Medium | Medium | Keep MediaRecorder -> `process-voice` audio upload as automatic fallback when Web Speech API is unavailable; evaluate Capacitor native TTS plugin. |
| **Multi-turn Clarification Trap** (user changes topic mid-clarification) | Low | Medium | Preserve Phase 6B `NEW_QUERY_OR_TX_RE` escape hatch and add explicit `cancel` intent across all 10 languages. |
| **HF Model Weight Baking vs. Startup Download** | Medium | Medium | Never bake `HF_TOKEN` into image layers; download weights at build-time via BuildKit secret or mount/cache safely; keep `acrflovav2` private (`--admin-enabled false`). |

---

## 2. Cost Governance (`Azure for Students`)

- **Verified Balance (2026-11-28 Portal screenshots):** `₹6,257` remaining of `₹9,523` (expires `26 September 2027`).
- **Existing Burn (`rg-tendersaathi`):** `₹1,514.60` in November 2026 (~4.1 months of runway at current burn).
- **Current Phase 7 FLOVA Spend:** `₹0.00/month` (`rg-flova-v2` is empty).
- **Projected FLOVA Spend if 7D is Approved:**
  - `acrflovav2` (`Basic`): `~₹420–₹440/month` fixed (largest fixed cost — defer until `ca-flova-stt` image is ready).
  - `cae-flova-v2` + `ca-flova-stt` (`Consumption`, `min=0, max=1`): `₹0` idle, `~₹0–₹200/month` light dev within free monthly grant (180k vCPU-s, 360k GiB-s).
  - `kv-flova-v2` + `law-flova-v2`: `< ₹60/month` light dev.
- **Mandatory Cost Rules:**
  1. Do not provision `acrflovav2` or `ca-flova-stt` until Workstream 7A passes local CPU & accuracy gates.
  2. Set a Portal budget alert (`₹500` warning / `₹1,000` cap) on `rg-flova-v2` and an overall subscription alert.
  3. Never provision Azure GPU SKUs on student credits.
