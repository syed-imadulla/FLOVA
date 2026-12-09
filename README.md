<p align="center">
  <img src="docs/assets/flova-icon.png" width="120" alt="FLOVA" style="border-radius: 28px;">
</p>

<h1 align="center">FLOVA</h1>

<p align="center"><strong>Every rupee has a story. FLOVA remembers.</strong></p>

<p align="center">
  A voice-first, deterministic money companion for irregular earners, gig workers and independent tradespeople across India.
</p>

<p align="center">
  <a href="https://myflova.vercel.app"><img src="https://img.shields.io/badge/Website-myflova.vercel.app-0B5D4F.svg?style=flat" alt="Website"></a>
  <a href="https://github.com/syed-imadulla/FLOVA/releases/latest"><img src="https://img.shields.io/badge/Release-v2.5.0-0B5D4F.svg?style=flat" alt="Release v2.5.0"></a>
  <a href="docs/manual/FLOVA-User-Manual-v2.5.0.pdf"><img src="https://img.shields.io/badge/User_Manual-PDF-F2B32B.svg?style=flat" alt="User Manual"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-0B5D4F.svg?style=flat" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/TypeScript-5.6-3178C6.svg?logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/React-18.3-61DAFB.svg?logo=react&logoColor=black" alt="React">
  <img src="https://img.shields.io/badge/Capacitor-8.6-119EFF.svg?logo=capacitor&logoColor=white" alt="Capacitor">
  <img src="https://img.shields.io/badge/Supabase-PostgreSQL-3ECF8E.svg?logo=supabase&logoColor=white" alt="Supabase">
</p>

<p align="center">
  <a href="#the-problem">Problem</a> •
  <a href="#how-flova-works">How it works</a> •
  <a href="#core-features">Features</a> •
  <a href="#system-architecture">Architecture</a> •
  <a href="#financial-safety-principles">Safety</a> •
  <a href="#quickstart">Quickstart</a> •
  <a href="#android-installation">Install</a> •
  <a href="#testing">Testing</a> •
  <a href="#security">Security</a>
</p>

<p align="center">
  <img src="docs/screenshots/flova-screenshots.jpg" width="100%" alt="FLOVA app screenshots">
</p>

---

## Overview

FLOVA is built for people whose income changes every day: delivery partners, cab and auto drivers, mechanics, electricians, vendors, tailors, freelancers and small business owners. Instead of monthly budgets, it anchors money on **cash runway** (how long your money lasts) and **deterministic ledger maths**.

Its founding rule is **AI suggests, user confirms**. AI transcribes multilingual voice and reads receipts, but every calculation, state change and database write follows fixed, verifiable rules.

## The Problem

Most money apps assume a fixed monthly salary. For India's millions of gig workers and irregular earners:

1. **Unpredictable inflow timing:** money arrives as daily cash, weekly platform payouts or invoices paid weeks later.
2. **Custodial money mixing:** delivery partners carry cash on delivery (COD) for platforms. Mixed into a wallet or UPI balance, ordinary apps count customer cash as personal money.
3. **Runway blindness:** when weekly earnings swing between ₹2,500 and ₹9,000, category budgets don't help. The real question is *"Will my cash last until my next payout, and can I spend this today?"*

## How FLOVA Works

```
  Voice note (Groq Whisper)        Receipt / UPI screenshot (vision OCR)
            │                                   │
            └────────────────┬──────────────────┘
                             ▼
              Structured candidate extraction
                             ▼
              AI suggests ──► user reviews and confirms
                             ▼
              Integer-paise financial engine (deterministic)
                             ▼
              Safe to spend today · day-by-day cash runway
```

1. **Natural input:** speak in English, Hindi, Kannada, Tamil or Telugu, type, or snap a receipt or UPI screen.
2. **Structured proposal:** FLOVA extracts amount, category, date and ownership (`mine` vs `not_mine`) as a draft.
3. **User confirmation:** nothing enters the ledger until the user says *yes*.
4. **Runway simulation:** the engine separates custodial cash, reserves an adaptive buffer and projects how long money lasts.

## Core Features

| Feature | What it does |
|---|---|
| **Cash runway intelligence** | 30-day day-by-day projection, an adaptive safety buffer of 3–21 days based on income variability, and warnings before a shortfall. |
| **Custodial cash isolation** | COD and other third-party money (`not_mine`) never counts as spendable. |
| **Balance check-ins** | Separate cash and bank counts reconcile the ledger with reality, without destructive overwrites. |
| **Payouts & invoices** | Expected payouts aren't counted until received; invoices support partial payments and overdue states. |
| **Multilingual voice** | *"Tell me your day"* captures a whole day at once (up to 90 s). Bills by voice, follow-up questions, *"Reply in Kannada"*, and confirm or discard in any Indian script. |
| **Ask FLOVA** | *"How did my day go?"*, *"Can I afford this?"*: plain-language answers grounded in real numbers. |
| **Any work, in your own words** | Onboarding accepts any work description and maps it to the nearest work type (`understand-work`). |
| **Smart capture** | Receipt line items with arithmetic checks; UPI status and UTR extraction with duplicate rejection; share-to-FLOVA. |
| **WISH savings pots** | Purpose-based goals (fees, festival, emergency) with daily set-aside guidance. |
| **Bills, udhaar & groups** | Repeating bills and EMIs, personal lending and borrowing, group splits, CSV bank statement import. |
| **Reminders** *(v2.5.0)* | Bills, evening check-in, low money and udhaar, set on the phone only, private on the lock screen, quiet hours 22:00–07:00. |
| **Your data** | Download everything or delete your account (DPDP Act 2023 rights). |

New to the app? Read the **[User Manual (PDF)](docs/manual/FLOVA-User-Manual-v2.5.0.pdf)**.

## Visual Identity

<p align="center"><img src="docs/assets/flova-logo.svg" width="260" alt="FLOVA logo"></p>

Warm and utilitarian, with high contrast for outdoor use in Indian sunlight: emerald `#0B5D4F`, haldi yellow `#F2B32B`, cream `#FBF6EC`, Baloo 2 and Hind type, and tactile cards.

## System Architecture

```
 Android app (in.flova.app)                  Website (Vercel): landing page + APK download
   Capacitor 8 · React 18 · TypeScript · Tailwind
   ├─ Financial engine on device (integer paise, runway simulation)
   ├─ Local reminders (@capacitor/local-notifications)
   └─ Supabase Auth (native Google sign-in, email)
                 │  HTTPS
                 ▼
 Supabase (ap-south-1, Mumbai)
   ├─ PostgreSQL 17 with Row Level Security on every table
   ├─ Storage (receipts) · Auth
   └─ Edge Functions (Deno, rate-limited):
        process-voice · ask-flova · extract-receipt · understand-work · speak-tts
                 │
                 ▼
 AI providers: Groq (Whisper STT, chat and vision models chosen from the live list) · Sarvam (Indian-language voice)
```

| Layer | Technology |
|---|---|
| Mobile runtime | Capacitor 8.6, Android SDK 36, min Android 7.0 |
| Frontend | React 18.3, TypeScript 5.6, Vite 6, Tailwind CSS 3.4 |
| Auth | Supabase Auth, Android Credential Manager (Google) |
| Database | Supabase PostgreSQL 17, RLS, triggers for limits and payouts |
| Edge compute | Supabase Edge Functions (Deno) with per-user rate limits |
| AI | Groq (Whisper large-v3 turbo, gpt-oss / Qwen), Sarvam Bulbul TTS |
| Hosting | Vercel (website, APK download, Android App Links) |

## Repository Structure

```
FLOVA/
├── frontend/          React app, Android project (android/), landing site
│   └── src/
│       ├── engine/        deterministic integer-paise financial engine
│       ├── notifications/ local reminder planner and scheduler
│       ├── screens/       app screens
│       └── services/      data, voice, OCR, auth, privacy
├── backend/           Supabase migrations, Edge Functions, DB and rate-limit tests
├── ai-engine/         IndicConformer STT service (planned) and udaan engine, pytest
├── docs/              architecture, security, deployment, user manual, screenshots
└── CHANGELOG.md       release history
```

## Financial Safety Principles

1. **Integer paise maths:** every amount is stored and computed in whole paise (₹1 = 100 paise). No floats in calculations.
2. **AI never writes directly:** extractors produce drafts; the database changes only after user confirmation, with stable candidate IDs and idempotent saves.
3. **Custodial isolation:** third-party money (`ownership: 'not_mine'`) is kept apart from personal balances.
4. **Row Level Security:** every table enforces `auth.uid() = user_id`; no one can read another user's ledger.
5. **Hard limits:** ₹10,00,000 per entry and per India calendar day, enforced by database triggers with row locks.

## Quickstart

Requirements: Node.js 20+, Python 3.10+, Android SDK (for APK builds).

```bash
git clone https://github.com/syed-imadulla/FLOVA.git
cd FLOVA/frontend && npm install && cp .env.example .env.local
```

Set in `frontend/.env.local`:

```ini
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
VITE_GOOGLE_WEB_CLIENT_ID=your-google-web-client-id.apps.googleusercontent.com
```

Server keys (Groq, Sarvam, service role) live only in Supabase secrets, never in the client.

```bash
make dev     # frontend :5173, STT service :8001 and a public tunnel (TUNNEL=0 to skip)
make build   # production build
```

## Android Installation

FLOVA is distributed as a signed APK (about 6 MB) from the website and [GitHub Releases](https://github.com/syed-imadulla/FLOVA/releases), where every older version stays available. It is not on Google Play.

1. Download from **[myflova.vercel.app](https://myflova.vercel.app)** or the [latest release](https://github.com/syed-imadulla/FLOVA/releases/latest) (`in.flova.app`, v2.5.0, versionCode 11, Android 7.0+).
2. Allow **Install unknown apps** for your browser, then tap **Install** (or **Update**; your data stays).
3. Open FLOVA, accept the 18+ / Terms box and sign up with Google or email.

<details>
<summary><b>Verify the signing certificate</b></summary>

```bash
apksigner verify --verbose --print-certs FLOVA-v2.5.0-android.apk
```

- **APK SHA-256:** `13c6a90c4013e62ae3e9275f422d924c43f442181daf24a9e868fd2ecdd12626`
- **Certificate SHA-256:** `3E:2E:D1:B3:24:A8:A9:B3:0E:8A:07:E0:F5:52:D3:C0:6B:E8:9F:A9:4E:4B:C7:E0:A4:1D:F8:23:52:DA:34:D6`
- **Certificate SHA-1:** `32:D2:5D:C8:86:6E:26:C5:0F:12:13:6A:25:16:53:C0:35:A5:B3:4E`

Every release is signed with the same permanent RSA 4096-bit key; updates install over an existing copy only when the certificate matches.
</details>

## Testing

```bash
make test    # everything below
```

| Suite | Command | Checks |
|---|---|---|
| Frontend services, UI, voice, engine | `make test-frontend` | 564 |
| Database schema, RLS, triggers, privacy | `cd backend && npm run test:db` | 199 |
| Rate limiting & edge hardening | `npm run test:rate-limit` · `npm run test:deno` | 84 + 20 |
| Demo seeding & isolation | `npm run test:seed` | 17 |
| Python STT & engine | `make test-stt` | 36 |

CI runs all suites plus Android debug and release builds on every push.

## Deployment

- **Website:** Vercel, auto-deployed from `main` ([myflova.vercel.app](https://myflova.vercel.app)). Landing page and APK download only; the app itself runs on Android.
- **App Links:** `https://myflova.vercel.app/.well-known/assetlinks.json`
- **Backend:** Supabase PostgreSQL and Edge Functions in Mumbai (`ap-south-1`).

Details: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Security

- OAuth 2.0 / OIDC through Google Credential Manager and Supabase Auth.
- Row Level Security on all user data; append-only audit log.
- Fail-closed, per-user rate limits on every AI function (HTTP 429 before any model call).
- No secrets in the repository or the APK; no SMS access, no ads, no ad tracking.

Report vulnerabilities privately to the maintainer. See [docs/SECURITY.md](docs/SECURITY.md).

## Contributing

1. Fork and branch from `dev` (`git checkout -b feature/your-change`).
2. Use conventional commits (`feat:`, `fix:`, `docs:`, `test:`).
3. Run `make test` before opening a pull request against `dev`.

See [CONTRIBUTING.md](CONTRIBUTING.md) and [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE) · [Website](https://myflova.vercel.app) · [Releases](https://github.com/syed-imadulla/FLOVA/releases) · [User Manual](docs/manual/FLOVA-User-Manual-v2.5.0.pdf) · [Issues](https://github.com/syed-imadulla/FLOVA/issues)
