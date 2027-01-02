<p align="center">
  <img src="docs/assets/flova-icon.png" width="120" alt="Flova">
</p>

<h1 align="center">Flova</h1>

<p align="center"><b>Every rupee has a story. Flova remembers.</b></p>

<p align="center">
  The voice-first money companion for gig workers and everyone whose income changes every day:<br>
  mechanics, plumbers, electricians, tailors, drivers, vendors, freelancers and more.<br>
  Speak your day in your language. Flova tells you what is <b>safe to spend today</b> and <b>how long your money will last</b>.
</p>

<p align="center">
  <a href="https://myflova.vercel.app"><img src="https://img.shields.io/badge/Download-myflova.vercel.app-0B5D4F.svg?style=flat" alt="Download"></a>
  <a href="https://github.com/syed-imadulla/FLOVA/releases/latest"><img src="https://img.shields.io/badge/Release-v2.12.1-0B5D4F.svg?style=flat" alt="Release v2.12.1"></a>
  <a href="docs/manual/FLOVA-User-Manual-v2.12.1.pdf"><img src="https://img.shields.io/badge/User_Manual-PDF-F2B32B.svg?style=flat" alt="User Manual"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-0B5D4F.svg?style=flat" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/TypeScript-5.6-3178C6.svg?logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/React-18.3-61DAFB.svg?logo=react&logoColor=black" alt="React">
  <img src="https://img.shields.io/badge/Capacitor-8.6-119EFF.svg?logo=capacitor&logoColor=white" alt="Capacitor">
  <img src="https://img.shields.io/badge/Supabase-PostgreSQL-3ECF8E.svg?logo=supabase&logoColor=white" alt="Supabase">
</p>

<p align="center">
  <a href="#the-problem">Problem</a> •
  <a href="#the-solution">Solution</a> •
  <a href="#how-flova-works">How it works</a> •
  <a href="#core-features">Features</a> •
  <a href="#system-architecture">Architecture</a> •
  <a href="#quickstart">Quickstart</a> •
  <a href="#android-installation">Install</a> •
  <a href="#testing">Testing</a> •
  <a href="#license">License</a>
</p>

<p align="center">
  <img src="docs/screenshots/flova-01-safe-to-spend.jpg" width="24%" alt="Earn different every day? Know what's safe to spend today">
  <img src="docs/screenshots/flova-02-speak-your-day.jpg" width="24%" alt="No time to write it down? Just speak your day">
  <img src="docs/screenshots/flova-03-you-confirm.jpg" width="24%" alt="Worried AI gets it wrong? Nothing saved until you confirm">
  <img src="docs/screenshots/flova-07-customer-money.jpg" width="24%" alt="Holding a customer's money? It is never counted as yours">
</p>
<p align="center">
  <img src="docs/screenshots/flova-04-ask-flova.jpg" width="24%" alt="Money confusing? Ask in your own words">
  <img src="docs/screenshots/flova-05-insights.jpg" width="24%" alt="Where did it all go? See every rupee, week by week">
  <img src="docs/screenshots/flova-06-bills.jpg" width="24%" alt="Rent day always a shock? Bills and EMI seen in advance">
  <img src="docs/screenshots/flova-08-reminders.jpg" width="24%" alt="Forget to log or pay? Private reminders on your phone">
</p>

---

## The Problem

Meet **Ravi**, an electrician and AC mechanic in Bengaluru. On Sunday he earns ₹1,580 from three jobs, on Monday ₹760 from one. A customer has paid him ₹2,000 in advance for parts, a housing society pays his contract once a month, rent is due on the 12th and the bike EMI on the 15th. At 9 pm, with ₹2,400 in his pocket, he has one question:

> **"Can I spend this today and still pay rent, fuel and what I owe?"**

No app answers it. India has about **7.7 million gig and platform workers, expected to reach 23.5 million by 2029–30** (NITI Aayog, 2022), and millions more mechanics, plumbers, electricians, tailors, vendors and freelancers work for themselves with the same uneven income.

| What breaks today | What it costs the worker |
|---|---|
| **Money apps assume a monthly salary.** Budgets reset on the 1st; income arrives daily, weekly or whenever a client pays. | A budget means nothing when one week brings ₹2,500 and the next ₹9,000. |
| **Customer money looks like your money.** A customer's advance for parts, cash collected for a company (like cash on delivery) and money held for others sit in the same wallet and UPI account. | It gets spent by mistake and has to be paid back from tomorrow's earnings. |
| **Nobody shows the runway.** Banks show a balance, notebooks show the past. | Rent and EMI days arrive as a shock; people borrow at high interest to cover the gap. |
| **Typing and forms are a barrier.** Most apps are English-first and form-heavy. | Workers stop tracking after a few days, so the numbers are never right. |

## The Solution

Flova replaces the monthly budget with one daily answer: **what is safe to spend today**, after keeping aside bills, daily costs, an emergency cushion and money that isn't yours.

| Problem | How Flova solves it |
|---|---|
| Irregular income | **Cash runway engine:** a day-by-day projection of how long money lasts, with an adaptive buffer for how uneven your income is. |
| Customer money mixed in | **`not_mine` money** is tracked separately and never counted as spendable. |
| Bills arrive as a shock | **Bills, EMIs, expected payouts and udhaar** are planned ahead and set aside before "safe to spend". |
| Typing is hard | **Speak in English, Hindi, Kannada, Tamil or Telugu:** *"Earned 1500 from a repair job, parts 400, lunch 80"* becomes three entries. |
| AI can be wrong | **AI suggests, you confirm.** Nothing is saved until you say *yes*, and all maths is deterministic. |
| Forgetting | **Private reminders** for bills, evening check-in, low money and udhaar, set on the phone only. |

## How Flova Works

```
┌────────────────────────────────────────────────────────────────────────┐
│                        Flova Interaction Model                         │
└────────────────────────────────────────────────────────────────────────┘

   Voice note / typed text              Receipt or UPI screenshot
            │                                      │
            ▼                                      ▼
 ┌──────────────────────┐              ┌──────────────────────┐
 │ Groq Whisper (STT)   │              │  Vision OCR + rules  │
 │ + intent extraction  │              │  (UTR de-duplication)│
 └──────────┬───────────┘              └──────────┬───────────┘
            └──────────────────┬───────────────────┘
                               ▼
              ┌──────────────────────────────────┐
              │  Structured candidate entries    │
              └────────────────┬─────────────────┘
                               ▼
              ┌──────────────────────────────────┐
              │ "Is this right?"  User confirms  │◄── nothing saved before this
              └────────────────┬─────────────────┘
                               ▼
              ┌──────────────────────────────────┐
              │  Integer-paise financial engine  │
              │  (deterministic, on the phone)   │
              └────────────────┬─────────────────┘
                               ▼
              ┌──────────────────────────────────┐
              │  Safe to spend today · runway    │
              │  bills · udhaar · reminders      │
              └──────────────────────────────────┘
```

1. **Natural input:** speak or type in your language, or snap a receipt or UPI screen.
2. **Structured proposal:** Flova extracts amount, category, date and whose money it is (`mine` / `not_mine`).
3. **User confirmation:** you check every entry and tap *Yes, save* (or say it).
4. **Runway simulation:** the engine separates custodial cash, reserves a buffer and projects the days ahead.

## Core Features

| Feature | What it does |
|---|---|
| 💰 **You can spend today** *(v2.9.0)* | A limit for the day (Home, Ask Flova, reminders): each spend comes off it rupee for rupee, money coming in raises it, paying a bill does not count, and going over says so ("₹37 over today's ₹56"). Worked out over the days until money usually comes: udhaar and bills due before then are kept in full; udhaar due later keeps a daily share; **bills fill up a pot** from the day they are added; plus goals and learned slow days. **Why this amount?** shows every part. 30-day projection and a warning before money runs short. |
| 👋 **A name and greeting for everyone** *(v2.12.1)* | The app is written **Flova**, like the apps people already use, and Home greets you by time of day ("Good morning") instead of a greeting from one community. |
| 🔊 **Flova's own voice** *(v2.12.0)* | Every line, questions, "Save it?" and answers, is spoken by Sarvam's natural "Shubh" voice again, as people knew it. Home opens faster, and a weak network is retried before showing an error. |
| 🗣️ **Voice that asks clearly** *(v2.11.3)* | Flova asks what money was for, home or work, and cash or UPI, out loud even when you type; says sorry and asks again when it did not catch you; saves only on "हाँ / yes". Reads डेढ़, ढाई, साढ़े, सवा and पौने amounts and English said in Hindi. Short questions are kept as audio, so they play at once. |
| 🛟 **Safe by default** *(v2.11.0)* | Undo after deleting an entry, a full backup or a spreadsheet (CSV) of your entries, private crash reports in your own account, a light buzz on taps and Flova's own listening sounds. |
| 📱 **Home screen widgets** *(v2.10.0)* | **Speak** (2×2) and **Quick actions** in 2×2, 3×2 or 4×2: one tap to speak, add, scan a receipt or open history, even when the app is closed. They follow light and dark mode. |
| 🔁 **Own-money moves** *(v2.8.0)* | Bank → cash and cash → bank are transfers, never income or spending ("ATM se 500 nikale"). Flova learns your daily costs from real entries after 14 days. |
| 🧾 **Asks before it saves** *(v2.8.2)* | A spend bigger than your counted cash or bank asks first: "my bank had more", "part cash, part bank" or "udhaar / loan". Every udhaar keeps whether it came in cash or to the bank, and "zero" is ₹0 while "don't know" stays unknown. |
| 🤝 **Udhaar done right** *(v2.8.2)* | Bills tile shows only bills; udhaar and loan kisht show on Udhaar & loans with days left. Paying back asks cash or bank, the same udhaar said twice in a day is asked about, and voice never uses an amount you did not say. |
| 🎙️ **Multilingual voice** | *"Tell me your day"* captures a whole day at once (up to 90 s); bills by voice; follow-up questions; *"Reply in Kannada"*; confirm or discard in any Indian script. |
| 💬 **Ask Flova** | *"How did my week go?"*, *"Can I afford this?"*: answers grounded in your real numbers, spoken back in your language. |
| 🧾 **Customer money kept apart** | A customer's advance, parts money, cash on delivery or anything you hold for others (`not_mine`) never inflates your balance. |
| 🪙 **Cash count** | Count cash and bank separately, by voice or by hand; Flova reconciles without rewriting history. |
| 📅 **Bills, payouts, udhaar & loans** *(v2.7.0)* | Repeating bills and EMIs, expected payouts (not counted until received), one **Udhaar & loans** screen ("I have to give" / "I will get", never netted), loans with kisht (₹ left, kisht left, interest and real yearly rate; only kisht due soon are held back), group splits, invoices. |
| 📷 **Smart capture** | Receipt line items with arithmetic checks, UPI status and UTR extraction, CSV bank statement import. |
| 🎯 **WISH savings** | Goals like school fees or a festival, with a daily set-aside amount. |
| 🛟 **Slow-week money** *(v2.6.0)* | In a good week Flova suggests keeping part of the extra; in a short week it offers that money first, instead of borrowing, and in a good week suggests paying back part of what you owe, with a monthly 'debt down' tracker, a Sunday evening reminder, "ask if you're ready for a slow week", and voice "keep 1000 for slow week" or "paid back 700 to Anil". The target is learned from how much your income really swings (1–3 weeks of costs). |
| 🧑‍🔧 **Any work** | Describe your work in your own words; Flova picks the closest type and adapts its questions. |
| 🔔 **Reminders** *(v2.5.0)* | Bills, evening check-in, low money, money you will get and money you have to give back; local only, amounts hidden on the lock screen, quiet from 10 pm to 7 am. |
| 🔒 **Your data** | Download everything or delete your account any time. No bank login, no SMS reading, no ads. |

New to Flova? Read the **[User Manual (PDF)](docs/manual/FLOVA-User-Manual-v2.12.1.pdf)**, or the 2-page **[Tester Guide (PDF)](docs/manual/FLOVA-Tester-Guide-v2.12.1.pdf)**.

## System Architecture

```
┌────────────────────────────────────────────────────────────────────────┐
│                          System Architecture                           │
└────────────────────────────────────────────────────────────────────────┘

   [Android app]  in.flova.app              [Website]  myflova.vercel.app
   Capacitor 8 · React 18 · TypeScript      landing page + APK download
                 │
     ┌───────────┼─────────────────────────┐
     ▼           ▼                         ▼
 ┌──────────┐ ┌────────────────────┐ ┌──────────────────────┐
 │ Financial│ │ Local reminders    │ │ Supabase Auth client │
 │ engine   │ │ (planned and set   │ │ (native Google       │
 │ (paise,  │ │  on the phone)     │ │  sign-in, email)     │
 │ runway)  │ └────────────────────┘ └──────────┬───────────┘
 └────┬─────┘                                   │
      └──────────────────┬──────────────────────┘
                         │ HTTPS / TLS
                         ▼
       ┌──────────────────────────────────────────────┐
       │        Supabase backend (ap-south-1)         │
       ├──────────────────────────────────────────────┤
       │ • PostgreSQL 17 with Row Level Security      │
       │ • Triggers: ₹10 lakh limits, payout sync     │
       │ • Storage (receipts) · Auth                  │
       │ • Edge Functions (Deno, rate-limited):       │
       │   process-voice · ask-flova · extract-receipt│
       │   understand-work · speak-tts                │
       └──────────────────────┬───────────────────────┘
                              │ server-side keys only
                              ▼
       ┌──────────────────────────────────────────────┐
       │                 AI providers                 │
       ├──────────────────────────────────────────────┤
       │ • Groq: Whisper large-v3 (speech to text),   │
       │   gpt-oss (understanding and answers),       │
       │   Qwen vision (receipts)                     │
       │ • Sarvam Bulbul v3 "Shubh": every line       │
       │ • Bhashini Indic TTS: backup only            │
       └──────────────────────────────────────────────┘
```

### Technology Stack

| Layer | Technologies | Purpose |
|---|---|---|
| **Mobile runtime** | Capacitor 8.6, Android SDK 36 (min Android 7.0) | Native Android app and local notifications |
| **Frontend** | React 18.3, TypeScript 5.6, Vite 6, Tailwind CSS 3.4 | App UI with high contrast for outdoor use |
| **Financial engine** | Pure TypeScript, integer paise | Safe to spend, runway and buffers, on the phone |
| **Authentication** | Supabase Auth, Android Credential Manager | Native Google sign-in and email |
| **Database** | Supabase PostgreSQL 17 (Mumbai) | Ledger with RLS, triggers and idempotent saves |
| **Edge compute** | Supabase Edge Functions (Deno) | AI proxy with per-user rate limits |
| **AI** | Groq (Whisper, gpt-oss, Qwen vision), Sarvam Bulbul and Bhashini (AI4Bharat Indic TTS) | Speech, understanding, receipts, voice replies |
| **Hosting** | Vercel | Website, APK download, Android App Links |

### Repository Structure

```
Flova/
├── frontend/                  React + TypeScript app and Android project
│   ├── android/               Capacitor Android project (in.flova.app)
│   ├── public/                Static assets, .well-known/assetlinks.json
│   └── src/
│       ├── engine/            Deterministic integer-paise financial engine
│       ├── runway/            Runway projection
│       ├── notifications/     Reminder planner and scheduler
│       ├── screens/           App screens
│       ├── components/        Shared UI and the website (landing/)
│       └── services/          Data, voice, OCR, auth, privacy
├── backend/
│   ├── supabase/migrations/   PostgreSQL schema, RLS, triggers
│   ├── supabase/functions/    Edge Functions
│   └── scripts/               Database, rate-limit and seed test suites
├── ai-engine/                 IndicConformer STT service (planned), udaan engine, pytest
├── docs/                      Architecture, security, deployment, manual, screenshots
└── CHANGELOG.md               Release history
```

## Financial Safety Principles

1. **Integer paise maths:** every amount is stored and calculated in whole paise (₹1 = 100 paise). No floating point in money calculations.
2. **AI never writes directly:** AI produces drafts; a transaction is saved only after the user confirms, with a stable ID so confirming twice never duplicates it.
3. **Custodial isolation:** third-party money (`ownership: 'not_mine'`) is kept apart from personal balances.
4. **Row Level Security:** every table enforces `auth.uid() = user_id`; no user can read or change another user's ledger.
5. **Hard limits:** at most ₹10,00,000 per entry and per India calendar day, enforced by database triggers with row locks.

## Quickstart

**Prerequisites:** Node.js 20+, npm 10+, Python 3.10+, Git (and the Android SDK for APK builds).

**1. Clone**

```bash
git clone https://github.com/syed-imadulla/FLOVA.git
cd Flova
```

**2. Set up the frontend**

```bash
cd frontend
npm install
cp .env.example .env.local
```

Set in `frontend/.env.local`:

```ini
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
VITE_GOOGLE_WEB_CLIENT_ID=your-google-web-client-id.apps.googleusercontent.com
```

Server keys (Groq, Sarvam, Bhashini, service role) are stored only in Supabase secrets, never in the app.

**3. Run** (from the project root)

```bash
make dev      # frontend :5173, STT service :8001 and a public tunnel (TUNNEL=0 to skip)
make build    # production build
```

## Android Installation

Flova is distributed as a signed APK (about 6 MB) from the website and [GitHub Releases](https://github.com/syed-imadulla/FLOVA/releases), where older versions stay available. It is not on Google Play.

| | |
|---|---|
| **Download** | [myflova.vercel.app](https://myflova.vercel.app) · [Flova v2.12.1 APK](https://github.com/syed-imadulla/FLOVA/releases/download/v2.12.1/FLOVA-v2.12.1-android.apk) |
| **Package** | `in.flova.app` · version 2.12.1 |
| **Android** | 7.0 (API 24) or newer · targets API 36 |

1. Download the APK on your phone.
2. Allow **Install unknown apps** for your browser or file manager.
3. Tap **Install** (or **Update**; your data is kept).
4. Open Flova, accept the 18+ / Terms box and sign up with Google or email.

<details>
<summary><b>Verify the signing certificate</b></summary>

```bash
apksigner verify --verbose --print-certs FLOVA-v2.12.1-android.apk
```

- **APK SHA-256:** `dee889c6b86abc1cfdfd25815549371840ecc739a04fa2b464ce289e9a4aeeb5`
- **Certificate SHA-256:** `3E:2E:D1:B3:24:A8:A9:B3:0E:8A:07:E0:F5:52:D3:C0:6B:E8:9F:A9:4E:4B:C7:E0:A4:1D:F8:23:52:DA:34:D6`
- **Certificate SHA-1:** `32:D2:5D:C8:86:6E:26:C5:0F:12:13:6A:25:16:53:C0:35:A5:B3:4E`

Every release is signed with the same permanent RSA 4096-bit key. An update installs over an existing copy only when the certificate matches.
</details>

## Testing

Run every suite from the project root:

```bash
make test
```

| Suite | Command | Checks |
|---|---|---|
| Frontend services, UI, voice and financial engine | `make test-frontend` | 564 |
| Database schema, RLS, triggers, privacy | `cd backend && npm run test:db` | 269 |
| Edge Function rate limiting and hardening | `npm run test:rate-limit` · `npm run test:deno` | 84 + 20 |
| Demo seeding and isolation | `npm run test:seed` | 17 |
| Python STT and engine | `make test-stt` | 36 |

CI runs every suite plus Android debug and release builds on each push.

## Deployment

- **Website:** Vercel, deployed automatically from `main` to [myflova.vercel.app](https://myflova.vercel.app). It is a landing page and APK download; the app itself runs only on Android.
- **App Links:** `https://myflova.vercel.app/.well-known/assetlinks.json`
- **Backend:** Supabase PostgreSQL and Edge Functions in Mumbai (`ap-south-1`).

Full procedure: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Security

- **Authentication:** OAuth 2.0 / OpenID Connect through Google Credential Manager and Supabase Auth.
- **Data protection:** Row Level Security on all user data and an append-only financial audit log.
- **Fail-closed rate limits:** every AI function rejects excess requests (HTTP 429) before any model is called.
- **No exposed secrets:** service keys and signing keystores are never in the repository or the APK.

Please report vulnerabilities privately using [GitHub Private Vulnerability Reporting](https://github.com/syed-imadulla/FLOVA/security/advisories). See [SECURITY.md](SECURITY.md) for our disclosure policy and [docs/SECURITY.md](docs/SECURITY.md) for the technical security architecture.

## Contributing & Community

Flova is a maintainer-led open-source project, and contributions from developers, students, designers, and testers around the world are welcome.

1. Read our [Code of Conduct](CODE_OF_CONDUCT.md) and [Contributing Guide](CONTRIBUTING.md).
2. Browse [`good first issue`](https://github.com/syed-imadulla/FLOVA/labels/good%20first%20issue) or [`help wanted`](https://github.com/syed-imadulla/FLOVA/labels/help%20wanted) issues.
3. Fork the repository and create a branch from `dev` (`git checkout -b feature/your-change`).
4. Commit with conventional messages (`feat:`, `fix:`, `docs:`, `test:`) and ensure `make test` passes.
5. Open a pull request against `dev`.

For substantial features or schema changes, please open an issue to discuss your approach with the maintainer before implementing. See [CHANGELOG.md](CHANGELOG.md) for release history.

## License

This project is licensed under the **MIT License**. See the [LICENSE](LICENSE) file for the full text.

## Project Links

- **Website & APK download:** [myflova.vercel.app](https://myflova.vercel.app)
- **GitHub Releases:** [github.com/syed-imadulla/FLOVA/releases](https://github.com/syed-imadulla/FLOVA/releases)
- **Latest Android APK:** [Flova v2.12.1](https://github.com/syed-imadulla/FLOVA/releases/download/v2.12.1/FLOVA-v2.12.1-android.apk)
- **User Manual:** [FLOVA-User-Manual-v2.12.1.pdf](docs/manual/FLOVA-User-Manual-v2.12.1.pdf)
- **Report a problem:** [GitHub Issues](https://github.com/syed-imadulla/FLOVA/issues)
