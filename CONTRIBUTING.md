# Contributing to FLOVA

Welcome to **FLOVA**! Thank you for your interest in helping build a voice-first, privacy-respecting money companion for gig workers and self-employed earners around the world.

Whether you are a student making your first open-source contribution, a frontend or mobile developer, a backend/database engineer, an AI/speech specialist, a QA tester, or a technical writer, you are welcome here.

Please read our [Code of Conduct](CODE_OF_CONDUCT.md) and [Security Policy](SECURITY.md) before contributing.

---

## Contributor Journey

```text
FIRST-TIME CONTRIBUTOR
  → Read README.md
  → Read CODE_OF_CONDUCT.md
  → Read CONTRIBUTING.md
  → Explore "good first issue" issues
  → Fork FLOVA
  → Submit Pull Request against `dev`
  → Receive Maintainer Review
  → Get Merged
```

> **Important rule for substantial changes:** If you plan to introduce a new feature, refactor architecture, modify database schemas (`backend/supabase/migrations/`), or change shared contracts (`frontend/src/types/contracts.ts`), please open an issue to discuss it with the maintainers **before** writing code.

---

## Ways You Can Contribute

You do not need to know every part of the stack to help FLOVA:

- **Frontend development:** React 18, TypeScript, Vite, Tailwind CSS (`frontend/src/`)
- **Backend & database:** Supabase PostgreSQL migrations, Row Level Security (RLS), and Deno Edge Functions (`backend/`)
- **AI integrations:** Groq Whisper STT, LLM intent extraction, receipt OCR, and Sarvam TTS (`backend/supabase/functions/`)
- **Speech processing:** Python, FastAPI, IndicConformer, and ONNX (`ai-engine/stt_service/`)
- **Mobile development:** Capacitor 8 & Android (`frontend/android/`)
- **Database & performance optimization:** Query tuning, PGlite tests, and financial engine efficiency
- **UI/UX & accessibility:** High-contrast outdoor readability, keyboard/screen-reader support, and multilingual flows
- **Testing & QA:** Unit tests, RLS isolation checks, and synthetic edge-case scenarios
- **Documentation:** Guides, architecture notes, and clarifying setup steps
- **Bug fixes:** Reproducing and fixing reported issues

### Guidance by Experience Level

- **Students & First-Time Contributors:** Start with issues labeled `good first issue` or `documentation`. Focus on small, self-contained changes (UI polish, unit tests, docs) to learn the workflow.
- **Intermediate Contributors:** Pick up `bug` or `help wanted` issues in a single layer (for example, `frontend/src/engine/`, `backend/scripts/`, or `ai-engine/udaan_engine/`).
- **Experienced Developers:** Help with RLS hardening, Edge Function performance, Python STT optimization, Capacitor Android integration, or architectural discussions in `enhancement` issues.

---

## Prerequisites

To develop and run FLOVA locally, install:

- **Git**
- **Node.js 20+** (CI uses Node 22) and **npm 10+**
- **Python 3.10+** (CI uses Python 3.11) for `ai-engine/` and `scripts/dev-runner.py`
- **Make** (optional, for root `Makefile` shortcuts)
- **Deno v2** (optional, required only for `npm run test:deno` in `backend/`)
- **Java 21 & Android SDK** (optional, required only for Android APK builds in `frontend/android/`)

> **No production access required:** You do **not** need access to FLOVA's production Supabase project, Vercel deployment, Groq API keys, or Android signing keys to contribute. Database tests run locally using PGlite (PostgreSQL in WebAssembly), and AI/Edge Function tests use mocks.

---

## Step-by-Step Guide for First-Time Contributors

### 1. Fork the repository
Click **Fork** on [github.com/syed-imadulla/FLOVA](https://github.com/syed-imadulla/FLOVA) to create a copy under your GitHub account.

### 2. Clone your fork
```bash
git clone https://github.com/<your-username>/FLOVA.git
cd FLOVA
git remote add upstream https://github.com/syed-imadulla/FLOVA.git
```

### 3. Create a feature branch
All active development targets the `dev` branch (`main` is reserved for releases).
```bash
git checkout dev
git pull upstream dev
git checkout -b feature/your-short-topic
```

### 4. Install dependencies
From the repository root, install the components you need:

```bash
# Install everything (frontend, backend test deps, Python STT venv)
make install
```

Or install individual parts manually:
```bash
# Frontend
cd frontend && npm install && cd ..

# Backend (PGlite & Supabase test tools)
cd backend && npm install && cd ..

# Python AI Engine & STT service
python3 -m venv ai-engine/.venv
ai-engine/.venv/bin/pip install -e "ai-engine/[test]"
ai-engine/.venv/bin/pip install -r ai-engine/stt_service/requirements.txt
```

### 5. Configure local environment variables
Copy the example files and use placeholder or **your own** throwaway dev credentials. **Never commit `.env` or `.env.local` files.**

```bash
cp frontend/.env.example frontend/.env.local
cp backend/.env.example backend/.env.local
cp backend/supabase/.env.example backend/supabase/.env.local
```

> **Security Rule:** Variables prefixed with `VITE_` are bundled into the client app and visible to users. Never place `SUPABASE_SERVICE_ROLE_KEY`, `GROQ_API_KEY`, database passwords, or private tokens in `frontend/.env.local` or any `VITE_*` variable.

### 6. Start local development
```bash
# Start frontend only (http://localhost:5173)
make frontend

# Or start frontend + Python STT service (:8001) without a public tunnel
TUNNEL=0 make dev
```

For the Python STT service standalone:
```bash
make stt
```

### 7. Make your changes
Follow FLOVA's core engineering and financial safety standards:
- **Money in integer paise:** All monetary calculations in the app must use whole paise (`₹1 = 100 paise`) via `frontend/src/lib/money.ts`. Never use floating-point math for money.
- **AI suggests, user confirms:** AI integrations must return draft proposals only; transactions are saved only after explicit user confirmation.
- **Custodial isolation:** Third-party money (`ownership: 'not_mine'`) must never be counted in personal spendable balances.
- **Row Level Security:** Every user-owned table in `backend/supabase/migrations/` must enforce `auth.uid() = user_id`.
- **No real user data:** Never use real speech recordings, receipts, or personal financial data in tests, fixtures, or screenshots. Use synthetic or anonymized data only.
- **Contracts:** Keep `frontend/src/types/contracts.ts` aligned with `docs/CONTRACT.md` and database schemas.

*(Optional)* If you use [Graphify](https://github.com/Graphify-Labs/graphify) locally, run `graphify update .` before committing if you modified code structure.

### 8. Run tests, type checks, and security scans
Verify your changes locally before pushing:

```bash
# Run all suites (frontend, backend, Python AI/STT)
make test

# Or run individual suites:
make lint                                   # Frontend TypeScript check (tsc -b)
make build                                  # Production bundle (tsc -b && vite build)
make test-frontend                          # Frontend unit & financial engine tests
cd backend && npm run test:db               # Migrations & RLS isolation in local PGlite
cd backend && npm run test:rate-limit       # Edge Function rate-limit & auth tests
cd backend && npm run test:deno             # Deno Edge Function tests (requires Deno)
make test-stt                               # Python pytest suite (ai-engine/tests)
node scripts/ci-security-scan.mjs           # Secret & lockfile integrity scanner
```

### 9. Commit your changes
Use clear [Conventional Commits](https://www.conventionalcommits.org/):
- `feat:` — a new feature (`feat(runway): handle weekly bill alignment`)
- `fix:` — a bug fix (`fix(voice): avoid inventing missing amount`)
- `docs:` — documentation changes
- `test:` — adding or updating tests
- `refactor:` — code restructuring without behavior change
- `chore:` — maintenance, dependencies, or CI updates

```bash
git add <files>
git commit -m "feat(frontend): explain safe-to-spend buffer breakdown"
```

### 10. Push and open a Pull Request
```bash
git push origin feature/your-short-topic
```
Open a Pull Request on GitHub targeting **`dev`** (not `main`), fill out the Pull Request template completely, and link the related issue.

---

## Branch Naming Conventions

- `feature/<short-description>` — new features or enhancements
- `fix/<short-description>` — bug fixes
- `docs/<short-description>` — documentation updates
- `test/<short-description>` — test additions or fixes
- `chore/<short-description>` — maintenance or dependency updates

---

## Pull Request & Code Review Process

1. **Automated CI checks** run on every PR (`ci-security-scan.mjs`, `npm audit`, `pip-audit`, PGlite DB/RLS tests, Deno Edge Function checks, frontend tests & build, Python `pytest`, and Android debug/unsigned release builds).
2. **Maintainer review** is required before any PR is merged.
3. **Security & supply-chain review:** PRs that modify `package-lock.json`, `deno.lock`, `.github/workflows/`, `backend/supabase/migrations/`, or AI prompts receive extra scrutiny.
4. **Constructive feedback:** Reviewers may request changes to improve correctness, security, or simplicity. Small, focused PRs are reviewed and merged fastest.
5. **No guarantee of acceptance:** Maintainers evaluate PRs based on project fit, maintainability, and security. Opening an issue first helps avoid wasted effort.

---

## Community Management & Issue Labels

Issues are organized using these standard GitHub labels:

| Label | Meaning |
|---|---|
| `good first issue` | Beginner-friendly, well-scoped task ideal for new contributors |
| `help wanted` | Maintainers welcome community help on this task |
| `bug` | Confirmed defect or unexpected behavior |
| `enhancement` | Improvement to an existing feature |
| `feature request` | Proposal for a new capability (requires maintainer discussion) |
| `documentation` | Improvements or additions to docs |
| `security` | Security hardening or non-sensitive security improvements *(never post vulnerabilities publicly)* |

**Issue Assignment:** Comment on an issue if you would like to work on it. Maintainers assign issues when a clear plan is agreed upon, and may unassign stale issues so others can pick them up.

---

## Governance & Collaboration

FLOVA is a **maintainer-led open-source project**:

- **Founder & Primary Maintainer:** Syed Imadulla (`@syed-imadulla`)
- **Decision Making:** Technical architecture, security policies, roadmap priorities, and release decisions (`dev` → `main` merges, tagged releases, signed Android APKs) are made by the project maintainer with community input via GitHub Issues and Discussions.
- **Disagreements:** Resolved through respectful, evidence-based technical discussion in GitHub Issues/PRs. When consensus is not reached, the primary maintainer makes the final decision.
- **Access & Credentials:** Repository administration, production Supabase/Vercel access, and Android signing keys are strictly restricted to maintainers. Contributors collaborate exclusively through forks and pull requests.
- **Becoming a Maintainer:** Consistent, high-quality contributors who demonstrate strong technical judgment, security awareness, and alignment with our Code of Conduct may be invited by the primary maintainer to take on review or area-maintainer responsibilities.
- **Recognition:** Contributors are recognized in release notes (`CHANGELOG.md`) and GitHub's contributor history.

---

## Troubleshooting

- **`make test-backend` or `test:db` fails:** Ensure `cd backend && npm install` completed and you are using Node.js 20+. PGlite runs in-memory and needs no external Postgres server.
- **Frontend build fails on missing env vars:** Verify `frontend/.env.local` exists (copied from `frontend/.env.example`) with valid placeholder or local values.
- **Python `pytest` cannot find `udaan_engine` or `stt_service`:** Run with `PYTHONPATH=ai-engine` from the repo root, or use `make test-stt`.
- **Android build issues:** Android builds require Java 21 and the Android SDK. You can still contribute to frontend, backend, or Python without setting up Android locally.

---

## Reporting Bugs & Suggesting Features

- **Bugs:** Open an issue using the [Bug Report](.github/ISSUE_TEMPLATE/bug_report.yml) template. Include synthetic reproduction steps and never attach real user financial data or logs containing secrets.
- **Features:** Open an issue using the [Feature Request](.github/ISSUE_TEMPLATE/feature_request.yml) template to discuss the idea before implementing.
- **Security issues:** Never open a public issue. Follow [SECURITY.md](SECURITY.md).
