# FLOVA 2.0 — Phase 7: Azure Infrastructure Audit

**Date:** 2026-11-28  
**Git Baseline:** `sprints` @ `5d96f7e` (Phases 1–6 frozen, complete, and pushed)  
**Scope:** Stage A Discovery & Stage C Resource-Group Initialization (no compute, ACR, or billable resources created)

---

## 1. Azure CLI & Subscription Verification

Verified via `az` CLI (`azure-cli 2.93.0`, extensions `containerapp 1.3.0b5`, `log-analytics 1.0.0b3`):

| Field | Observed Value |
|---|---|
| Subscription Name | `Azure for Students` |
| Subscription ID | `36794f11-1aa5-4a25-a4aa-3b973c335e2d` |
| Subscription State | `Enabled` |
| Tenant ID | `69869b9e-43e4-4f92-a14f-b02231634d8e` |
| Tenant Default Domain | `imadullas45outlook.onmicrosoft.com` |
| Authenticated Account | `imadulla.s45@outlook.com` |
| Target Region | `centralindia` |

### Billing & Credits Source Note
- `az consumption usage list --top 5` returns `"pretaxCost": "None"` and `"billableQuantity": "None"` (standard limitation of the Consumption CLI on `Azure for Students` offer types).
- Authoritative credit figures from user-provided Azure Portal screenshots (dated 2026-11-28):
  - Available credits: `₹6,257` (out of `₹9,523` original credits)
  - Credit expiry: `26 September 2027`
  - November 2026 spend: `₹1,514.60`

---

## 2. Resource Provider Registration Status

| Namespace | Registration State | Phase 7/8 Impact |
|---|---|---|
| `Microsoft.ManagedIdentity` | `Registered` | Ready for `uami-flova-v2` |
| `Microsoft.App` | `Registered` | Ready for `cae-flova-v2`, `ca-flova-stt`, `ca-flova-tts` |
| `Microsoft.OperationalInsights` | `Registered` | Ready for `law-flova-v2` |
| `Microsoft.ContainerRegistry` | `Registered` | Ready for `acrflovav2` |
| `Microsoft.KeyVault` | `NotRegistered` | Must run `az provider register --namespace Microsoft.KeyVault` before Key Vault provisioning |

---

## 3. Existing Resource Inventory (Isolated — Untouched)

All 12 pre-existing resources reside in `rg-tendersaathi` (`centralindia`):

| Resource Name | Type | Resource Group | Location |
|---|---|---|---|
| `workspace-rgtendersaathinzG6` | `Microsoft.OperationalInsights/workspaces` | `rg-tendersaathi` | `centralindia` |
| `env-tendersaathi` | `Microsoft.App/managedEnvironments` | `rg-tendersaathi` | `centralindia` |
| `workspace-rgtendersaathiCbhI` | `Microsoft.OperationalInsights/workspaces` | `rg-tendersaathi` | `centralindia` |
| `tendersaathiacr` | `Microsoft.ContainerRegistry/registries` (`Basic`) | `rg-tendersaathi` | `centralindia` |
| `tendersaathi-identity` | `Microsoft.ManagedIdentity/userAssignedIdentities` | `rg-tendersaathi` | `centralindia` |
| `tender-saathi-backend` | `Microsoft.App/containerApps` | `rg-tendersaathi` | `centralindia` |
| `praroha-backend` | `Microsoft.App/containerApps` | `rg-tendersaathi` | `centralindia` |
| `praroha-cinematic-worker` | `Microsoft.App/containerApps` | `rg-tendersaathi` | `centralindia` |
| `stpraroharender` | `Microsoft.Storage/storageAccounts` (`Standard_LRS`) | `rg-tendersaathi` | `centralindia` |
| `env-praroha-render` | `Microsoft.App/managedEnvironments` | `rg-tendersaathi` | `centralindia` |
| `uami-praroha-render` | `Microsoft.ManagedIdentity/userAssignedIdentities` | `rg-tendersaathi` | `centralindia` |
| `praroha-render-job` | `Microsoft.App/jobs` | `rg-tendersaathi` | `centralindia` |

**Isolation Guarantee:** None of the `rg-tendersaathi` resources were modified, referenced, or reused.

---

## 4. Dedicated FLOVA 2.0 Resource Group (Created)

Created in Stage C:
- **Resource Group:** `rg-flova-v2`
- **ARM ID:** `/subscriptions/36794f11-1aa5-4a25-a4aa-3b973c335e2d/resourceGroups/rg-flova-v2`
- **Location:** `centralindia`
- **Provisioning State:** `Succeeded`
- **Tags:** `Project=FLOVA`, `Environment=Phase7`, `Owner=FLOVA`, `Purpose=VoiceInfrastructure`, `ManagedBy=Antigravity`

### Global Naming Checks
- `az acr check-name -n acrflovav2`: `nameAvailable: true`, `availableLoginServerName: acrflovav2.azurecr.io`.

---

## 5. Local Voice Stack Readiness & Prerequisites

### A. IndicConformer STT (`ai-engine/stt_service/`)
- **What exists:** FastAPI wrapper (`main.py`, `config.py`, `conformer_engine.py`, `requirements.txt`) with `X-FLOVA-STT-KEY` fail-closed auth and `onnxruntime>=1.16.0` dependency.
- **Integration hook:** `backend/supabase/functions/process-voice/index.ts` already calls `INDICCONFORMER_URL` + `INDICCONFORMER_KEY` with a 7s timeout before falling back to Groq Whisper (`whisper-large-v3-turbo`).
- **Blocking prerequisite before container deployment:** In `conformer_engine.py`, `_decode_ctc_onnx()` currently raises `NotImplementedError("IndicConformer ONNX decoding is not implemented yet.")` (no audio featurizer, ONNX encoder/decoder invocation, vocabulary, or baked/mounted ONNX model weights). Deploying `ca-flova-stt` now would only trigger `NotImplementedError` -> Groq Whisper fallback.

### B. Indic-Speak TTS
- **What exists:** Browser-native `window.speechSynthesis` in `frontend/src/screens/VoiceScreen.tsx` across 10 Indian BCP-47 locales (`useSpeechToText.ts`).
- **Blocking prerequisite before container deployment:** No `ai-engine/tts_service/` or Indic-Speak microservice exists in the repository yet. Do not deploy `ca-flova-tts` until the TTS service, model weights, and CPU latency/memory benchmarks are implemented and verified.
