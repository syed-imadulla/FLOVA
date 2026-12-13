# Security Policy

FLOVA handles personal financial records, voice recordings, and receipt data. Security and user privacy are foundational to the project.

For technical details on FLOVA's Row Level Security (RLS), Edge Function JWT validation, and password-recovery protections, see [docs/SECURITY.md](docs/SECURITY.md).

## Reporting a Vulnerability

**Please do NOT report security vulnerabilities through public GitHub issues, pull requests, or discussions.**

If you discover a security vulnerability in FLOVA, report it privately using **GitHub Private Vulnerability Reporting**:

1. Go to the [FLOVA Security Advisories](https://github.com/syed-imadulla/FLOVA/security/advisories) page.
2. Click **Report a vulnerability** to open a private advisory directly with the maintainers.

If GitHub Private Vulnerability Reporting is unavailable, contact the project maintainer (`@syed-imadulla`) privately on GitHub to arrange a secure channel before sharing details.

Please include as much of the following as possible:

- A clear description of the vulnerability and its potential impact.
- Steps to reproduce the issue or a minimal proof-of-concept using synthetic data only.
- Affected files, endpoints, Edge Functions, or database migrations.
- Any suggested remediation, if known.

### What to Expect

- We aim to acknowledge receipt within **72 hours**.
- We will investigate, validate the issue, and work on a fix before any public disclosure.
- Once a fix is released, we will credit the reporter (unless anonymity is requested).

---

## Security Standards for Contributors

All contributions to FLOVA must follow these non-negotiable security rules:

### 1. API Keys, Secrets, and Credentials
- **Never commit `.env` files**, keystores (`*.jks`, `*.keystore`), signing properties, or service account files.
- Use `.env.example`, `frontend/.env.example`, `backend/.env.example`, and `backend/supabase/.env.example` as templates with placeholder values only.
- **Never expose server-side secrets** (`SUPABASE_SERVICE_ROLE_KEY`, `GROQ_API_KEY`, `FLOVA_STT_INTERNAL_KEY`, `HF_TOKEN`, database passwords, or Android signing keys) in `frontend/src/`, `VITE_*` variables, client bundles, or logs.

### 2. Database & Supabase Row Level Security (RLS)
- Every user-owned table must enforce RLS with `auth.uid() = user_id` and explicit role grants.
- Ordinary contributors must use local/isolated environments (`npm run test:db` uses local PGlite WASM) and never require production database access.
- All changes to `backend/supabase/migrations/` and RLS policies require strict maintainer review before merging.

### 3. Authentication & Authorization
- All Edge Functions (`process-voice`, `extract-receipt`, `ask-flova`, `understand-work`, `speak-tts`) must validate the caller's JWT via `supabase.auth.getUser(token)` and enforce fail-closed per-user rate limits.
- Redirect URLs for auth and password recovery must be validated against an explicit allowlist.

### 4. User Data & AI Privacy
- **Never use real user data** (speech recordings, financial ledgers, receipts, or PII) when testing or submitting bug reports/PRs. Use synthetic or anonymized data only.
- Do not log user financial entries, transcripts, or personal identifiers to stdout or third-party telemetry.
- New AI integrations or prompt changes are reviewed for data minimization, injection resistance, and cost/rate-limit safety.

### 5. Dependency & Supply-Chain Security
- Lockfile changes (`package-lock.json`, `deno.lock`) and new dependencies are reviewed carefully in every PR.
- Automated checks (`node scripts/ci-security-scan.mjs`, `npm audit`, `pip-audit`) run in CI on every push and pull request.
