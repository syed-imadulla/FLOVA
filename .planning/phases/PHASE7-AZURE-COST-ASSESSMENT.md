# FLOVA 2.0 — Phase 7: Azure Cost Assessment

**Subscription:** `Azure for Students` (`36794f11-1aa5-4a25-a4aa-3b973c335e2d`)  
**Credit Baseline (from Portal screenshots dated 2026-11-28):**
- Remaining credits: `₹6,257` (of `₹9,523` original)
- Credit expiry: `26 September 2027` (~10 months remaining)
- Existing November 2026 spend (`rg-tendersaathi`): `₹1,514.60`

---

## 1. Cost-First Guardrails

1. **Current Phase 7 Spend:** `₹0.00/month`. An empty Azure Resource Group (`rg-flova-v2`) has zero cost.
2. **Preserve `₹6,257` Runway:** Existing `rg-tendersaathi` workloads already consume ~`₹1,515/month`. At that baseline alone, remaining credits last ~4.1 months unless `rg-tendersaathi` is scaled down or budgeted. FLOVA 2.0 must add minimal fixed overhead.
3. **Zero Always-On Compute:** Both `ca-flova-stt` and `ca-flova-tts` must use Azure Container Apps Consumption plan with `min-replicas: 0` and `max-replicas: 1`.
4. **No GPU SKUs:** GPU Container Apps / Azure ML endpoints are excluded due to high hourly burn on student credits. Use CPU-only quantized/ONNX models (`onnxruntime`) or keep Groq Whisper + browser `window.speechSynthesis` as default until CPU latency is proven.

---

## 2. Estimated Monthly Cost Breakdown (When Provisioned)

> **Note:** Exact INR billing depends on Azure's Central India meter rates and USD/INR FX at billing time. Below are standard Azure Consumption/Basic pricing tiers (~₹84–₹86/USD).

| Resource | SKU / Config | Fixed Monthly Cost | Usage-Driven Cost | Notes |
|---|---|---|---|---|
| `rg-flova-v2` | Resource Group | `₹0` | `₹0` | **Created now** |
| `uami-flova-v2` | Managed Identity | `₹0` | `₹0` | Free |
| `acrflovav2` | Container Registry `Basic` | ~`₹420–₹440/mo` (`$5/mo`) | `₹0` (within 10 GiB) | **Biggest fixed cost**; defer creation until images are ready to push |
| `cae-flova-v2` | Container Apps Consumption | `₹0` | Pay-per-use | Free control plane; free monthly grant (180k vCPU-s, 360k GiB-s, 2M reqs) |
| `ca-flova-stt` | `min=0, max=1`, `1 vCPU / 2 GiB` | `₹0` idle | ~`₹0–₹200/mo` light dev | Cold-start tradeoff when `min=0` |
| `ca-flova-tts` | `min=0, max=1`, `1 vCPU / 2 GiB` | `₹0` idle | ~`₹0–₹200/mo` light dev | Defer until TTS service exists |
| `kv-flova-v2` | Key Vault `Standard` | `₹0` | `<₹10/mo` | `$0.03 / 10k` secret operations |
| `law-flova-v2` | Log Analytics (`PerGB2018`) | `₹0` (first 5 GB/mo free) | ~`₹0–₹50/mo` | Set 30-day retention |

**Total if idle/light dev (after future provisioning):** ~`₹430–₹850/month`, dominated by `acrflovav2` (`Basic`).

---

## 3. Cost Optimization Recommendations

1. **Defer `acrflovav2` until Phase 8 build:** Avoid paying `~₹425/month` while `IndicConformer` ONNX decoding is not yet implemented.
2. **Set Azure Budget Alert immediately in Portal:** Create a monthly budget on `rg-flova-v2` (e.g., `₹500` warning at 80%, `₹1,000` cap alert) and an overall subscription alert given `rg-tendersaathi`'s `₹1,514.60/month` burn.
3. **Keep `min-replicas=0` during dev/test:** Accept 5–15s cold start during testing; note that `process-voice/index.ts` currently has a `7000ms` timeout for `INDICCONFORMER_URL`, so cold starts >7s will gracefully fall back to Groq Whisper.
