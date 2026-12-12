-- FLOVA | Udhaar keeps where the money went: cash or bank (UPI counts as bank).
-- Borrowed money that came as cash adds to cash; lent money paid from the bank leaves the bank.
-- Optional and additive: existing rows stay null ("not marked"), so no balance changes for past entries.
alter table public.peer_debts
  add column if not exists money_method text
  check (money_method is null or money_method in ('cash', 'bank'));

comment on column public.peer_debts.money_method is
  'Where the borrowed/lent money moved when the udhaar was made: cash or bank. Null = not said.';
