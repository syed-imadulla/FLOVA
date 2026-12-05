# FLOVA 2.0 — Phase 7: Risk & Cost Assessment

**Date:** 2026-11-28 · **Subscription:** `Azure for Students` (`36794f11-1aa5-4a25-a4aa-3b973c335e2d`)

---

## 1. Student Credit & Cost Baseline
- **Available Credits (2026-11-28 Portal screenshots):** `₹6,257` of `₹9,523` (expires `26 September 2027`).
- **`rg-tendersaathi` Baseline:** Pre-change November MTD was `~₹1,467.82` (`praroha-backend` `₹1,022.13` + `tendersaathiacr` `₹435.63`). `praroha-backend` has since been scaled to `minReplicas=0` (expected savings `~₹950–₹1,015/mo`, pending 7-day verification on `2026-12-05`).
- **Current FLOVA Phase 7 Azure Spend (`rg-flova-v2`):** **`₹0.00/month`** (empty resource group).

## 2. Projected FLOVA Azure Cost (Only If 7E Is Approved)
| Resource | Tier / Config | Fixed Cost | Usage Cost | Notes |
|---|---|---|---|---|
| `acrflovav2` | ACR `Basic` | `~₹435/mo` | `₹0` (<10 GiB) | **Defer until 7C passes local CPU/accuracy gate.** |
| `cae-flova-v2` + `ca-flova-stt` | Consumption (`1 vCPU / 2 GiB`, `min=0, max=1`) | `₹0` idle | `~₹0–₹200/mo` | Covered largely by Azure free monthly grant (180k vCPU-s, 360k GiB-s). |
| `kv-flova-v2` + `law-flova-v2` | Standard / PerGB2018 (30d) | `₹0` | `<₹60/mo` | First 5 GB/mo Log Analytics free. |
| `ca-flova-tts` (Indic-Speak) | **Deferred** | — | — | ~3.8B model requires GPU; excluded to protect student credits. |

## 3. Risk Register
| Risk | Severity | Mitigation |
|---|---|---|
| **Indic-Speak 3.8B GPU Requirement & License** | High | Defer `ca-flova-tts`; use browser `window.speechSynthesis` + Capacitor native Android TTS (`₹0`). |
| **IndicConformer CPU OOM / >7s Cold Start** | High | Benchmark `int8` ONNX locally in Docker (`--memory=2g`) in 7C before Azure deploy; `process-voice` 7s timeout falls back to Groq Whisper. |
| **ACR Fixed Burn (`~₹435/mo`)** | Medium | Do not create `acrflovav2` until 7C passes; set Azure Portal budget alert (`₹500` warning / `₹1,000` cap) on `rg-flova-v2`. |
| **Android WebView Speech/TTS Inconsistency** | Medium | Keep MediaRecorder -> `process-voice` audio fallback and evaluate Capacitor native TTS plugin in 7D/7G. |
| **Raw Audio / Transcript Privacy** | High | Never persist raw audio; never log audio/transcripts in `law-flova-v2`; keep `FLOVA_STT_ALLOW_MOCK=false`. |
