# FLOVA Backend (Supabase)

Supabase Auth + PostgreSQL with Row Level Security. There is no custom API server: the React app talks to Supabase
through `frontend/src/services/`, and RLS makes sure each signed-in worker only ever reads or changes their own rows.
(The earlier FastAPI + SQLite prototype is in git history up to commit `effb828`.)

| Path | What |
|---|---|
| `supabase/migrations/` | 18 SQL migrations (core schema, RLS, payouts, ₹10L daily limits, WISH 2.0, peer debts, group splits, rate limits, repeating commitments) |
| `supabase/functions/` | Edge Functions (`process-voice`, `extract-receipt`, `ask-flova`, `speak-tts`) |
| `scripts/test-db.mjs` | runs all 18 migrations on local Postgres (PGlite) and tests RLS, constraints, triggers, and repeating bills (154 checks) |
| `scripts/test-rate-limit.mjs` | verifies Edge Function auth, payload bounds, and fail-closed rate limiting (54 checks) |
| `../docs/CONTRACT.md` | field names, enums and recording rules for the whole team |
| `../frontend/src/types/contracts.ts` | the same contract as TypeScript types |
| `../frontend/src/services/` | auth and data functions the UI calls |

## Set up Supabase (once)
1. Create a project at supabase.com (region: Mumbai `ap-south-1`).
2. **SQL Editor → New query** → paste `supabase/migrations/20261120000100_init_schema.sql` → **Run**.
   Then paste and run `supabase/migrations/20261120000200_explicit_grants.sql` to apply explicit table and schema grants.
   With the Supabase CLI instead: `cd backend && supabase link --project-ref <ref> && supabase db push`.
3. **Authentication → Sign In / Providers → Email**: email + password on. Turning **Confirm email** off speeds up the demo.
4. **Project Settings → API**: copy the Project URL and the publishable (anon) key into `frontend/.env.local`,
   `backend/.env.local` and Vercel's environment variables. Never put the service-role key in a `VITE_` variable.

## Test
```bash
cd backend
npm install
npm run test:db         # local PGlite: 154 checks (RLS, limits, repeating commitments)
npm run test:rate-limit # 54 checks (auth, streaming bounds, rate limiting)
npm run test:deno       # Deno Edge Function hardening tests
npm run test:rls-live   # real project: needs backend/.env.local filled in
```

## Tables
`profiles` (auto-created at sign-up) · `balance_checkins` · `transactions` · `payouts` · `commitments`.
Money is `numeric(12,2)` rupees in the database and integer paise in the app. Full details: `../docs/CONTRACT.md`.
