# FLOVA Frontend

React 18 + TypeScript 5.6 + Tailwind CSS 3.4 + Capacitor 8.6.

```bash
cd frontend
npm install
npm run dev          # http://localhost:5173
npm run build        # tsc -b && vite build
npm test             # 413 unit & integration tests (57 suites)
npm run android:sync # build + npx cap sync android
```

## Core Screens
- **Home (`/app`)**: Safe-to-Spend hero, quick actions (including **Tell me your day**), 7-day cash runway, payouts & debt overview, and money allocation.
- **Voice (`/voice`)**: Multilingual speech/text capture, `"Tell me your day"` extended listening, voice bill pre-fill, and `ask-flova` Q&A.
- **Catch (`/catch`)**: Camera/gallery receipt OCR and Android UPI share ingestion (`ACTION_SEND`).
- **Add (`/add`)**: Explicit user confirmation & batch review before any database write.
- **Money (`/money`, `/people`, `/groups`, `/payouts`, `/checkin`)**: Custodial COD separation, peer debts, group splits, payouts, and wallet/bank check-ins.
- **Commitments (`/commitments`)**: Upcoming & repeating bills/EMIs.
- **Wish (`/wish`)**: Purpose-aware savings pots with daily set-aside guidance.
- **Insights (`/insights`)**: Cash flow breakdown, financial advisor, and Smart CSV statement import (`/import`).

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `frontend/.env.local` (see `../docs/ENVIRONMENT.md`).
