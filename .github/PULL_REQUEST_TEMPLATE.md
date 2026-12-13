## Summary

<!-- Briefly describe what this PR does and why. -->

Related issue: #

## Target Branch

- [ ] This PR targets `dev` (not `main`)

## Type of Change

- [ ] Bug fix (`fix:`)
- [ ] New feature (`feat:`)
- [ ] Documentation (`docs:`)
- [ ] Tests (`test:`)
- [ ] Refactoring / chore (`refactor:` / `chore:`)
- [ ] Security hardening (`security:`)

## Checklist

- [ ] I have read [CONTRIBUTING.md](CONTRIBUTING.md) and followed the [Code of Conduct](CODE_OF_CONDUCT.md).
- [ ] My changes follow FLOVA's financial safety rules (integer paise math, AI suggests / user confirms, `not_mine` custodial isolation).
- [ ] No secrets, `.env` files, API keys, keystores, or real user data are included.
- [ ] All tests and checks pass locally (`make test`, `make lint`, `make build`, `node scripts/ci-security-scan.mjs`).
- [ ] If I modified `backend/supabase/migrations/` or RLS policies, I verified `cd backend && npm run test:db` and described the schema/policy impact below.
- [ ] If I modified `package-lock.json` or `deno.lock`, I explained why the dependency change is needed.

## Verification

<!-- Describe the tests or manual checks you ran (using synthetic data only). -->
