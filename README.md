<p align="center">
  <img src="docs/assets/flova-icon.png" width="112" alt="FLOVA">
</p>

<h1 align="center">FLOVA</h1>

<p align="center"><strong>Every rupee has a story. FLOVA remembers.</strong></p>

<p align="center">
  A voice-first money companion for people whose income changes every day:<br>
  delivery partners, drivers, mechanics, vendors, tailors and every kind of gig work.
</p>

<p align="center">
  <a href="https://myflova.vercel.app"><img src="https://img.shields.io/badge/Download-myflova.vercel.app-0B5D4F.svg?style=flat" alt="Download"></a>
  <a href="https://github.com/syed-imadulla/FLOVA/releases/latest"><img src="https://img.shields.io/badge/Release-v2.5.0-0B5D4F.svg?style=flat" alt="Release v2.5.0"></a>
  <a href="docs/manual/FLOVA-User-Manual-v2.5.0.pdf"><img src="https://img.shields.io/badge/User_Manual-PDF-F2B32B.svg?style=flat" alt="User Manual"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-0B5D4F.svg?style=flat" alt="MIT License"></a>
</p>

<p align="center">
  <img src="docs/manual/img/hero-tell-me-your-day.png" width="180" alt="Tell me your day">
  <img src="docs/manual/img/hero-safe-to-spend.png" width="180" alt="Safe to spend today">
  <img src="docs/manual/img/hero-bills-by-voice.png" width="180" alt="Bills by voice">
  <img src="docs/manual/img/hero-cash-check-in.png" width="180" alt="Cash count">
</p>

---

## Why FLOVA

A bank app shows a balance. A notebook shows where money went. Neither answers the question a gig worker asks every day:

> **"Can I spend this today and still pay rent, fuel and what I owe?"**

FLOVA answers it. Speak your day in your language, and it shows what is **safe to spend today** and **how many days your money lasts**, after keeping aside bills, daily costs, your emergency money and cash that belongs to customers.

## Features

| | |
|---|---|
| 🎙️ **Speak, don't type** | Say *"Earned 1200 Swiggy, petrol 200, lunch 80"* in English, Hindi, Kannada, Tamil or Telugu. FLOVA writes the entries; you confirm. |
| 💰 **Safe to spend & runway** | Today's safe amount and the first day money may run short, calculated in exact integer paise. |
| 🧾 **Customer money kept apart** | Cash on delivery and money held for others is never counted as yours. |
| 📅 **Bills, coming money, udhaar** | Repeating bills, expected payouts (not counted until received) and who owes whom. |
| 🔔 **Reminders** *(new in 2.5.0)* | Bills, evening check-in, low money and udhaar, set on the phone only, private on the lock screen. |
| 🧑‍🔧 **Any work** | Describe your work in your own words; FLOVA understands it and adapts. |
| 📷 **More tools** | Bill photo (OCR), bank statement import, savings wishes, invoices, group splits, Ask FLOVA. |
| 🔒 **Private** | No bank login, no SMS reading, no ads. Download or delete all your data any time. |

**Read the [User Manual (PDF)](docs/manual/FLOVA-User-Manual-v2.5.0.pdf)** for a full guide.

## Install

1. On your Android phone (7.0+), open **[myflova.vercel.app](https://myflova.vercel.app)** and tap **Download for Android** (~6 MB).
2. Allow *Install unknown apps* if asked, then tap **Install**. Updates install over the old version and keep your data.
3. Every version: **[GitHub Releases](https://github.com/syed-imadulla/FLOVA/releases)**.

<details>
<summary>Verify the APK</summary>

```bash
apksigner verify --print-certs FLOVA-v2.5.0-android.apk
```

- APK SHA-256: `13c6a90c4013e62ae3e9275f422d924c43f442181daf24a9e868fd2ecdd12626`
- Signing certificate SHA-256: `3E:2E:D1:B3:24:A8:A9:B3:0E:8A:07:E0:F5:52:D3:C0:6B:E8:9F:A9:4E:4B:C7:E0:A4:1D:F8:23:52:DA:34:D6`

Updates only install over an existing copy when they carry this same certificate.
</details>

## Principles

1. **AI suggests, you confirm.** Voice, photo and text extraction create reviewable drafts; nothing is saved without confirmation.
2. **Deterministic money maths.** Balances, safe-to-spend and runway are computed in TypeScript with integer paise. LLMs never do authoritative arithmetic.
3. **Money stays separated.** Personal money, custodial money (`not_mine`) and expected payouts are kept apart everywhere.
4. **Safe by default.** Row-level security per user, idempotent saves, and limits of ₹10,00,000 per entry and per day.

## How it's built

```
Android app (Capacitor 8, React 18, TypeScript, Tailwind)
   │  money engine runs on the phone (frontend/src/engine)
   ▼
Supabase: PostgreSQL + RLS, Auth, Storage
   │  Edge Functions (Deno): process-voice · ask-flova · extract-receipt · understand-work · speak-tts
   ▼
AI: Groq (Whisper speech-to-text, chat and vision models) · Sarvam (Indian-language voice)

Website (Vercel): landing page + APK download only
```

| Folder | What's inside |
|---|---|
| `frontend/` | React app, money engine (`src/engine`), Android project (`android/`), landing site |
| `backend/` | Supabase migrations, Edge Functions, database and rate-limit tests |
| `ai-engine/` | IndicConformer speech service (planned) and its tests |
| `docs/` | Architecture, security, deployment notes and the [user manual](docs/manual/) |

## Develop

Requirements: Node.js 20+, Python 3.10+, Android SDK (for APK builds).

```bash
git clone https://github.com/syed-imadulla/FLOVA.git
cd FLOVA/frontend && npm install && cp .env.example .env.local
```

Set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and `VITE_GOOGLE_WEB_CLIENT_ID` in `frontend/.env.local`. Server keys (Groq, Sarvam, service role) live only in Supabase secrets, never in the client.

```bash
make dev     # frontend on :5173 (+ STT service and a public tunnel; TUNNEL=0 to skip)
make test    # frontend, engine, database, seed and Python tests
make build   # production build
```

Work happens on `dev`; releases are merged into `main` (`--no-ff`), which deploys the website. See [CONTRIBUTING.md](CONTRIBUTING.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/SECURITY.md](docs/SECURITY.md) and [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE) · Report problems at [GitHub Issues](https://github.com/syed-imadulla/FLOVA/issues) (please don't post personal or account details).
