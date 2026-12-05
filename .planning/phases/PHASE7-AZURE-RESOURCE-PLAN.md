# FLOVA 2.0 — Phase 7: Azure Resource Plan

**Scope:** Architecture, naming, isolation, and Stage D provisioning templates for `rg-flova-v2` (`centralindia`).  
**Status:** Only `rg-flova-v2` exists. All resources below are **planned** and **NOT YET CREATED**.

---

## 1. Target Isolation Architecture

```text
Azure for Students (36794f11-1aa5-4a25-a4aa-3b973c335e2d)
├── rg-tendersaathi (centralindia) [UNTOUCHED - separate project]
└── rg-flova-v2 (centralindia) [CREATED in Phase 7]
    ├── uami-flova-v2        (User-Assigned Managed Identity)
    ├── law-flova-v2         (Log Analytics Workspace)
    ├── kv-flova-v2          (Azure Key Vault - RBAC)
    ├── acrflovav2           (Azure Container Registry - Basic)
    └── cae-flova-v2         (Container Apps Environment - Consumption)
        ├── ca-flova-stt     (IndicConformer FastAPI - scale 0..1) [DEPLOY AFTER MODEL GATE]
        └── ca-flova-tts     (Indic-Speak TTS - scale 0..1)        [DEPLOY AFTER SERVICE GATE]
```

---

## 2. Resource Naming & Specification Table

| Planned Name | Azure Resource Type | SKU / Tier | Purpose | Status |
|---|---|---|---|---|
| `rg-flova-v2` | Resource Group | N/A | Dedicated FLOVA 2.0 boundary in `centralindia` | **Created** |
| `uami-flova-v2` | Managed Identity | Standard | Passwordless `AcrPull` + Key Vault Secrets User | Planned |
| `law-flova-v2` | Log Analytics Workspace | PerGB2018 (30-day retention) | Container Apps stdout/stderr + diagnostics | Planned |
| `kv-flova-v2` | Key Vault | Standard (RBAC) | Store `FLOVA_STT_INTERNAL_KEY`, `HF_TOKEN`, TTS key | Planned |
| `acrflovav2` | Container Registry | Basic | Store `flova-stt` and `flova-tts` images (`acrflovav2.azurecr.io` verified available) | Planned |
| `cae-flova-v2` | Container Apps Env | Consumption | Serverless scale-to-zero host for voice services | Planned |
| `ca-flova-stt` | Container App | Consumption (`0.5–1.0 vCPU`, `1–2 GiB`, `min=0`, `max=1`) | IndicConformer STT microservice (`/transcribe`) | Blocked on ONNX decoding |
| `ca-flova-tts` | Container App | Consumption (`0.5–1.0 vCPU`, `1–2 GiB`, `min=0`, `max=1`) | Indic-Speak TTS microservice | Blocked on service build |

---

## 3. Stage D: Future Provisioning Commands (DO NOT RUN IN PHASE 7)

Run only after:
1. `IndicConformerEngine._decode_ctc_onnx()` is implemented and locally benchmarked on CPU.
2. User approves provisioning spend.

```bash
# Common tags
TAGS="Project=FLOVA Environment=Phase8 Owner=FLOVA Purpose=VoiceInfrastructure ManagedBy=Antigravity"

# 0. Register Key Vault provider (currently NotRegistered)
az provider register --namespace Microsoft.KeyVault --wait

# 1. User-Assigned Managed Identity
az identity create \
  --name uami-flova-v2 \
  --resource-group rg-flova-v2 \
  --location centralindia \
  --tags $TAGS

# 2. Log Analytics Workspace (30-day retention to cap storage cost)
az monitor log-analytics workspace create \
  --workspace-name law-flova-v2 \
  --resource-group rg-flova-v2 \
  --location centralindia \
  --retention-time 30 \
  --tags $TAGS

# 3. Azure Container Registry (Basic SKU; admin disabled)
az acr create \
  --name acrflovav2 \
  --resource-group rg-flova-v2 \
  --location centralindia \
  --sku Basic \
  --admin-enabled false \
  --tags $TAGS

# 4. Key Vault (RBAC-enabled)
az keyvault create \
  --name kv-flova-v2 \
  --resource-group rg-flova-v2 \
  --location centralindia \
  --enable-rbac-authorization true \
  --tags $TAGS

# 5. Container Apps Environment (Consumption plan)
LAW_ID=$(az monitor log-analytics workspace show -g rg-flova-v2 -n law-flova-v2 --query customerId -o tsv)
LAW_KEY=$(az monitor log-analytics workspace get-shared-keys -g rg-flova-v2 -n law-flova-v2 --query primarySharedKey -o tsv)

az containerapp env create \
  --name cae-flova-v2 \
  --resource-group rg-flova-v2 \
  --location centralindia \
  --logs-workspace-id "$LAW_ID" \
  --logs-workspace-key "$LAW_KEY" \
  --tags $TAGS
```

### Future Container App Creation (after image push to `acrflovav2`)

```bash
UAMI_ID=$(az identity show -g rg-flova-v2 -n uami-flova-v2 --query id -o tsv)

az containerapp create \
  --name ca-flova-stt \
  --resource-group rg-flova-v2 \
  --environment cae-flova-v2 \
  --image acrflovav2.azurecr.io/flova-stt:latest \
  --registry-server acrflovav2.azurecr.io \
  --registry-identity "$UAMI_ID" \
  --user-assigned "$UAMI_ID" \
  --target-port 8001 \
  --ingress external \
  --min-replicas 0 \
  --max-replicas 1 \
  --cpu 1.0 \
  --memory 2.0Gi \
  --tags $TAGS
```
