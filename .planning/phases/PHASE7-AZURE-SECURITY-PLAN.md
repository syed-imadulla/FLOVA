# FLOVA 2.0 — Phase 7: Azure Security Plan

**Scope:** Security boundaries, identity, secrets, ingress, and data privacy for `rg-flova-v2` voice infrastructure.

---

## 1. Isolation & Blast-Radius Boundaries

- **Dedicated Resource Group:** All FLOVA 2.0 Azure resources reside strictly in `rg-flova-v2` (`centralindia`), completely isolated from `rg-tendersaathi`.
- **No Shared Identities or Registries:** FLOVA 2.0 will use its own `uami-flova-v2`, `acrflovav2`, and `kv-flova-v2` (never `tendersaathi-identity` or `tendersaathiacr`).
- **RBAC Scope:** Any CI/CD or service principal for FLOVA 2.0 must be scoped strictly to `/subscriptions/36794f11-1aa5-4a25-a4aa-3b973c335e2d/resourceGroups/rg-flova-v2`, never subscription-wide.

---

## 2. Identity & Registry Access

- **ACR Admin Disabled:** Create `acrflovav2` with `--admin-enabled false` (no shared admin username/password).
- **Managed Identity Pull:** Assign `AcrPull` role to `uami-flova-v2` scoped to `acrflovav2`, and configure Container Apps (`ca-flova-stt`, `ca-flova-tts`) to pull images via `--registry-identity`.
- **Key Vault RBAC:** Create `kv-flova-v2` with `--enable-rbac-authorization true`. Assign `Key Vault Secrets User` to `uami-flova-v2` scoped only to `kv-flova-v2`.

---

## 3. Service-to-Service Authentication & Secrets

- **STT Auth (`ai-engine/stt_service/main.py` & `config.py`):**
  - Already implements fail-closed `X-FLOVA-STT-KEY` verification (`verify_stt_auth`). If `FLOVA_STT_INTERNAL_KEY` is unset, `/transcribe` and `/models` refuse requests.
  - **Mock Safeguard:** Keep `FLOVA_STT_ALLOW_MOCK=false` in all Azure environments so synthetic transcripts can never be returned in production.
- **TTS Auth:** Any future `ca-flova-tts` service must enforce an equivalent fail-closed `X-FLOVA-TTS-KEY` header.
- **Secret Storage:**
  - Store `FLOVA_STT_INTERNAL_KEY`, `FLOVA_TTS_INTERNAL_KEY`, and `HF_TOKEN` (if needed at build/init) in `kv-flova-v2`, referenced via Container Apps secret references (`keyvaultref:` + `uami-flova-v2`).
  - Store matching `INDICCONFORMER_URL` and `INDICCONFORMER_KEY` in Supabase Edge Function secrets (never in `frontend/` or `.env` committed to Git).

---

## 4. Network & CORS Hardening

- **CORS:** `ai-engine/stt_service/config.py` (`parse_cors_origins`) strips `*` and defaults to `http://localhost:5173`, `http://127.0.0.1:5173`, `https://myflova.vercel.app`. Since `ca-flova-stt` is called server-to-server from Supabase Edge Function `process-voice`, restrict `FLOVA_STT_CORS_ORIGINS=""` in production Azure deployment if browser clients never call it directly.
- **Ingress:** Start with HTTPS-only external ingress (`--ingress external`, TLS terminated by Azure Container Apps) protected by `X-FLOVA-STT-KEY` + rate limiting, because Supabase Edge Functions egress from dynamic IPs.

---

## 5. Audio Privacy & Logging

- **No Audio/Transcript Persistence:** Never log raw audio bytes, base64 payloads, or financial transcripts to `law-flova-v2` Log Analytics. Log only request status, language code, latency (`duration_ms`), and error codes.
- **Retention:** Cap `law-flova-v2` retention at 30 days.
