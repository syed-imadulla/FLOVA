-- =====================================================================
-- Migration: 20261203000200_repeating_commitments.sql
-- Phase C: repeating bills (rent every month, school fees every term,
-- EMIs, yearly festivals).
--
-- Model: each real occurrence is one commitments row. Rows of the same
-- repeating bill share a series_id. Only the next unpaid occurrence is
-- stored; the app projects later ones for planning without writing them.
-- When an occurrence is paid (or skipped), close_commitment_occurrence()
-- closes it and creates the next one in the same transaction, so a bill
-- is never counted twice and a double tap never creates two next rows.
--
-- Additive only: existing rows keep repeat_unit = null (one-time bills).
-- =====================================================================

alter table public.commitments
  add column if not exists repeat_unit text,
  add column if not exists repeat_every smallint,
  add column if not exists series_id uuid,
  add column if not exists series_start date;

alter table public.commitments drop constraint if exists commitments_repeat_rule;
alter table public.commitments add constraint commitments_repeat_rule check (
  (repeat_unit is null and repeat_every is null)
  or (
    repeat_unit in ('week', 'month', 'year')
    and repeat_every between 1 and 12
    and series_id is not null
    and series_start is not null
  )
);

-- One row per date within a series (makes "create next" idempotent).
create unique index if not exists commitments_series_due_uq
  on public.commitments (user_id, series_id, due_date)
  where series_id is not null;

-- ---------------------------------------------------------------------
-- Next due date after p_after, counted from the series start so month-end
-- dates do not drift (31 Jan -> 28 Feb -> 31 Mar, not 28 Mar).
-- ---------------------------------------------------------------------
create or replace function public.commitment_next_due(
  p_series_start date,
  p_unit text,
  p_every smallint,
  p_after date
)
returns date
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_n integer := 1;
  v_step interval;
  v_next date;
begin
  if p_unit not in ('week', 'month', 'year') or p_every is null or p_every < 1 then
    raise exception 'Invalid repeat rule';
  end if;
  v_step := case p_unit
    when 'week' then make_interval(weeks => p_every)
    when 'month' then make_interval(months => p_every)
    else make_interval(years => p_every)
  end;
  loop
    v_next := (p_series_start + v_step * v_n)::date;
    exit when v_next > p_after;
    v_n := v_n + 1;
    if v_n > 5000 then
      raise exception 'Repeat rule did not reach a future date';
    end if;
  end loop;
  return v_next;
end;
$$;

-- ---------------------------------------------------------------------
-- Close one occurrence (paid or cancelled). For a repeating bill, also
-- create the next occurrence when p_create_next is true. Cancelling with
-- p_create_next = false stops the series.
-- ---------------------------------------------------------------------
create or replace function public.close_commitment_occurrence(
  p_id uuid,
  p_status public.commitment_status,
  p_create_next boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_row public.commitments%rowtype;
  v_next_due date;
  v_next_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;
  if p_status not in ('paid', 'cancelled') then
    raise exception 'Status must be paid or cancelled';
  end if;

  select * into v_row
    from public.commitments
   where id = p_id and user_id = v_user_id
   for update;
  if not found then
    raise exception 'Commitment not found';
  end if;

  update public.commitments set status = p_status where id = v_row.id;

  if v_row.repeat_unit is not null and p_create_next then
    v_next_due := public.commitment_next_due(v_row.series_start, v_row.repeat_unit, v_row.repeat_every, v_row.due_date);
    insert into public.commitments (
      user_id, title, amount, due_date, category, kind, status,
      repeat_unit, repeat_every, series_id, series_start
    ) values (
      v_user_id, v_row.title, v_row.amount, v_next_due, v_row.category, v_row.kind, 'upcoming',
      v_row.repeat_unit, v_row.repeat_every, v_row.series_id, v_row.series_start
    )
    on conflict (user_id, series_id, due_date) where series_id is not null do nothing
    returning id into v_next_id;

    if v_next_id is null then
      select id into v_next_id
        from public.commitments
       where user_id = v_user_id and series_id = v_row.series_id and due_date = v_next_due;
    end if;
  end if;

  return jsonb_build_object('closed_id', v_row.id, 'status', p_status, 'next_id', v_next_id, 'next_due', v_next_due);
end;
$$;

revoke all on function public.commitment_next_due(date, text, smallint, date) from public, anon;
grant execute on function public.commitment_next_due(date, text, smallint, date) to authenticated;
revoke all on function public.close_commitment_occurrence(uuid, public.commitment_status, boolean) from public, anon;
grant execute on function public.close_commitment_occurrence(uuid, public.commitment_status, boolean) to authenticated;
