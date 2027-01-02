// Local DB test: runs the FLOVA migration on PGlite (real Postgres in WASM) with
// Supabase-like auth stubs, then checks RLS isolation, constraints and payout sync.
// Usage: cd backend && npm install && npm run test:db
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import { setupPgliteSupabaseStubs } from "./pglite-stubs.mjs";

const db = new PGlite();
const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  PASS", m); } else { fail++; console.log("  FAIL", m); } };
async function expectError(sql, m) { try { await db.exec(sql); ok(false, m + " (no error)"); } catch (e) { ok(true, m + " -> " + e.message.split("\n")[0]); } }

// --- Supabase stand-ins ---
await setupPgliteSupabaseStubs(db);

const migrationsDir = new URL("../supabase/migrations", import.meta.url);
const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort();
for (const file of files) {
  try {
    await db.exec(fs.readFileSync(new URL(`../supabase/migrations/${file}`, import.meta.url), "utf8"));
  } catch (err) {
    console.error(`Error applying migration ${file}:`, err.message);
    throw err;
  }
}

await db.exec(`
  grant usage on schema public to authenticated, anon;
`);
console.log(`applied ${files.length} migration(s): ${files.join(", ")}`);

// sign-up trigger
await db.exec(`insert into auth.users (id, raw_user_meta_data) values ('${A}', '{"display_name":"Ravi"}'), ('${B}', '{}');`);
const prof = await db.query(`select id, display_name, work_profile from public.profiles order by id`);
ok(prof.rows.length === 2 && prof.rows[0].display_name === "Ravi", "profiles auto-created on sign-up");

const as = async (uid, sql) => {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid}', false); set role authenticated;`);
  return db.query(sql);
};
async function asError(uid, sql, m) {
  try {
    await as(uid, sql);
    ok(false, m + " (no error)");
  } catch (e) {
    ok(true, m + " -> " + e.message.split("\n")[0]);
  }
}

// User A writes data (user_id comes from the default auth.uid())
await as(A, `insert into public.balance_checkins (cash_amount, bank_amount, not_mine_amount) values (1500, 2500, 600)`);
const pay = await as(A, `insert into public.payouts (source, expected_amount, expected_date) values ('Platform', 1800, '2026-11-23') returning id`);
const payId = pay.rows[0].id;
await as(A, `insert into public.transactions (type, amount, category) values ('income', 650, 'earnings')`);
await as(A, `insert into public.transactions (type, amount, category, expense_type) values ('expense', 120, 'fuel', 'work')`);
await as(A, `insert into public.commitments (title, amount, due_date, category) values ('Rent', 4500, '2026-11-21', 'rent')`);
ok((await as(A, `select count(*)::int c from public.transactions`)).rows[0].c === 2, "A reads own transactions");

// User B: isolation
ok((await as(B, `select count(*)::int c from public.transactions`)).rows[0].c === 0, "B cannot read A's transactions");
ok((await as(B, `select count(*)::int c from public.balance_checkins`)).rows[0].c === 0, "B cannot read A's check-ins");
ok((await as(B, `select count(*)::int c from public.payouts`)).rows[0].c === 0, "B cannot read A's payouts");
ok((await as(B, `select count(*)::int c from public.commitments`)).rows[0].c === 0, "B cannot read A's commitments");
ok((await as(B, `select count(*)::int c from public.profiles`)).rows[0].c === 1, "B sees only own profile");
const upd = await as(B, `update public.transactions set amount = 1 returning id`);
ok(upd.rows.length === 0, "B cannot update A's transactions");
const del = await as(B, `delete from public.commitments returning id`);
ok(del.rows.length === 0, "B cannot delete A's commitments");
await as(B, `select 1`);
await expectError(`insert into public.transactions (user_id, type, amount) values ('${A}', 'income', 99)`, "B cannot insert rows as A");
await expectError(`insert into public.transactions (type, amount, payout_id) values ('income', 10, '${payId}')`, "B cannot link income to A's payout");

// constraints
await as(A, `select 1`);
await expectError(`insert into public.transactions (type, amount) values ('expense', 50)`, "own expense requires expense_type");
await expectError(`insert into public.transactions (type, amount, expense_type) values ('income', 50, 'work')`, "income must not have expense_type");
await expectError(`insert into public.transactions (type, amount) values ('income', 0)`, "amount must be > 0");
await expectError(`insert into public.balance_checkins (cash_amount, bank_amount, not_mine_amount) values (100, 0, 200)`, "not_mine cannot exceed total");
await as(A, `insert into public.transactions (type, amount, ownership, category) values ('income', 600, 'not_mine', 'cod_collection')`);
ok(true, "COD collection stored as not_mine income without expense_type");

// transaction updates and check constraints (expense_type_rule)
const editTxRow = (await as(A, `insert into public.transactions (type, amount, category, expense_type) values ('expense', 100, 'fuel', 'work') returning id`)).rows[0].id;
// update expense to income: must clear expense_type to null
await as(A, `update public.transactions set type = 'income', category = 'earnings', expense_type = null, description = 'for my pocket' where id = '${editTxRow}'`);
const updatedRow = (await as(A, `select type, category, expense_type, description from public.transactions where id = '${editTxRow}'`)).rows[0];
ok(updatedRow.type === 'income' && updatedRow.category === 'earnings' && updatedRow.expense_type === null && updatedRow.description === 'for my pocket', "Expense updated to personal income successfully with null expense_type");

// updating income with an expense_type must fail check constraint expense_type_rule
await expectError(`update public.transactions set expense_type = 'living' where id = '${editTxRow}'`, "income update with expense_type rejected by expense_type_rule");

// update to not_mine: must clear expense_type to null
const editTxNotMine = (await as(A, `insert into public.transactions (type, amount, category, expense_type) values ('expense', 250, 'supplies', 'work') returning id`)).rows[0].id;
await as(A, `update public.transactions set ownership = 'not_mine', expense_type = null where id = '${editTxNotMine}'`);
const updatedNotMine = (await as(A, `select ownership, expense_type from public.transactions where id = '${editTxNotMine}'`)).rows[0];
ok(updatedNotMine.ownership === 'not_mine' && updatedNotMine.expense_type === null, "Transaction updated to not_mine with null expense_type");

// not_mine with expense_type must fail check constraint expense_type_rule
await expectError(`update public.transactions set expense_type = 'work' where id = '${editTxNotMine}'`, "not_mine update with expense_type rejected by expense_type_rule");

// payout sync: partial then settled, and no direct edits
await as(A, `insert into public.transactions (type, amount, category, payout_id) values ('income', 500, 'payout', '${payId}')`);
let p = (await as(A, `select received_amount::text r, status from public.payouts where id = '${payId}'`)).rows[0];
ok(p.r === "500.00" && p.status === "partial", `partial payout -> ${p.r} ${p.status}`);
await as(A, `insert into public.transactions (type, amount, category, payout_id) values ('income', 1300, 'payout', '${payId}')`);
p = (await as(A, `select received_amount::text r, status from public.payouts where id = '${payId}'`)).rows[0];
ok(p.r === "1800.00" && p.status === "settled", `settled payout -> ${p.r} ${p.status}`);
await as(A, `delete from public.transactions where payout_id = '${payId}' and amount = 1300`);
p = (await as(A, `select received_amount::text r, status from public.payouts where id = '${payId}'`)).rows[0];
ok(p.r === "500.00" && p.status === "partial", `deleting a receipt rolls back -> ${p.r} ${p.status}`);
await expectError(`update public.payouts set received_amount = 1800 where id = '${payId}'`, "received_amount cannot be edited directly");
await as(A, `update public.payouts set note = 'checked' where id = '${payId}'`);
ok(true, "other payout fields stay editable");

// anon gets nothing
await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false); set role anon;`);
await expectError(`select * from public.transactions`, "anon has no table access");

// generalized profiles, income variability, and COD capability tests
await as(A, `select 1`);
const allProfiles = ['delivery', 'driver', 'service', 'freelancer', 'independent_business', 'small_vendor', 'daily_wage', 'seasonal_worker', 'other'];
for (const wp of allProfiles) {
  await as(A, `update public.profiles set work_profile = '${wp}' where id = '${A}'`);
  const checkWp = (await as(A, `select work_profile from public.profiles where id = '${A}'`)).rows[0].work_profile;
  ok(checkWp === wp, `work_profile '${wp}' supported cleanly`);
}

const allVariabilities = ['regular', 'variable', 'unpredictable', 'seasonal', 'intermittent'];
for (const iv of allVariabilities) {
  await as(A, `update public.profiles set income_variability = '${iv}' where id = '${A}'`);
  const checkIv = (await as(A, `select income_variability from public.profiles where id = '${A}'`)).rows[0].income_variability;
  ok(checkIv === iv, `income_variability '${iv}' supported cleanly`);
}

await as(A, `update public.profiles set handles_cod = true, safe_runway_buffer = 1500.00 where id = '${A}'`);
const profA = (await as(A, `select handles_cod, safe_runway_buffer::text s from public.profiles where id = '${A}'`)).rows[0];
ok(profA.handles_cod === true && profA.s === "1500.00", "handles_cod and safe_runway_buffer stored cleanly");

await expectError(`update public.profiles set safe_runway_buffer = -100 where id = '${A}'`, "negative safe_runway_buffer rejected");

// ₹10 Lakh individual and daily aggregate limit verification
await as(A, `select 1`);
await expectError(
  `insert into public.transactions (type, amount, category) values ('income', 1000000.01, 'salary')`,
  "individual transaction over ₹10 Lakh rejected"
);

// Transaction 1 on 2026-11-25: ₹6,00,000 (succeeds)
await as(A, `insert into public.transactions (id, type, amount, category, transaction_date) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'income', 600000.00, 'salary', '2026-11-25')`);
ok(true, "transaction within ₹10 Lakh on calendar day succeeds");

// Transaction 2 on same day (2026-11-25): ₹5,00,000 (total = ₹11,00,000 > ₹10,00,000 -> rejected)
await expectError(
  `insert into public.transactions (type, amount, category, expense_type, transaction_date) values ('expense', 500000.00, 'maintenance', 'work', '2026-11-25')`,
  "daily aggregate exceeding ₹10 Lakh on same calendar day rejected"
);

// Third-party funds (ownership = 'not_mine') on same day (2026-11-25): ₹5,00,000 (succeeds, does not count against personal aggregate)
await as(A, `insert into public.transactions (type, amount, category, ownership, transaction_date) values ('income', 500000.00, 'cod_collection', 'not_mine', '2026-11-25')`);
ok(true, "third-party (not_mine) funds excluded from personal daily aggregate limit");

// Transaction on a different calendar day (2026-11-26): ₹6,00,000 (succeeds)
await as(A, `insert into public.transactions (type, amount, category, transaction_date) values ('income', 600000.00, 'salary', '2026-11-26')`);
ok(true, "transaction on different calendar day evaluated against its own day limit");

// User B on 2026-11-25: ₹6,00,000 (succeeds, isolated per user)
await as(B, `insert into public.transactions (type, amount, category, transaction_date) values ('income', 600000.00, 'salary', '2026-11-25')`);
ok(true, "user daily aggregate is strictly isolated per authenticated user");

const C = "33333333-3333-3333-3333-333333333333";
await db.exec(`reset role; insert into auth.users (id, raw_user_meta_data) values ('${C}', '{"display_name":"New Irregular Earner"}');`);
const profC = (await db.query(`select work_profile, income_variability, handles_cod from public.profiles where id = '${C}'`)).rows[0];
ok(profC.work_profile === "other" && profC.income_variability === "variable" && profC.handles_cod === false, "new sign-up defaults to work_profile='other', variability='variable', handles_cod=false");

// Invoices & Settlements RLS and trigger verification (Phase 15 + SEC-01)
const invRes = await as(A, `insert into public.invoices (user_id, direction, customer_name, total_amount, due_date) values ('${A}', 'receivable', 'Acme Corp', 8000.00, '2026-12-01') returning id, status, paid_amount`);
const invId = invRes.rows[0].id;
ok(invRes.rows[0].status === "unpaid" && Number(invRes.rows[0].paid_amount) === 0, "invoice created as unpaid with 0.00 paid");

const bInvoices = await as(B, `select * from public.invoices`);
ok(bInvoices.rows.length === 0, "B cannot read A's invoices");

await as(A, `insert into public.invoice_items (invoice_id, name, amount) values ('${invId}', 'UI Design', 8000.00)`);
const bItems = await as(B, `select * from public.invoice_items`);
ok(bItems.rows.length === 0, "B cannot read A's invoice items");

// 1 & 2. Partial settlement of ₹5,000 by User A (legitimate settlement)
const setResA = await as(A, `insert into public.invoice_settlements (invoice_id, user_id, amount, notes) values ('${invId}', '${A}', 5000.00, 'Advance payment') returning id`);
const setIdA = setResA.rows[0].id;
const invPartial = (await as(A, `select paid_amount, status from public.invoices where id = '${invId}'`)).rows[0];
ok(Number(invPartial.paid_amount) === 5000 && invPartial.status === "partially_paid", "settlement trigger updates invoice to partially_paid (5000.00)");

// 3. User B cannot insert a settlement against User A's invoice (neither with user_id = B nor user_id = A)
await asError(B, `insert into public.invoice_settlements (invoice_id, user_id, amount) values ('${invId}', '${B}', 1000.00)`, "SEC-01: B cannot insert settlement against A's invoice with user_id = B");
await asError(B, `insert into public.invoice_settlements (invoice_id, user_id, amount) values ('${invId}', '${A}', 1000.00)`, "SEC-01: B cannot insert settlement against A's invoice with user_id = A");

// 4. User B cannot update or delete User A's settlement
const bUpdSet = await as(B, `update public.invoice_settlements set amount = 999 where id = '${setIdA}' returning id`);
ok(bUpdSet.rows.length === 0, "SEC-01: B cannot update A's invoice settlement");
const bDelSet = await as(B, `delete from public.invoice_settlements where id = '${setIdA}' returning id`);
ok(bDelSet.rows.length === 0, "SEC-01: B cannot delete A's invoice settlement");

// 5. User B cannot manipulate User A's invoice payment status
const invAfterB = (await as(A, `select paid_amount, status from public.invoices where id = '${invId}'`)).rows[0];
ok(Number(invAfterB.paid_amount) === 5000 && invAfterB.status === "partially_paid", "SEC-01: User A invoice payment status unmanipulated by B");

// Legitimate: Remaining settlement of ₹3,000 by User A
await as(A, `insert into public.invoice_settlements (invoice_id, user_id, amount, notes) values ('${invId}', '${A}', 3000.00, 'Final payment')`);
const invFull = (await as(A, `select paid_amount, status from public.invoices where id = '${invId}'`)).rows[0];
ok(Number(invFull.paid_amount) === 8000 && invFull.status === "paid", "second settlement updates invoice to paid (8000.00)");

// WISH 2.0 Goals & Contributions RLS and trigger verification (Phase 15 + SEC-01)
const wishRes = await as(A, `insert into public.wish_goals (user_id, title, target_amount) values ('${A}', 'New Laptop', 50000.00) returning id, status, saved_amount`);
const wishId = wishRes.rows[0].id;
ok(wishRes.rows[0].status === "active" && Number(wishRes.rows[0].saved_amount) === 0, "wish goal created with status active");

const bWish = await as(B, `select * from public.wish_goals`);
ok(bWish.rows.length === 0, "B cannot read A's wish goals");

// 1 & 2. User A can contribute to their own goal (₹20,000)
const contribResA = await as(A, `insert into public.wish_contributions (goal_id, user_id, amount) values ('${wishId}', '${A}', 20000.00) returning id`);
const contribIdA = contribResA.rows[0].id;
const wishPartial = (await as(A, `select saved_amount, status from public.wish_goals where id = '${wishId}'`)).rows[0];
ok(Number(wishPartial.saved_amount) === 20000 && wishPartial.status === "active", "wish contribution syncs saved_amount to 20000.00");

// 3. User B cannot insert a contribution against User A's goal (neither with user_id = B nor user_id = A)
await asError(B, `insert into public.wish_contributions (goal_id, user_id, amount) values ('${wishId}', '${B}', 10000.00)`, "SEC-01: B cannot insert contribution against A's wish goal with user_id = B");
await asError(B, `insert into public.wish_contributions (goal_id, user_id, amount) values ('${wishId}', '${A}', 10000.00)`, "SEC-01: B cannot insert contribution against A's wish goal with user_id = A");

// 4. User B cannot update or delete User A's contribution
const bUpdContrib = await as(B, `update public.wish_contributions set amount = 999 where id = '${contribIdA}' returning id`);
ok(bUpdContrib.rows.length === 0, "SEC-01: B cannot update A's wish contribution");
const bDelContrib = await as(B, `delete from public.wish_contributions where id = '${contribIdA}' returning id`);
ok(bDelContrib.rows.length === 0, "SEC-01: B cannot delete A's wish contribution");

// 5. User B cannot manipulate User A's goal progress
const wishAfterB = (await as(A, `select saved_amount, status from public.wish_goals where id = '${wishId}'`)).rows[0];
ok(Number(wishAfterB.saved_amount) === 20000 && wishAfterB.status === "active", "SEC-01: User A wish goal progress unmanipulated by B");

// Legitimate: User A completes wish goal by contributing remaining ₹30,000
await as(A, `insert into public.wish_contributions (goal_id, user_id, amount) values ('${wishId}', '${A}', 30000.00)`);
const wishFull = (await as(A, `select saved_amount, status from public.wish_goals where id = '${wishId}'`)).rows[0];
ok(Number(wishFull.saved_amount) === 50000 && wishFull.status === "completed", "wish goal completes when saved >= target");

// --- 20261123150000_harden_anon_and_triggers ---
// Reproduce Supabase's default privileges (anon full table access, PUBLIC/anon EXECUTE),
// then re-apply the hardening migration and check what remains.
await db.exec(`reset role;
  grant all on public.invoices, public.invoice_items, public.invoice_settlements, public.wish_goals, public.wish_contributions to anon;
  grant execute on function public.check_daily_transaction_limit(), public.sync_invoice_settlement(), public.sync_wish_contribution(), public.handle_new_user() to public, anon, authenticated;`);
await db.exec(fs.readFileSync(new URL("../supabase/migrations/20261123150000_harden_anon_and_triggers.sql", import.meta.url), "utf8"));
const phase16 = ["invoices", "invoice_items", "invoice_settlements", "wish_goals", "wish_contributions"];
const anonGrants = await db.query(`select count(*)::int c from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public' and table_name = any($1)`, [phase16]);
ok(anonGrants.rows[0].c === 0, "hardening: anon holds no grants on Phase 16 tables");
const anonExec = await db.query(`select count(*)::int c from unnest(array['public.check_daily_transaction_limit()','public.sync_invoice_settlement()','public.sync_wish_contribution()','public.handle_new_user()']) f where has_function_privilege('anon', f, 'EXECUTE')`);
ok(anonExec.rows[0].c === 0, "hardening: anon cannot EXECUTE trigger functions");
ok(!(await db.query(`select has_function_privilege('authenticated', 'public.handle_new_user()', 'EXECUTE') x`)).rows[0].x, "hardening: authenticated cannot EXECUTE handle_new_user");
const authGrants = await db.query(`select count(distinct table_name)::int c from information_schema.role_table_grants where grantee = 'authenticated' and privilege_type = 'INSERT' and table_schema = 'public' and table_name = any($1)`, [phase16]);
ok(authGrants.rows[0].c === phase16.length, "hardening: authenticated keeps table grants on Phase 16 tables");

// Triggers must still fire for authenticated even with no EXECUTE on the trigger function at all.
await db.exec(`revoke execute on function public.check_daily_transaction_limit(), public.sync_wish_contribution() from public, anon, authenticated;`);
const wish2 = (await as(A, `insert into public.wish_goals (user_id, title, target_amount) values ('${A}', 'Phone', 10000.00) returning id`)).rows[0].id;
await as(A, `insert into public.wish_contributions (goal_id, user_id, amount) values ('${wish2}', '${A}', 4000.00)`);
ok(Number((await as(A, `select saved_amount from public.wish_goals where id = '${wish2}'`)).rows[0].saved_amount) === 4000, "hardening: SECURITY DEFINER trigger fires without EXECUTE grant");
await expectError(`insert into public.transactions (type, amount, category) values ('income', 1000000, 'earnings')`, "hardening: daily limit trigger still enforced without EXECUTE grant");

// =====================================================================
// SCALE-01: every public policy works out auth.uid() once per query, (select auth.uid()), not once per row.
{
  const bare = await db.query(`select tablename, policyname from pg_policies where schemaname = 'public'
    and ((qual like '%auth.uid()%' and qual !~* 'select\\s+auth\\.uid\\(\\)')
      or (with_check like '%auth.uid()%' and with_check !~* 'select\\s+auth\\.uid\\(\\)'))`);
  ok(bare.rows.length === 0, "SCALE-01: no policy calls auth.uid() per row" + (bare.rows.length ? ` (${bare.rows.map((r) => r.tablename + "." + r.policyname).join(", ")})` : ""));
}

// SEC-03: Edge Function Rate Limiting Regression Tests (20261123170000)
// =====================================================================

// 1. Seeded configurations exist
const configs = await db.query(`select function_name, short_max_calls, daily_max_calls from public.edge_function_rate_limit_configs order by function_name`);
{
  const names = configs.rows.map((r) => r.function_name).join(",");
  ok(names === "ask-flova,extract-receipt,process-voice,speak-tts,speak-tts-cachefill,speak-tts-free,speak-tts-prompt,understand-work", "SEC-03: rate limit configs seeded for ask-flova, extract-receipt, process-voice, speak-tts, speak-tts-cachefill, speak-tts-free, speak-tts-prompt and understand-work");
}
ok(configs.rows[0].short_max_calls === 30 && configs.rows[0].daily_max_calls === 200, "SEC-03: ask-flova has its own bucket (30 per 10 min, 200 per day)");
ok(configs.rows[2].short_max_calls === 40 && configs.rows[2].daily_max_calls === 400, "SEC-03: process-voice limits raised (40 per 10 min, 400 per day; 20261209000100)");

// 2. Anon cannot execute check_and_consume_rate_limit
await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false); set role anon;`);
await expectError(`select public.check_and_consume_rate_limit('process-voice')`, "SEC-03: anon cannot execute check_and_consume_rate_limit");

// 3. Authenticated without auth.uid() fails closed
await asError("", `select public.check_and_consume_rate_limit('process-voice')`, "SEC-03: unauthenticated call rejected with insufficient privilege");

// 4. Invalid function name rejected
await asError(A, `select public.check_and_consume_rate_limit('unknown-malicious-func')`, "SEC-03: unconfigured function name rejected");

// 5. User A consumes quota for process-voice up to short window limit (40)
let lastResA = null;
for (let i = 1; i <= 40; i++) {
  const r = await as(A, `select public.check_and_consume_rate_limit('process-voice') as res`);
  lastResA = r.rows[0]?.res;
  ok(lastResA && lastResA.allowed === true && lastResA.short_count === i, `SEC-03: User A call ${i}/40 allowed on process-voice`);
}

// 6. User A exceeds short window limit (41st request receives allowed: false, 429 details)
const exceedResA = (await as(A, `select public.check_and_consume_rate_limit('process-voice') as res`)).rows[0].res;
ok(exceedResA.allowed === false && exceedResA.reason === "short_window_exceeded" && exceedResA.retry_after > 0, "SEC-03: User A 41st call blocked with short_window_exceeded and retry_after");

// 7. Isolation between users: User B's quota is unaffected by User A's consumption
const userBRes = (await as(B, `select public.check_and_consume_rate_limit('process-voice') as res`)).rows[0].res;
ok(userBRes.allowed === true && userBRes.short_count === 1, "SEC-03: User B has independent quota on process-voice unaffected by User A");

// 8. Isolation between functions: User A can still invoke extract-receipt (separate bucket)
const userAExtractRes = (await as(A, `select public.check_and_consume_rate_limit('extract-receipt') as res`)).rows[0].res;
ok(userAExtractRes.allowed === true && userAExtractRes.short_count === 1, "SEC-03: User A has independent bucket for extract-receipt despite process-voice limit");

// 9. Cross-user rate limit visibility isolation via RLS
const bViewLimits = await as(B, `select * from public.edge_function_rate_limits`);
ok(bViewLimits.rows.length === 1 && bViewLimits.rows[0].user_id === B, "SEC-03: User B cannot see User A's rate limit records in table");

// 10. Direct manipulation prevention: authenticated users cannot directly update or delete rate limit state
await asError(A, `update public.edge_function_rate_limits set short_count = 0 returning id`, "SEC-03: Authenticated user cannot directly reset short_count via UPDATE");
await asError(A, `delete from public.edge_function_rate_limits returning id`, "SEC-03: Authenticated user cannot delete rate limit records via DELETE");

// =====================================================================
// SEC-06: Database Function Permission Hardening (20261123180000)
// =====================================================================

// 1. Reset role and re-apply migration 18 to ensure test assertions validate exact post-migration state
await db.exec(`reset role;`);
await db.exec(fs.readFileSync(new URL("../supabase/migrations/20261123180000_harden_function_permissions.sql", import.meta.url), "utf8"));

// 2. Privilege checks: Anon role has NO execute rights on any functions in public
const anonFuncs = [
  "public.sync_payout_received(uuid)",
  "public.transactions_sync_payout()",
  "public.payouts_guard_received()",
  "public.set_updated_at()",
  "public.check_daily_transaction_limit()",
  "public.sync_invoice_settlement()",
  "public.sync_wish_contribution()",
  "public.handle_new_user()",
  "public.check_and_consume_rate_limit(text)"
];
for (const f of anonFuncs) {
  const hasPriv = (await db.query(`select has_function_privilege('anon', $1, 'EXECUTE') as priv`, [f])).rows[0].priv;
  ok(!hasPriv, `SEC-06: anon cannot execute ${f}`);
}

// 3. Privilege checks: Authenticated role has NO execute rights on internal/trigger functions
const authBlockedFuncs = [
  "public.sync_payout_received(uuid)",
  "public.transactions_sync_payout()",
  "public.payouts_guard_received()",
  "public.set_updated_at()",
  "public.check_daily_transaction_limit()",
  "public.sync_invoice_settlement()",
  "public.sync_wish_contribution()",
  "public.handle_new_user()"
];
for (const f of authBlockedFuncs) {
  const hasPriv = (await db.query(`select has_function_privilege('authenticated', $1, 'EXECUTE') as priv`, [f])).rows[0].priv;
  ok(!hasPriv, `SEC-06: authenticated cannot execute ${f}`);
}

// 4. Authenticated role retains execute on intentional PostgREST RPC function
const rateLimitPriv = (await db.query(`select has_function_privilege('authenticated', 'public.check_and_consume_rate_limit(text)', 'EXECUTE') as priv`)).rows[0].priv;
ok(rateLimitPriv, "SEC-06: authenticated retains EXECUTE on check_and_consume_rate_limit(text)");

// 5. Direct invocation rejection via SQL (simulating PostgREST RPC attempt)
await asError(A, `select public.sync_payout_received('${payId}')`, "SEC-06: direct call to sync_payout_received rejected for authenticated user");
await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false); set role anon;`);
await expectError(`select public.sync_payout_received('${payId}')`, "SEC-06: direct call to sync_payout_received rejected for anon");
await asError(A, `select public.transactions_sync_payout()`, "SEC-06: direct call to transactions_sync_payout rejected for authenticated user");
await asError(A, `select public.payouts_guard_received()`, "SEC-06: direct call to payouts_guard_received rejected for authenticated user");
await asError(A, `select public.set_updated_at()`, "SEC-06: direct call to set_updated_at rejected for authenticated user");

// 6. Security Definer and search_path verification
const secDefRows = (await db.query(`
  select p.proname, p.prosecdef, array_to_string(p.proconfig, ',') as config
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('sync_payout_received', 'transactions_sync_payout', 'payouts_guard_received', 'set_updated_at')
`)).rows;

const secDefMap = Object.fromEntries(secDefRows.map(r => [r.proname, r]));
ok(secDefMap['sync_payout_received']?.prosecdef === true, "SEC-06: sync_payout_received is SECURITY DEFINER");
ok(secDefMap['sync_payout_received']?.config?.includes("search_path=public, pg_temp"), "SEC-06: sync_payout_received has explicit search_path");
ok(secDefMap['transactions_sync_payout']?.prosecdef === true, "SEC-06: transactions_sync_payout is SECURITY DEFINER");
ok(secDefMap['transactions_sync_payout']?.config?.includes("search_path=public, pg_temp"), "SEC-06: transactions_sync_payout has explicit search_path");
ok(secDefMap['payouts_guard_received']?.config?.includes("search_path=public, pg_temp"), "SEC-06: payouts_guard_received has explicit search_path");
ok(secDefMap['set_updated_at']?.config?.includes("search_path=public, pg_temp"), "SEC-06: set_updated_at has explicit search_path");

// 7. Legitimate payout workflow verification through trigger execution (internal SECURITY DEFINER path)
const sec06Pay = (await as(A, `insert into public.payouts (source, expected_amount, expected_date) values ('Swiggy', 3000, '2026-11-24') returning id`)).rows[0].id;
await as(A, `insert into public.transactions (type, amount, category, payout_id) values ('income', 1200, 'payout', '${sec06Pay}')`);
const payAfterSync = (await as(A, `select received_amount::text r, status from public.payouts where id = '${sec06Pay}'`)).rows[0];
ok(payAfterSync.r === "1200.00" && payAfterSync.status === "partial", "SEC-06: payout sync trigger succeeds for authenticated user without direct function execute");

// 8. payouts_guard_received trigger still protects received_amount against direct updates
await asError(A, `update public.payouts set received_amount = 9999 where id = '${sec06Pay}'`, "SEC-06: payouts_guard_received trigger still enforces tamper protection");

// 9. Cross-user payout tampering defense: composite foreign key (payout_id, user_id) prevents abuse
await asError(
  B,
  `insert into public.transactions (type, amount, category, payout_id) values ('income', 500, 'payout', '${sec06Pay}')`,
  "Cross-user payout abuse: User B cannot link transaction to User A's payout"
);
const bTx = (await as(B, `insert into public.transactions (type, amount, category) values ('income', 100, 'freelance') returning id`)).rows[0].id;
await asError(
  B,
  `update public.transactions set payout_id = '${sec06Pay}' where id = '${bTx}'`,
  "Cross-user payout abuse: User B cannot re-parent existing transaction to User A's payout"
);
const payUnchanged = (await as(A, `select received_amount::text r, status from public.payouts where id = '${sec06Pay}'`)).rows[0];
ok(payUnchanged.r === "1200.00" && payUnchanged.status === "partial", "Cross-user payout abuse: User A's payout remains uncorrupted");

// 10. ALTER DEFAULT PRIVILEGES verification: future functions in public schema deny EXECUTE to anon & PUBLIC
await db.exec(`
  reset role;
  create or replace function public.test_future_security_func()
  returns text language sql as $$ select 'secret' $$;
`);
const anonFuturePriv = (await db.query(`select has_function_privilege('anon', 'public.test_future_security_func()', 'EXECUTE') as priv`)).rows[0].priv;
ok(!anonFuturePriv, "ALTER DEFAULT PRIVILEGES: anon has no execute on future functions");
const authFuturePriv = (await db.query(`select has_function_privilege('authenticated', 'public.test_future_security_func()', 'EXECUTE') as priv`)).rows[0].priv;
ok(!authFuturePriv, "ALTER DEFAULT PRIVILEGES: authenticated has no execute on future functions unless explicitly granted");
await db.exec(`reset role; drop function public.test_future_security_func();`);

// 11. Phase 4 WISH 2.0: idempotency, paused/cancelled goal lifecycle, and RLS isolation
const wActive = (await as(A, `insert into public.wish_goals (user_id, title, target_amount, category) values ('${A}', 'Rainy-Day Reserve', 1000.00, 'emergency_reserve') returning id`)).rows[0].id;
const wPaused = (await as(A, `insert into public.wish_goals (user_id, title, target_amount, status) values ('${A}', 'Paused Goal', 500.00, 'paused') returning id`)).rows[0].id;
const wCancelled = (await as(A, `insert into public.wish_goals (user_id, title, target_amount, status) values ('${A}', 'Cancelled Goal', 500.00, 'cancelled') returning id`)).rows[0].id;

const contribId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
await as(A, `insert into public.wish_contributions (id, goal_id, user_id, amount) values ('${contribId}', '${wActive}', '${A}', 1000.00)`);
const activeAfter = (await as(A, `select saved_amount::text s, status from public.wish_goals where id = '${wActive}'`)).rows[0];
ok(activeAfter.s === "1000.00" && activeAfter.status === "completed", "WISH: active goal completes when contributions reach target");

await asError(A, `insert into public.wish_contributions (id, goal_id, user_id, amount) values ('${contribId}', '${wActive}', '${A}', 250.00)`, "WISH: duplicate contribution UUID rejected atomically by PK");
await asError(B, `insert into public.wish_contributions (id, goal_id, user_id, amount) values ('${contribId}', '${wActive}', '${B}', 1000.00)`, "WISH: User B cannot collide with or read User A's contribution");

await as(A, `insert into public.wish_contributions (goal_id, user_id, amount) values ('${wPaused}', '${A}', 600.00)`);
const pausedAfter = (await as(A, `select saved_amount::text s, status from public.wish_goals where id = '${wPaused}'`)).rows[0];
ok(pausedAfter.s === "600.00" && pausedAfter.status === "paused", "WISH: paused goal stays paused even when contribution reaches target");

await as(A, `insert into public.wish_contributions (goal_id, user_id, amount) values ('${wCancelled}', '${A}', 600.00)`);
const cancelledAfter = (await as(A, `select saved_amount::text s, status from public.wish_goals where id = '${wCancelled}'`)).rows[0];
ok(cancelledAfter.s === "600.00" && cancelledAfter.status === "cancelled", "WISH: cancelled goal stays cancelled");

// =====================================================================
// Phase C: repeating bills
// =====================================================================
{
  const S1 = "11111111-2222-3333-4444-555555555555";
  // next due counts from the series start, so month-end dates do not drift
  const nd = async (start, unit, every, after) =>
    (await as(A, `select public.commitment_next_due('${start}'::date, '${unit}', ${every}::smallint, '${after}'::date)::text d`)).rows[0].d;
  ok((await nd("2027-01-31", "month", 1, "2027-01-31")) === "2027-02-28", "repeat: 31 Jan + 1 month = 28 Feb");
  ok((await nd("2027-01-31", "month", 1, "2027-02-28")) === "2027-03-31", "repeat: next after 28 Feb is 31 Mar (no drift)");
  ok((await nd("2027-06-10", "month", 6, "2027-06-10")) === "2027-12-10", "repeat: school fee every 6 months");
  ok((await nd("2027-01-04", "week", 1, "2027-01-04")) === "2027-01-11", "repeat: weekly");
  ok((await nd("2026-11-08", "year", 1, "2026-11-08")) === "2027-11-08", "repeat: yearly festival");

  await expectError(
    `insert into public.commitments (user_id, title, amount, due_date, repeat_unit, repeat_every) values ('${A}', 'Bad', 100, '2027-01-01', 'month', 1)`,
    "repeat: repeat rule needs a series id and start"
  );
  await expectError(
    `insert into public.commitments (user_id, title, amount, due_date, repeat_unit, repeat_every, series_id, series_start) values ('${A}', 'Bad', 100, '2027-01-01', 'day', 1, '${S1}', '2027-01-01')`,
    "repeat: only week, month or year"
  );

  const rent = await as(A, `insert into public.commitments (title, amount, due_date, category, repeat_unit, repeat_every, series_id, series_start)
    values ('Room rent', 3000, '2027-01-31', 'rent', 'month', 1, '${S1}', '2027-01-31') returning id`);
  const rentId = rent.rows[0].id;

  const r1 = (await as(A, `select public.close_commitment_occurrence('${rentId}', 'paid') r`)).rows[0].r;
  ok(r1.next_due === "2027-02-28" && r1.next_id, "repeat: paying creates the next month's bill");
  const r2 = (await as(A, `select public.close_commitment_occurrence('${rentId}', 'paid') r`)).rows[0].r;
  ok(r2.next_id === r1.next_id, "repeat: paying twice does not create a second next bill");
  const series = (await as(A, `select status::text, due_date::text from public.commitments where series_id = '${S1}' order by due_date`)).rows;
  ok(series.length === 2 && series[0].status === "paid" && series[1].status === "upcoming" && series[1].due_date === "2027-02-28",
    "repeat: one paid row and exactly one upcoming row");

  const r3 = (await as(A, `select public.close_commitment_occurrence('${r1.next_id}', 'cancelled', true) r`)).rows[0].r;
  ok(r3.next_due === "2027-03-31", "repeat: skipping one month keeps the series going");
  const r4 = (await as(A, `select public.close_commitment_occurrence('${r3.next_id}', 'cancelled', false) r`)).rows[0].r;
  ok(r4.next_id === null, "repeat: stopping the series creates no next bill");
  ok((await as(A, `select count(*)::int c from public.commitments where series_id = '${S1}' and status = 'upcoming'`)).rows[0].c === 0,
    "repeat: nothing upcoming after the series is stopped");

  const once = (await as(A, `insert into public.commitments (title, amount, due_date) values ('Repair', 800, '2027-01-05') returning id`)).rows[0].id;
  const r5 = (await as(A, `select public.close_commitment_occurrence('${once}', 'paid') r`)).rows[0].r;
  ok(r5.next_id === null, "repeat: a one-time bill is just closed");

  await asError(B, `select public.close_commitment_occurrence('${rentId}', 'paid')`, "repeat: another user cannot close someone else's bill");
  await asError(A, `select public.close_commitment_occurrence('${rentId}', 'upcoming')`, "repeat: only paid or cancelled");
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false); set role anon;`);
  await expectError(`select public.close_commitment_occurrence('${rentId}', 'paid')`, "repeat: anon cannot call close_commitment_occurrence");
  await db.exec(`reset role;`);
}

// =====================================================================
// Data access and deletion requests (20261210000100)
// =====================================================================
{
  const D = "44444444-4444-4444-4444-444444444444";
  await db.exec(`reset role; insert into auth.users (id, email, raw_user_meta_data) values ('${D}', 'd@example.test', '{"display_name":"Deletes Me"}');`);
  await as(D, `insert into public.transactions (type, amount, category, expense_type) values ('expense', 120, 'food', 'living')`);

  const exp = (await as(D, `select public.export_my_data() d`)).rows[0].d;
  ok(exp.user_id === D && exp.email === "d@example.test", "privacy: export names the signed-in person");
  ok(Array.isArray(exp.transactions) && exp.transactions.length === 1 && exp.transactions.every((t) => t.user_id === D), "privacy: export holds only the person's own transactions");
  ok(Array.isArray(exp.profiles) && exp.profiles.length === 1 && exp.profiles[0].id === D, "privacy: export holds only the person's own profile");
  const expA = (await as(A, `select public.export_my_data() d`)).rows[0].d;
  ok(expA.transactions.every((t) => t.user_id === A), "privacy: another person's export never includes these rows");

  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false); set role anon;`);
  await expectError(`select public.export_my_data()`, "privacy: anon cannot export data");
  await expectError(`select public.delete_my_account()`, "privacy: anon cannot delete an account");
  await db.exec(`reset role;`);

  await as(D, `select public.delete_my_account()`);
  await db.exec(`reset role;`);
  const left = (await db.query(`select
      (select count(*)::int from auth.users where id = '${D}') u,
      (select count(*)::int from public.profiles where id = '${D}') p,
      (select count(*)::int from public.transactions where user_id = '${D}') t`)).rows[0];
  ok(left.u === 0 && left.p === 0 && left.t === 0, "privacy: deleting the account removes the login, profile and transactions");
  ok((await db.query(`select count(*)::int c from public.financial_audit_log where user_id = '${D}'`)).rows[0].c === 0, "privacy: deleting the account removes the person's audit history");
  await expectError(`delete from public.financial_audit_log where user_id = '${A}'`, "privacy: the audit log stays append-only for everyone else");
  ok((await db.query(`select count(*)::int c from auth.users where id = '${A}'`)).rows[0].c === 1, "privacy: deleting one account leaves other people alone");
}

// =====================================================================
// Work in own words (20261210000200)
// =====================================================================
{
  await as(A, `update public.profiles set work_description = 'Mehendi artist at weddings', work_profile = 'service' where id = '${A}'`);
  const w = (await as(A, `select work_description, work_profile::text wp from public.profiles where id = '${A}'`)).rows[0];
  ok(w.work_description === "Mehendi artist at weddings" && w.wp === "service", "work: own words saved next to the work type");
  await asError(A, `update public.profiles set work_description = '${"x".repeat(81)}' where id = '${A}'`, "work: description longer than 80 characters is refused");
  await asError(A, `update public.profiles set work_description = '' where id = '${A}'`, "work: empty description is refused (use null)");
  const other = (await as(B, `update public.profiles set work_description = 'hacked' where id = '${A}' returning id`)).rows.length;
  ok(other === 0, "work: another person cannot change someone's work");
  const cfg = (await db.query(`select short_max_calls, daily_max_calls from public.edge_function_rate_limit_configs where function_name = 'understand-work'`)).rows[0];
  ok(cfg && cfg.short_max_calls === 15 && cfg.daily_max_calls === 60, "work: understand-work is rate limited");
  await db.exec(`reset role;`);
}

// =====================================================================
// Slow-week money withdrawals (20261210000300)
// =====================================================================
{
  const leanGoalRes = await as(
    A,
    `insert into public.wish_goals (user_id, title, target_amount, category) values ('${A}', 'Slow-week money', 2100.00, 'lean_week') returning id`
  );
  const leanGoalId = leanGoalRes.rows[0].id;
  await as(A, `insert into public.wish_contributions (goal_id, user_id, amount) values ('${leanGoalId}', '${A}', 1400.00)`);

  await asError(A, `insert into public.wish_withdrawals (goal_id, user_id, amount) values ('${leanGoalId}', '${A}', 100.00)`, "withdraw: direct INSERT into wish_withdrawals is rejected");
  await asError(A, `select * from public.withdraw_from_wish_goal('${leanGoalId}', 0, 'zero')`, "withdraw: amount must be > 0");
  await asError(A, `select * from public.withdraw_from_wish_goal('${leanGoalId}', -100, 'neg')`, "withdraw: negative amount rejected");
  await asError(A, `select * from public.withdraw_from_wish_goal('${leanGoalId}', 1500.00, 'too much')`, "withdraw: cannot withdraw more than saved");
  await asError(B, `select * from public.withdraw_from_wish_goal('${leanGoalId}', 100.00, 'steal')`, "withdraw: B cannot touch A's goal");

  await as(A, `select * from public.withdraw_from_wish_goal('${leanGoalId}', 800.00, 'Short week')`);
  const afterWithdraw = (await as(A, `select saved_amount from public.wish_goals where id = '${leanGoalId}'`)).rows[0];
  ok(Number(afterWithdraw.saved_amount) === 600, "withdraw: saved_amount decreases exactly (1400 - 800 = 600)");

  // Subsequent contribution must keep the prior withdrawal subtracted
  await as(A, `insert into public.wish_contributions (goal_id, user_id, amount) values ('${leanGoalId}', '${A}', 200.00)`);
  const afterContrib = (await as(A, `select saved_amount from public.wish_goals where id = '${leanGoalId}'`)).rows[0];
  ok(Number(afterContrib.saved_amount) === 800, "withdraw: subsequent contribution nets out prior withdrawals (600 + 200 = 800)");

  const bWd = await as(B, `select * from public.wish_withdrawals`);
  ok(bWd.rows.length === 0, "withdraw: B cannot read A's withdrawals");
  await db.exec(`reset role;`);
}

// =====================================================================
// Loans with kisht (20261211000100)
// =====================================================================
{
  const loan = (await as(A, `select * from public.create_loan('Bajaj Finance', 'finance', 'Bike', 320000, 12, '2027-01-31', 'month', '2026-12-05')`)).rows[0];
  ok(loan && loan.status === "active" && loan.user_id === A, "loans: create_loan makes an active loan owned by A");
  const rows = (await as(A, `select amount, due_date::text d, kind, status, repeat_unit, category from public.commitments where loan_id = '${loan.id}' order by due_date`)).rows;
  ok(rows.length === 12, "loans: 12 kisht rows created");
  ok(rows.every((r) => Number(r.amount) === 3200 && r.kind === "debt" && r.status === "upcoming" && r.repeat_unit === null && r.category === "emi"), "loans: kisht are ₹3,200, kind debt, upcoming, non-repeating, category emi");
  ok(rows[0].d === "2027-01-31" && rows[1].d === "2027-02-28" && rows[2].d === "2027-03-31", "loans: monthly dates do not drift (31 Jan -> 28 Feb -> 31 Mar)");
  const left = (await as(A, `select sum(amount)::numeric s, count(*)::int c from public.commitments where loan_id = '${loan.id}' and status = 'upcoming'`)).rows[0];
  ok(Number(left.s) === 38400 && left.c === 12, "loans: ₹38,400 left, 12 kisht left (derived)");

  const weekly = (await as(A, `select * from public.create_loan('KreditBee', 'app', 'App loan', 150000, 3, '2026-12-14', 'week')`)).rows[0];
  const wd = (await as(A, `select due_date::text d from public.commitments where loan_id = '${weekly.id}' order by due_date`)).rows.map((r) => r.d);
  ok(wd.join(",") === "2026-12-14,2026-12-21,2026-12-28", "loans: weekly kisht step by 7 days");

  await asError(A, `select * from public.create_loan('X', 'bank', 'Y', 320000, 0, '2027-01-05')`, "loans: 0 kisht left refused");
  await asError(A, `select * from public.create_loan('X', 'bank', 'Y', 320000, 121, '2027-01-05')`, "loans: more than 120 kisht refused");
  await asError(A, `select * from public.create_loan('X', 'bank', 'Y', 100000001, 2, '2027-01-05')`, "loans: kisht above ₹10 lakh refused");
  await asError(A, `select * from public.create_loan('X', 'shark', 'Y', 1000, 2, '2027-01-05')`, "loans: unknown lender kind refused");

  // paid_on follows status
  const first = (await as(A, `select id from public.commitments where loan_id = '${loan.id}' order by due_date limit 1`)).rows[0].id;
  await as(A, `select public.close_commitment_occurrence('${first}', 'paid', false)`);
  const paid = (await as(A, `select status, paid_on from public.commitments where id = '${first}'`)).rows[0];
  ok(paid.status === "paid" && paid.paid_on !== null, "loans: paying a kisht sets paid_on");
  const after = (await as(A, `select count(*)::int c from public.commitments where loan_id = '${loan.id}' and status = 'upcoming'`)).rows[0].c;
  ok(after === 11, "loans: 11 kisht left after paying one (no extra row created)");
  await as(A, `update public.commitments set status = 'upcoming' where id = '${first}'`);
  const undone = (await as(A, `select paid_on from public.commitments where id = '${first}'`)).rows[0];
  ok(undone.paid_on === null, "loans: moving a kisht back to upcoming clears paid_on");

  // Isolation
  ok((await as(B, `select * from public.loans`)).rows.length === 0, "loans: B cannot read A's loans");
  ok((await as(B, `select * from public.commitments where loan_id = '${loan.id}'`)).rows.length === 0, "loans: B cannot read A's kisht");
  ok((await as(B, `update public.loans set lender_name = 'hacked' where id = '${loan.id}' returning id`)).rows.length === 0, "loans: B cannot change A's loan");
  await asError(B, `select * from public.close_loan('${loan.id}')`, "loans: B cannot close A's loan");
  await asError(B, `insert into public.commitments (title, amount, due_date, kind, loan_id) values ('x', 10, '2027-01-01', 'debt', '${loan.id}')`, "loans: B cannot attach a kisht to A's loan");

  // Convert an existing repeating Debt / EMI bill
  const bill = (await as(A, `insert into public.commitments (title, amount, due_date, kind, repeat_unit, repeat_every, series_id, series_start) values ('Phone EMI', 1500, '2027-01-10', 'debt', 'month', 1, gen_random_uuid(), '2027-01-10') returning id`)).rows[0].id;
  const conv = (await as(A, `select * from public.convert_commitment_to_loan('${bill}', 'Bajaj Finserv', 'finance', 4)`)).rows[0];
  const cr = (await as(A, `select id, due_date::text d, repeat_unit, series_id from public.commitments where loan_id = '${conv.id}' order by due_date`)).rows;
  ok(cr.length === 4 && cr[0].id === bill && cr[0].repeat_unit === null && cr[0].series_id === null, "loans: converted bill becomes kisht 1 with its repeat cleared");
  ok(cr.map((r) => r.d).join(",") === "2027-01-10,2027-02-10,2027-03-10,2027-04-10", "loans: converted bill gets 3 more monthly kisht");
  await asError(A, `select * from public.convert_commitment_to_loan('${bill}', 'Again', 'finance', 2)`, "loans: a bill already in a loan cannot be converted again");
  const rent = (await as(A, `select id from public.commitments where title = 'Rent' limit 1`)).rows[0].id;
  await asError(A, `select * from public.convert_commitment_to_loan('${rent}', 'Owner', 'other', 2)`, "loans: an ordinary bill (not Debt / EMI) cannot be converted");

  // Close
  const closed = (await as(A, `select * from public.close_loan('${weekly.id}')`)).rows[0];
  const wleft = (await as(A, `select count(*)::int c from public.commitments where loan_id = '${weekly.id}' and status = 'upcoming'`)).rows[0].c;
  ok(closed.status === "closed" && wleft === 0, "loans: close_loan cancels the remaining kisht");

  // Audit + export
  const audit = (await db.query(`select count(*)::int c from public.financial_audit_log where entity_type = 'loan' and entity_id = '${loan.id}'`)).rows[0].c;
  ok(audit >= 1, "loans: loan changes are written to the audit log");
  const exp = (await as(A, `select public.export_my_data() j`)).rows[0].j;
  ok(Array.isArray(exp.loans) && exp.loans.length === 3, "loans: Download my data includes loans");
  const hasPriv = (await db.query(`select has_function_privilege('authenticated', 'public.commitments_track_paid_on()', 'EXECUTE') p`)).rows[0].p;
  ok(!hasPriv, "loans: users cannot call the paid_on trigger function");
  const anonCreate = (await db.query(`select has_function_privilege('anon', 'public.create_loan(text, text, text, bigint, integer, date, text, date, bigint, integer, integer, text)', 'EXECUTE') p`)).rows[0].p;
  ok(!anonCreate, "loans: anon cannot call create_loan");

  // Loan details (20261211000200): principal, total kisht, rate as quoted
  const d = (await as(A, `select * from public.create_loan('Bajaj Finance', 'finance', 'Scooter', 400000, 24, '2027-01-05', 'month', null, 8000000, 24, 1000, 'flat')`)).rows[0];
  ok(Number(d.principal_paise) === 8000000 && d.total_kisht === 24 && d.interest_rate_bp === 1000 && d.rate_type === "flat", "loan details: create_loan saves principal, total kisht and the quoted rate");
  await asError(A, `select * from public.create_loan('X', 'bank', 'Y', 300000, 24, '2027-01-05', 'month', null, 8000000, 24)`, "loan details: kisht adding up to less than the amount borrowed is refused");
  await asError(A, `select * from public.create_loan('X', 'bank', 'Y', 400000, 24, '2027-01-05', 'month', null, 8000000, 12)`, "loan details: total kisht below kisht left is refused");
  await asError(A, `select * from public.create_loan('X', 'bank', 'Y', 400000, 24, '2027-01-05', 'month', null, null, null, 1000, null)`, "loan details: a rate without flat / reducing is refused");
  await asError(A, `select * from public.create_loan('X', 'bank', 'Y', 400000, 24, '2027-01-05', 'month', null, null, null, 10001, 'flat')`, "loan details: a rate above 100% is refused");
  const zero = (await as(A, `select * from public.create_loan('Dealer', 'finance', 'Phone', 250000, 6, '2027-01-05', 'month', null, 1500000, 6, 0, 'flat')`)).rows[0];
  ok(zero.interest_rate_bp === 0, "loan details: a 0% scheme where kisht equal the amount borrowed is allowed");

  const plain = (await as(A, `select * from public.create_loan('SBI', 'bank', 'Bike 2', 376600, 24, '2027-01-05')`)).rows[0];
  ok(plain.principal_paise === null && plain.rate_type === null, "loan details: details stay optional");
  const set = (await as(A, `select * from public.set_loan_details('${plain.id}', 8000000, 24, 1200, 'reducing')`)).rows[0];
  ok(Number(set.principal_paise) === 8000000 && set.rate_type === "reducing", "loan details: set_loan_details adds details to an existing loan");
  await asError(A, `select * from public.set_loan_details('${plain.id}', 9500000, 24, null, null)`, "loan details: set_loan_details checks the kisht cover the amount borrowed");
  await asError(B, `select * from public.set_loan_details('${plain.id}', 100, 24, null, null)`, "loan details: B cannot change A's loan details");
  const cleared = (await as(A, `select * from public.set_loan_details('${plain.id}', null, null, null, null)`)).rows[0];
  ok(cleared.principal_paise === null && cleared.interest_rate_bp === null, "loan details: details can be cleared");
  const anonSet = (await db.query(`select has_function_privilege('anon', 'public.set_loan_details(uuid, bigint, integer, integer, text)', 'EXECUTE') p`)).rows[0].p;
  ok(!anonSet, "loan details: anon cannot call set_loan_details");
  await db.exec(`reset role;`);
}

// Money moved between own cash and bank (20261212000100): not income, not spending.
{
  const T1 = "aaaaaaaa-0000-4000-8000-000000000001";
  const txBefore = (await as(A, `select count(*)::int c from public.transactions`)).rows[0].c;
  await as(A, `insert into public.money_transfers (id, from_account, to_account, amount, source) values ('${T1}', 'bank', 'cash', 500, 'voice')`);
  const mine = (await as(A, `select user_id, transfer_date from public.money_transfers`)).rows;
  ok(mine.length === 1 && mine[0].user_id === A, "transfers: user_id comes from auth.uid()");
  ok(mine[0].transfer_date !== null, "transfers: date defaults to today in India");
  ok((await as(B, `select count(*)::int c from public.money_transfers`)).rows[0].c === 0, "transfers: B cannot see A's transfers");
  await asError(A, `insert into public.money_transfers (id, from_account, to_account, amount) values ('${T1}', 'bank', 'cash', 500)`, "transfers: the same id twice is refused (23505, idempotent retry returns the first)");
  await asError(A, `insert into public.money_transfers (from_account, to_account, amount) values ('cash', 'cash', 100)`, "transfers: from and to must differ");
  await asError(A, `insert into public.money_transfers (from_account, to_account, amount) values ('wallet', 'cash', 100)`, "transfers: only cash and bank");
  await asError(A, `insert into public.money_transfers (from_account, to_account, amount) values ('bank', 'cash', 0)`, "transfers: amount must be above zero");
  await asError(A, `insert into public.money_transfers (from_account, to_account, amount) values ('bank', 'cash', 1000000.01)`, "transfers: at most Rs 10 lakh");
  await asError(B, `insert into public.money_transfers (user_id, from_account, to_account, amount) values ('${A}', 'bank', 'cash', 100)`, "transfers: B cannot write a transfer for A");
  await asError(A, `update public.money_transfers set amount = 900 where id = '${T1}'`, "transfers: a transfer is never edited");
  ok((await as(A, `select count(*)::int c from public.transactions`)).rows[0].c === txBefore, "transfers: a transfer creates no income or spending");
  const audit = (await db.query(`select count(*)::int c from public.financial_audit_log where entity_type = 'money_transfer'`)).rows[0].c;
  ok(audit === 1, "transfers: each transfer is written to the audit log");
  const exp = (await as(A, `select public.export_my_data() d`)).rows[0].d;
  ok(Array.isArray(exp.money_transfers) && exp.money_transfers.length === 1, "transfers: included in download my data");
  await as(A, `delete from public.money_transfers where id = '${T1}'`);
  ok((await as(A, `select count(*)::int c from public.money_transfers`)).rows[0].c === 0, "transfers: A can delete their own transfer");
  await db.exec(`reset role;`);
}

// ---------- learned daily essentials ----------
{
  const before = (await as(A, `select daily_living_estimate, daily_work_estimate from public.profiles where id = '${A}'`)).rows[0];
  const src = (await as(A, `select essentials_source from public.profiles where id = '${A}'`)).rows[0].essentials_source;
  ok(src === "auto", "essentials_source defaults to auto");
  await as(A, `update public.profiles set learned_daily_living = 92.50, learned_daily_work = 0, learned_days = 20, learned_at = now() where id = '${A}'`);
  const after = (await as(A, `select daily_living_estimate, daily_work_estimate, learned_daily_living from public.profiles where id = '${A}'`)).rows[0];
  ok(Number(after.learned_daily_living) === 92.5, "learned daily living is stored");
  ok(String(after.daily_living_estimate) === String(before.daily_living_estimate) && String(after.daily_work_estimate) === String(before.daily_work_estimate),
    "storing learned values leaves the onboarding answers unchanged");
  let bad = false;
  try { await as(A, `update public.profiles set learned_daily_living = -1 where id = '${A}'`); } catch { bad = true; }
  ok(bad, "negative learned value rejected");
  bad = false;
  try { await as(A, `update public.profiles set essentials_source = 'guess' where id = '${A}'`); } catch { bad = true; }
  ok(bad, "unknown essentials_source rejected");
  await as(B, `update public.profiles set learned_daily_living = 1 where id = '${A}'`);
  const still = (await as(A, `select learned_daily_living from public.profiles where id = '${A}'`)).rows[0];
  ok(Number(still.learned_daily_living) === 92.5, "another user cannot change my learned values");
}

// ---------- udhaar keeps cash or bank ----------
{
  const P = "33333333-0000-0000-0000-000000000001";
  await as(A, `insert into public.people (id, name) values ('${P}', 'Uday')`);
  await as(A, `insert into public.peer_debts (id, person_id, direction, total_amount_paise, remaining_amount_paise, status, money_method)
    values ('33333333-0000-0000-0000-000000000002', '${P}', 'you_owe', 50000, 50000, 'active', 'bank')`);
  const row = (await as(A, `select money_method from public.peer_debts where id = '33333333-0000-0000-0000-000000000002'`)).rows[0];
  ok(row.money_method === "bank", "udhaar: money_method saved as bank");
  await as(A, `insert into public.peer_debts (id, person_id, direction, total_amount_paise, remaining_amount_paise, status)
    values ('33333333-0000-0000-0000-000000000003', '${P}', 'they_owe', 20000, 20000, 'active')`);
  const old = (await as(A, `select money_method from public.peer_debts where id = '33333333-0000-0000-0000-000000000003'`)).rows[0];
  ok(old.money_method === null, "udhaar: not said stays null (not marked)");
  await asError(A, `insert into public.peer_debts (id, person_id, direction, total_amount_paise, remaining_amount_paise, status, money_method)
    values ('33333333-0000-0000-0000-000000000004', '${P}', 'you_owe', 100, 100, 'active', 'upi')`, "udhaar: money_method other than cash/bank rejected");
  await db.exec(`reset role;`);
}

// ---------- complete export + private crash reports ----------
{
  await as(A, `insert into public.app_errors (kind, message, route, platform) values ('render', 'Cannot read x of undefined', '/activity', 'android')`);
  ok((await as(A, `select count(*)::int c from public.app_errors`)).rows[0].c === 1, "app_errors: a person can save a crash report");
  ok((await as(B, `select count(*)::int c from public.app_errors`)).rows[0].c === 0, "app_errors: another person cannot read it");
  await asError(B, `insert into public.app_errors (user_id, kind, message) values ('${A}', 'error', 'x')`, "app_errors: cannot write a report for someone else");
  await asError(A, `insert into public.app_errors (kind, message) values ('error', '${"x".repeat(501)}')`, "app_errors: message capped at 500 characters");
  await asError(A, `insert into public.app_errors (kind, message) values ('weird', 'x')`, "app_errors: unknown kind rejected");
  for (let i = 0; i < 40; i++) await as(A, `insert into public.app_errors (kind, message) values ('error', 'loop ${i}')`);
  const capped = (await as(A, `select count(*)::int c from public.app_errors`)).rows[0].c;
  ok(capped === 30, `app_errors: at most 30 per hour (got ${capped})`);
  await expectError(`set role anon; insert into public.app_errors (kind, message) values ('error', 'x')`, "app_errors: anon cannot write");
  await db.exec(`reset role;`);
  const exp = (await as(A, `select public.export_my_data() d`)).rows[0].d;
  ok(["invoices", "invoice_items", "invoice_settlements", "wish_goals", "wish_contributions", "wish_withdrawals", "app_errors"].every((k) => Array.isArray(exp[k])),
    "export: includes invoices, wish goals and crash reports");
  ok(exp.app_errors.length === 30 && exp.format === 2, "export: crash reports are in the person's own download");
  await db.exec(`reset role;`);
}

// ---- Group shares settled together, with how the money moved ----
{
  const ravi = (await as(A, `insert into public.people (name) values ('Group Ravi') returning id`)).rows[0].id;
  const grp = (await as(A, `insert into public.expense_groups (name) values ('Lunch trip') returning id`)).rows[0].id;
  const ids = [];
  for (const [desc, amt] of [["Food", 60000], ["Travel", 24000]]) {
    const ex = (await as(A, `insert into public.group_expenses (group_id, description, total_amount_paise, paid_by_self, paid_by_person_id, split_type)
      values ('${grp}', '${desc}', ${amt}, false, '${ravi}', 'equal') returning id`)).rows[0].id;
    ids.push((await as(A, `insert into public.group_expense_splits (group_expense_id, is_self, direction, share_amount_paise, remaining_amount_paise)
      values ('${ex}', true, 'you_owe', ${amt / 2}, ${amt / 2}) returning id`)).rows[0].id);
  }
  await asError(A, `insert into public.group_settlements (group_expense_split_id, direction, amount_paise, payment_mode) values ('${ids[0]}', 'repayment_out', 100, 'cheque')`,
    "group settle: payment mode must be cash, upi or bank");
  await as(A, `insert into public.group_settlements (group_expense_split_id, direction, amount_paise, payment_mode)
    values ('${ids[0]}', 'repayment_out', 30000, 'upi'), ('${ids[1]}', 'repayment_out', 12000, 'upi')`);
  const after = (await as(A, `select status, remaining_amount_paise r from public.group_expense_splits where id in ('${ids[0]}', '${ids[1]}')`)).rows;
  ok(after.length === 2 && after.every((x) => x.status === "settled" && Number(x.r) === 0), "group settle: one insert settles both shares");
  const modes = (await as(A, `select payment_mode from public.group_settlements where group_expense_split_id in ('${ids[0]}', '${ids[1]}')`)).rows;
  ok(modes.length === 2 && modes.every((x) => x.payment_mode === "upi"), "group settle: how it was paid is kept");
  await db.exec(`reset role;`);
}

// ---- Guard: every table in public keeps row-level security on ----
{
  await db.exec(`reset role;`);
  const open = (await db.query(`select tablename from pg_tables where schemaname = 'public' and not rowsecurity order by 1`)).rows.map((r) => r.tablename);
  ok(open.length === 0, `rls: every public table has row-level security on${open.length ? ` (missing: ${open.join(", ")})` : ""}`);
  const tts = (await db.query(`select short_max_calls, daily_max_calls from public.edge_function_rate_limit_configs where function_name = 'speak-tts'`)).rows[0];
  ok(tts && tts.short_max_calls === 15 && tts.daily_max_calls === 40, "rate limit: speak-tts (paid voice) has a bucket (15 per 10 min, 40 a day)");
  const free = (await db.query(`select short_max_calls, daily_max_calls from public.edge_function_rate_limit_configs where function_name = 'speak-tts-free'`)).rows[0];
  ok(free && free.short_max_calls === 60 && free.daily_max_calls === 600, "rate limit: speak-tts-free (Bhashini) has a bucket (60 per 10 min, 600 a day)");
  const fill = (await db.query(`select short_max_calls, daily_max_calls from public.edge_function_rate_limit_configs where function_name = 'speak-tts-cachefill'`)).rows[0];
  ok(fill && fill.short_max_calls === 20 && fill.daily_max_calls === 80, "rate limit: speak-tts-cachefill (new saved prompts) has a bucket (20 per 10 min, 80 a day)");
  const ask = (await db.query(`select short_max_calls, daily_max_calls from public.edge_function_rate_limit_configs where function_name = 'speak-tts-prompt'`)).rows[0];
  ok(ask && ask.short_max_calls === 40 && ask.daily_max_calls === 200, "rate limit: speak-tts-prompt (Sarvam for questions with amounts) has a bucket (40 per 10 min, 200 a day)");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
