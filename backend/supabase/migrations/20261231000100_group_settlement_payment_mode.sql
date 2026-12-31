-- FLOVA | Group repayments keep how the money moved: cash, UPI or bank (UPI counts as bank).
-- Paying back a group share in cash leaves cash; by UPI or bank it leaves the bank, the same as
-- personal udhaar. Optional and additive: existing rows stay null ("not marked"), so past
-- balances do not change.
alter table public.group_settlements
  add column if not exists payment_mode text
  check (payment_mode is null or payment_mode in ('cash', 'upi', 'bank'));

comment on column public.group_settlements.payment_mode is
  'How the group share was paid back or received: cash, upi or bank. Null = not said.';
