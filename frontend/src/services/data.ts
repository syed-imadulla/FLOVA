// Data services (owner: M1). Every call runs as the signed-in user; RLS on the
// database guarantees users only ever touch their own rows. Inputs are in paise.
import { supabase, unwrap } from "../lib/supabase";
import { haptic } from "../native/haptics";
import { assertPaise, paiseToRupeeString, toPaise, toPaiseOrNull } from "../lib/money";
import { LIMIT_ERROR_MESSAGE, MAX_TRANSACTION_LIMIT_PAISE } from "../lib/limits";
import { isoTimestampToLocalDate, todayLocalISO } from "../data/dates";
import { expandUpcomingCommitments } from "./recurrence";
import { shiftISODate } from "../app/weekChartModel";
import {
  learnDailyEssentials, learnedEssentialsChanged, resolveDailyEssentials, type EssentialsTx,
} from "../engine/spendingIntelligence";
import type {
  ActivityItem, BalanceCheckin, Commitment, CommitmentKind, CommitmentStatus,
  DebtSettlementEngineItem, ExtractedReceiptCandidate,
  GroupSettlementEngineItem, GroupSplitEngineItem, ISODate, MoneyAccount, MoneyTransfer,
  NewBalanceCheckin, NewCommitment, NewPayout, NewTransaction,
  Paise, PaymentMethod, Payout, PayoutStatus, PeerDebtEngineItem, Profile, ProfileUpdate,
  RunwayInput, Transaction, VoiceTransactionCandidate,
} from "../types/contracts";

const money = (p: number | null | undefined) => (p === null || p === undefined ? p : paiseToRupeeString(p));

// ---------- profile ----------
export async function getMyProfile(): Promise<Profile> {
  return unwrap(await supabase.from("profiles").select("*").single(), "Load profile");
}

export async function updateMyProfile(userId: string, patch: ProfileUpdate): Promise<Profile> {
  const row: Record<string, unknown> = { ...patch };
  if ("daily_living_estimate" in patch) row.daily_living_estimate = money(patch.daily_living_estimate);
  if ("daily_work_estimate" in patch) row.daily_work_estimate = money(patch.daily_work_estimate);
  if ("safe_runway_buffer" in patch) row.safe_runway_buffer = money(patch.safe_runway_buffer);
  return unwrap(await supabase.from("profiles").update(row).eq("id", userId).select().single(), "Save profile");
}

// ---------- balance check-ins ----------
export async function addCheckin(c: NewBalanceCheckin): Promise<BalanceCheckin> {
  const saved = unwrap<BalanceCheckin>(await supabase.from("balance_checkins").insert({
    cash_amount: money(c.cash), bank_amount: money(c.bank), not_mine_amount: money(c.notMine ?? 0),
    note: c.note ?? null, ...(c.checkedAt ? { checked_at: c.checkedAt } : {}),
  }).select().single(), "Save balance check-in");
  haptic("success");
  return saved;
}

export async function getLatestCheckin(): Promise<BalanceCheckin | null> {
  const { data, error } = await supabase.from("balance_checkins").select("*")
    .order("checked_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(`Load balance check-in failed: ${error.message}`);
  return data;
}

// ---------- transactions ----------
export async function addTransaction(t: NewTransaction): Promise<Transaction> {
  if (t.amount > MAX_TRANSACTION_LIMIT_PAISE) {
    throw new Error(LIMIT_ERROR_MESSAGE);
  }
  const ownership = t.ownership ?? "mine";
  if (t.type === "expense" && ownership === "mine" && !t.expenseType) {
    throw new Error("Choose whether this expense is living or work.");
  }
  // Idempotency: Ensure a client-generated UUID is always present and retained on t for retries
  if (!t.id) {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      t.id = crypto.randomUUID();
    } else {
      throw new Error("Client UUID generator is unavailable; cannot perform idempotent insert.");
    }
  }

  const expectedExpenseType = t.type === "expense" && ownership === "mine" ? t.expenseType : null;
  const expectedInflowCategory = t.type === "income" && ownership === "mine" ? (t.inflowCategory ?? null) : null;
  const insertRes = await supabase.from("transactions").insert({
    id: t.id,
    type: t.type, amount: money(t.amount), category: t.category ?? "other", description: t.description ?? null,
    expense_type: expectedExpenseType,
    ...(expectedInflowCategory ? { inflow_category: expectedInflowCategory } : {}),
    ...(t.paymentMethod ? { payment_method: t.paymentMethod } : {}),
    ...(t.receiptPath ? { receipt_path: t.receiptPath } : {}),
    ownership, payout_id: t.payoutId ?? null, source: t.source ?? "manual",
    ...(t.date ? { transaction_date: t.date } : {}),
  }).select().single();

  if (insertRes.error) {
    const err = insertRes.error;
    const isPkeyViolation =
      (err.code === "23505" || err.message?.includes("23505")) &&
      (err.message?.includes("transactions_pkey") || err.details?.includes("transactions_pkey"));

    if (isPkeyViolation) {
      // Query existing transaction via authenticated client (RLS enforced)
      const { data: existing, error: fetchErr } = await supabase
        .from("transactions")
        .select("*")
        .eq("id", t.id)
        .maybeSingle();

      if (!fetchErr && existing) {
        const matchesFinancialFields =
          existing.type === t.type &&
          toPaise(existing.amount) === t.amount &&
          existing.ownership === ownership &&
          existing.expense_type === expectedExpenseType &&
          existing.payout_id === (t.payoutId ?? null);

        if (matchesFinancialFields) {
          return existing as Transaction;
        }
        throw new Error("Transaction ID conflict: an existing transaction with this ID has conflicting details.");
      }
    }
  }

  const saved = unwrap(insertRes, "Save transaction");
  haptic("success");
  return saved;
}

export async function listTransactions(opts: { from?: string; to?: string; limit?: number } = {}): Promise<Transaction[]> {
  let q = supabase.from("transactions").select("*")
    .order("transaction_date", { ascending: false }).order("created_at", { ascending: false });
  if (opts.from) q = q.gte("transaction_date", opts.from);
  if (opts.to) q = q.lte("transaction_date", opts.to);
  if (opts.limit) q = q.limit(opts.limit);
  return unwrap(await q, "Load transactions");
}

export async function updateTransaction(id: string, t: Partial<NewTransaction>): Promise<Transaction> {
  const row: Record<string, unknown> = {};
  if (t.type) row.type = t.type;
  if (t.amount !== undefined) row.amount = money(t.amount);
  if (t.category !== undefined) row.category = t.category;
  if (t.description !== undefined) row.description = t.description ? t.description.trim() : null;
  if (t.ownership) row.ownership = t.ownership;
  if (t.date) row.transaction_date = t.date;

  // Determine effective type and ownership to strictly enforce check constraints
  const isIncome = t.type === "income";
  const isNotMine = t.ownership === "not_mine";

  if (isIncome || isNotMine) {
    // Both income and not-mine money must NEVER have expense_type or payout link violations
    row.expense_type = null;
    if (isNotMine) {
      row.payout_id = null;
      row.inflow_category = null;
    } else if ("inflowCategory" in t) {
      row.inflow_category = t.inflowCategory ?? null;
    }
  } else {
    row.inflow_category = null;
    if (t.expenseType !== undefined) {
      row.expense_type = t.expenseType ?? null;
    }
  }

  if ("paymentMethod" in t) {
    row.payment_method = t.paymentMethod ?? null;
  }
  if ("receiptPath" in t) {
    row.receipt_path = t.receiptPath ?? null;
  }

  if (t.payoutId !== undefined && !isNotMine) {
    row.payout_id = t.payoutId;
  }

  return unwrap(await supabase.from("transactions").update(row).eq("id", id).select().single(), "Update transaction");
}

export async function deleteTransaction(id: string): Promise<void> {
  const { error } = await supabase.from("transactions").delete().eq("id", id);
  if (error) throw new Error(`Delete transaction failed: ${error.message}`);
}

// ---------- payouts ----------
export async function addPayout(p: NewPayout): Promise<Payout> {
  return unwrap(await supabase.from("payouts").insert({
    expected_amount: money(p.expected), kind: p.kind ?? "platform_payout", source: p.source ?? null,
    expected_date: p.expectedDate ?? null, status: p.status ?? "scheduled", note: p.note ?? null,
  }).select().single(), "Save payout");
}

export async function listPayouts(): Promise<Payout[]> {
  return unwrap(await supabase.from("payouts").select("*").order("expected_date", { ascending: true, nullsFirst: false }), "Load payouts");
}

/** Record money actually received against a payout. The DB trigger updates received_amount and partial/settled. */
export async function receivePayout(
  payoutId: string,
  amount: number,
  date?: string,
  idempotencyId?: string,
  paymentMethod: PaymentMethod = "bank"
): Promise<Transaction> {
  return addTransaction({
    id: idempotencyId,
    type: "income",
    amount,
    category: "payout",
    inflowCategory: "earned",
    paymentMethod,
    payoutId,
    date,
  });
}

export async function setPayoutStatus(id: string, status: Extract<PayoutStatus, "scheduled" | "estimated" | "unearned" | "cancelled">): Promise<Payout> {
  return unwrap(await supabase.from("payouts").update({ status }).eq("id", id).select().single(), "Update payout");
}

// ---------- commitments ----------
function newSeriesId(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (ch) =>
        (Number(ch) ^ (Math.random() * 16) >> (Number(ch) / 4)).toString(16)
      );
}

/** Columns for a repeat rule; a repeating bill starts a new series on its due date. */
function repeatColumns(repeat: NewCommitment["repeat"], dueDate: string, existing?: Pick<Commitment, "series_id" | "series_start" | "due_date">) {
  if (!repeat) return { repeat_unit: null, repeat_every: null, series_id: existing?.series_id ?? null, series_start: existing?.series_id ? existing.series_start ?? null : null };
  if (!["week", "month", "year"].includes(repeat.unit) || !Number.isInteger(repeat.every) || repeat.every < 1 || repeat.every > 12) {
    throw new Error("Choose how often this bill repeats.");
  }
  const keepSeries = existing?.series_id && existing.due_date === dueDate;
  return {
    repeat_unit: repeat.unit,
    repeat_every: repeat.every,
    series_id: existing?.series_id ?? newSeriesId(),
    // Moving the due date restarts the schedule from the new date.
    series_start: keepSeries ? existing!.series_start ?? dueDate : dueDate,
  };
}

export async function addCommitment(c: NewCommitment): Promise<Commitment> {
  return unwrap(await supabase.from("commitments").insert({
    title: c.title, amount: money(c.amount), due_date: c.dueDate, category: c.category ?? "other", kind: c.kind ?? "bill",
    ...(c.repeat ? repeatColumns(c.repeat, c.dueDate) : {}),
  }).select().single(), "Save commitment");
}

export async function updateCommitment(
  id: string,
  patch: { title: string; amount: Paise; dueDate: ISODate; kind: CommitmentKind; category?: string; repeat?: NewCommitment["repeat"] },
  existing?: Pick<Commitment, "series_id" | "series_start" | "due_date">
): Promise<Commitment> {
  const title = patch.title.trim();
  if (!title) throw new Error("Enter a commitment title.");
  if (!Number.isSafeInteger(patch.amount) || patch.amount <= 0) {
    throw new Error("Commitment amount must be greater than ₹0.");
  }
  if (!patch.dueDate) throw new Error("Choose a due date.");

  return unwrap(
    await supabase
      .from("commitments")
      .update({
        title,
        amount: money(patch.amount),
        due_date: patch.dueDate,
        kind: patch.kind,
        category: patch.category ?? "other",
        ...(patch.repeat !== undefined ? repeatColumns(patch.repeat, patch.dueDate, existing) : {}),
      })
      .eq("id", id)
      .select()
      .single(),
    "Update commitment"
  );
}

export async function listCommitments(status: CommitmentStatus | "all" = "upcoming"): Promise<Commitment[]> {
  let q = supabase.from("commitments").select("*").order("due_date", { ascending: true });
  if (status !== "all") q = q.eq("status", status);
  return unwrap(await q, "Load commitments");
}

/**
 * Closes one bill as paid or cancelled. For a repeating bill the database creates the next one in
 * the same step (unless createNext is false, which stops the series). Safe to call twice.
 */
export async function closeCommitmentOccurrence(
  id: string,
  status: "paid" | "cancelled",
  createNext = true
): Promise<{ closedId: string; nextId: string | null; nextDue: ISODate | null }> {
  const res = await supabase.rpc("close_commitment_occurrence", { p_id: id, p_status: status, p_create_next: createNext });
  const data = unwrap(res, "Update commitment") as { closed_id: string; next_id: string | null; next_due: string | null };
  return { closedId: data.closed_id, nextId: data.next_id ?? null, nextDue: data.next_due ?? null };
}

export async function setCommitmentStatus(id: string, status: CommitmentStatus): Promise<Commitment> {
  return unwrap(await supabase.from("commitments").update({ status }).eq("id", id).select().single(), "Update commitment");
}

// ---------- own cash <-> bank moves ----------
/**
 * Saves a move between the person's own cash and bank / UPI. Not income, not spending.
 * Idempotent on its client id: a retry returns the row already saved.
 */
export async function addMoneyTransfer(t: {
  id?: string;
  from: MoneyAccount;
  to: MoneyAccount;
  amountPaise: Paise;
  date?: ISODate;
  note?: string | null;
  source?: "manual" | "voice";
}): Promise<MoneyTransfer> {
  if (t.from === t.to) throw new Error("A move needs two different places: cash and bank.");
  if (!Number.isInteger(t.amountPaise) || t.amountPaise <= 0) throw new Error("Enter an amount above zero.");
  if (t.amountPaise > 100_000_000) throw new Error("A single move can be at most ₹10,00,000.");
  const id = t.id ?? (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : null);
  if (!id) throw new Error("Client UUID generator is unavailable; cannot perform idempotent insert.");
  const res = await supabase
    .from("money_transfers")
    .insert({
      id,
      from_account: t.from,
      to_account: t.to,
      amount: money(t.amountPaise),
      ...(t.date ? { transfer_date: t.date } : {}),
      note: t.note ?? null,
      source: t.source ?? "manual",
    })
    .select()
    .single();
  if (res.error && (res.error as { code?: string }).code === "23505") {
    return unwrap(await supabase.from("money_transfers").select("*").eq("id", id).single(), "Load move");
  }
  return unwrap(res, "Save move") as MoneyTransfer;
}

/** Moves on or after a date; an empty list when the table is not there yet (older database). */
export async function listMoneyTransfersSince(sinceISO: ISODate): Promise<MoneyTransfer[]> {
  const res = await supabase.from("money_transfers").select("*").gte("transfer_date", sinceISO);
  if (res.error) {
    const code = (res.error as { code?: string }).code;
    if (code === "42P01" || code === "PGRST205") return [];
    throw new Error(`Load moves: ${res.error.message}`);
  }
  return (res.data ?? []) as MoneyTransfer[];
}

// ---------- one call that feeds M3's runway engine ----------
/** Loads everything the engine needs, converted to paise. Missing data stays null (never silently 0). */
/** Own money coming in since a date: only the columns slow-period learning needs (light query). */
export async function listIncomeSince(fromISO: ISODate): Promise<Transaction[]> {
  const { data, error } = await supabase.from("transactions")
    .select("type, amount, ownership, inflow_category, transaction_date")
    .eq("type", "income")
    .gte("transaction_date", fromISO);
  if (error || !Array.isArray(data)) return [];
  return data as Transaction[];
}

// ---------- learned daily essentials ----------
export interface LearnedEssentialsValue {
  livingPaise: Paise | null;
  workPaise: Paise | null;
  days: number | null;
}

/**
 * The learned home and work averages for this profile. Recomputed at most once a day (only
 * completed days count, so nothing new can be learned later the same day) and stored only when
 * they move by 5% or more. Never touches the onboarding answers. Returns null when the learned
 * columns do not exist yet (migration not applied).
 */
export async function refreshLearnedEssentials(profile: Profile, todayISO: ISODate = todayLocalISO()): Promise<LearnedEssentialsValue | null> {
  if (!("essentials_source" in profile)) return null;
  const stored: LearnedEssentialsValue = {
    livingPaise: toPaiseOrNull(profile.learned_daily_living ?? null),
    workPaise: toPaiseOrNull(profile.learned_daily_work ?? null),
    days: profile.learned_days ?? null,
  };
  if (profile.learned_at && isoTimestampToLocalDate(profile.learned_at) === todayISO) return stored;

  const { data, error } = await supabase.from("transactions")
    .select("type, amount, ownership, expense_type, category, transaction_date")
    .gte("transaction_date", shiftISODate(todayISO, -30))
    .lte("transaction_date", shiftISODate(todayISO, -1));
  if (error || !Array.isArray(data)) return stored;

  const txs: EssentialsTx[] = (data as Transaction[]).map((t) => ({
    type: t.type, amountPaise: toPaise(t.amount), date: t.transaction_date,
    ownership: t.ownership, expenseType: t.expense_type, category: t.category,
  }));
  const learned = learnDailyEssentials(txs, todayISO);
  const next: LearnedEssentialsValue = { livingPaise: learned.livingPaise, workPaise: learned.workPaise, days: learned.observedDays };

  const row: Record<string, unknown> = { learned_at: new Date().toISOString(), learned_days: Math.min(366, learned.observedDays) };
  const changed = learnedEssentialsChanged(stored, next);
  if (changed) {
    row.learned_daily_living = money(next.livingPaise);
    row.learned_daily_work = money(next.workPaise);
  }
  // Best effort: if saving fails, the values are still used for this load.
  try {
    await supabase.from("profiles").update(row).eq("id", profile.id);
  } catch {
    /* ignore */
  }
  return changed ? next : { ...stored, days: next.days };
}

// A flaky mobile network often fails one request and the next works: try reads again, a little later each time.
const NETWORK_ERROR_RE = /failed to fetch|network|load failed|timed? ?out|fetch failed|ECONNRESET/i;

export async function retryRead<T>(load: () => Promise<T>, waitsMs: number[] = [500, 1500]): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await load();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (attempt >= waitsMs.length || !NETWORK_ERROR_RE.test(msg)) throw e;
      await new Promise((r) => setTimeout(r, waitsMs[attempt]));
    }
  }
}

/** One load at a time: screens asking together share it, so the same nine queries are not sent twice. */
export function sharedInFlight<T>(load: () => Promise<T>): () => Promise<T> {
  let running: Promise<T> | null = null;
  return () => {
    if (!running) running = load().finally(() => { running = null; });
    return running;
  };
}

const loadRunwayInputShared = sharedInFlight(() => retryRead(loadRunwayInputOnce));

export function loadRunwayInput(): Promise<RunwayInput> {
  return loadRunwayInputShared();
}

async function loadRunwayInputOnce(): Promise<RunwayInput> {
  const [profile, checkin] = await Promise.all([getMyProfile(), getLatestCheckin()]);
  const learned = await refreshLearnedEssentials(profile).catch(() => null);
  const statedLiving = toPaiseOrNull(profile.daily_living_estimate);
  const statedWork = toPaiseOrNull(profile.daily_work_estimate);
  const essentials = resolveDailyEssentials({
    stated: { livingPaise: statedLiving, workPaise: statedWork },
    learned,
    prefer: profile.essentials_source === "mine" ? "mine" : "auto",
  });
  const since = checkin ? isoTimestampToLocalDate(checkin.checked_at) : undefined;
  const todayISO = todayLocalISO();
  const [txs, payouts, commitments, peerDebtsRes, settlementsRes, groupSplitsRes, groupSettlementsRes, transfers, paidTodayRes] = await Promise.all([
    // Started together with the other eight (an await here made every other query wait for it).
    since ? supabase.from("transactions").select("*").gte("transaction_date", since).then((r) => unwrap(r, "Load transactions"))
          : Promise.resolve([] as Transaction[]),
    listPayouts(),
    listCommitments("upcoming"),
    supabase.from("peer_debts").select("*, person:people(name)"),
    since ? supabase.from("debt_settlements").select("*").gte("created_at", checkin!.checked_at)
          : Promise.resolve({ data: [], error: null }),
    supabase.from("group_expense_splits").select("*"),
    since ? supabase.from("group_settlements").select("*").gte("created_at", checkin!.checked_at)
          : Promise.resolve({ data: [], error: null }),
    since ? listMoneyTransfersSince(since) : Promise.resolve([] as MoneyTransfer[]),
    // Bills paid today: paying one is not counted against today's spending limit.
    supabase.from("commitments").select("amount").eq("status", "paid").eq("paid_on", todayISO),
  ]);
  const billsPaidToday =
    !paidTodayRes.error && Array.isArray(paidTodayRes.data)
      ? paidTodayRes.data.map((c: { amount: string | number }) => ({ amount: toPaise(c.amount) }))
      : [];

  // Graceful fallback when peer_debts/debt_settlements tables are not yet migrated (v1.0.1 compatibility)
  const peerDebts: PeerDebtEngineItem[] =
    !peerDebtsRes.error && Array.isArray(peerDebtsRes.data)
      ? peerDebtsRes.data.map((d: any) => ({
          id: d.id,
          personId: d.person_id,
          personName: d.person?.name ?? undefined,
          direction: d.direction,
          totalAmountPaise: assertPaise(d.total_amount_paise),
          remainingAmountPaise: assertPaise(d.remaining_amount_paise),
          status: d.status,
          dueDate: d.due_date ?? null,
          moneyMethod: d.money_method === "cash" || d.money_method === "bank" ? d.money_method : null,
          createdAt: d.created_at,
        }))
      : [];

  const debtSettlements: DebtSettlementEngineItem[] =
    !settlementsRes.error && Array.isArray(settlementsRes.data)
      ? settlementsRes.data.map((s: any) => ({
          id: s.id,
          debtId: s.debt_id,
          direction: s.direction,
          amountPaise: assertPaise(s.amount_paise),
          settledAt: s.settled_at,
          createdAt: s.created_at,
          paymentMode: s.payment_mode ?? null,
        }))
      : [];

  const groupSplits: GroupSplitEngineItem[] =
    !groupSplitsRes.error && Array.isArray(groupSplitsRes.data)
      ? groupSplitsRes.data.map((sp: any) => ({
          id: sp.id,
          groupExpenseId: sp.group_expense_id,
          isSelf: Boolean(sp.is_self),
          personId: sp.person_id ?? null,
          direction: sp.direction,
          shareAmountPaise: assertPaise(sp.share_amount_paise),
          remainingAmountPaise: assertPaise(sp.remaining_amount_paise),
          status: sp.status,
          createdAt: sp.created_at,
        }))
      : [];

  const groupSettlements: GroupSettlementEngineItem[] =
    !groupSettlementsRes.error && Array.isArray(groupSettlementsRes.data)
      ? groupSettlementsRes.data.map((gs: any) => ({
          id: gs.id,
          groupExpenseSplitId: gs.group_expense_split_id,
          direction: gs.direction,
          amountPaise: assertPaise(gs.amount_paise),
          settledAt: gs.settled_at,
          createdAt: gs.created_at,
          paymentMode: gs.payment_mode ?? null,
        }))
      : [];

  return {
    profile: {
      workProfile: profile.work_profile,
      payoutPattern: profile.payout_pattern,
      incomeVariability: profile.income_variability,
      handlesCod: profile.handles_cod,
      // Effective daily costs: learned from entries once ready, else the onboarding answer.
      dailyLivingEstimate: essentials.livingPaise,
      dailyWorkEstimate: essentials.workPaise,
      statedDailyLivingEstimate: statedLiving,
      statedDailyWorkEstimate: statedWork,
      learnedDailyLivingEstimate: learned?.livingPaise ?? null,
      learnedDailyWorkEstimate: learned?.workPaise ?? null,
      learnedDays: learned?.days ?? null,
      essentialsFrom: { living: essentials.livingFrom, work: essentials.workFrom },
      safeRunwayBuffer: toPaiseOrNull(profile.safe_runway_buffer),
    },
    latestCheckin: checkin && {
      cash: toPaise(checkin.cash_amount), bank: toPaise(checkin.bank_amount),
      notMine: toPaise(checkin.not_mine_amount), checkedAt: checkin.checked_at,
    },
    // includes same-day rows; M3 compares createdAt with checkedAt to skip anything already in the check-in
    transactionsSinceCheckin: (txs as Transaction[]).map((t) => ({
      id: t.id, type: t.type, amount: toPaise(t.amount), ownership: t.ownership, expenseType: t.expense_type,
      inflowCategory: t.inflow_category ?? null,
      paymentMethod: t.payment_method ?? null,
      payoutId: t.payout_id, date: t.transaction_date, createdAt: t.created_at,
    })),
    payouts: payouts.filter((p) => p.status !== "cancelled").map((p) => ({
      id: p.id, kind: p.kind, expected: toPaise(p.expected_amount), received: toPaise(p.received_amount),
      expectedDate: p.expected_date, status: p.status,
    })),
    // Repeating bills also add their later occurrences inside the planning window (never stored).
    commitments: expandUpcomingCommitments(commitments, todayISO),
    billsPaidToday,
    peerDebts,
    debtSettlements,
    groupSplits,
    groupSettlements,
    moneyTransfers: transfers.map((m) => ({
      id: m.id,
      from: m.from_account,
      to: m.to_account,
      amount: toPaise(m.amount),
      date: m.transfer_date,
      createdAt: m.created_at,
    })),
  };
}

// ---------- Unified Activity Timeline (Phases 7 & 10) ----------
/**
 * Loads unified chronological activity timeline merging transactions and balance check-ins.
 * Check-ins are strictly segregated with type="checkin" to prevent treating them as income/expense.
 */
export async function listActivityTimeline(opts: {
  from?: string;
  to?: string;
  limit?: number;
  includeExpectedPayouts?: boolean;
} = {}): Promise<ActivityItem[]> {
  const includeExpectedPayouts = opts.includeExpectedPayouts !== false;

  let txQuery = supabase.from("transactions").select("*")
    .order("transaction_date", { ascending: false })
    .order("created_at", { ascending: false });
  if (opts.from) txQuery = txQuery.gte("transaction_date", opts.from);
  if (opts.to) txQuery = txQuery.lte("transaction_date", opts.to);
  if (opts.limit) txQuery = txQuery.limit(opts.limit);

  let checkinQuery = supabase.from("balance_checkins").select("*")
    .order("checked_at", { ascending: false })
    .order("created_at", { ascending: false });
  if (opts.from) checkinQuery = checkinQuery.gte("checked_at", opts.from);
  if (opts.to) checkinQuery = checkinQuery.lte("checked_at", opts.to);
  if (opts.limit) checkinQuery = checkinQuery.limit(opts.limit);

  let payoutQuery = supabase.from("payouts").select("*")
    .order("expected_date", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false });
  if (opts.from) payoutQuery = payoutQuery.gte("expected_date", opts.from);
  if (opts.to) payoutQuery = payoutQuery.lte("expected_date", opts.to);
  if (opts.limit) payoutQuery = payoutQuery.limit(opts.limit);

  // The three lists are independent: ask for them together (one round trip, not three).
  const noPayouts: { data: any; error: any } = { data: [], error: null };
  const [txRes, checkinRes, payoutRes] = await Promise.all([
    txQuery,
    checkinQuery,
    includeExpectedPayouts ? payoutQuery : Promise.resolve(noPayouts),
  ]);

  const transactions = unwrap(txRes, "Load activity transactions") as Transaction[];
  const checkins = unwrap(checkinRes, "Load activity checkins") as BalanceCheckin[];
  const payouts = payoutRes.data ? (unwrap(payoutRes, "Load activity payouts") as Payout[]) : [];

  const activityItems: ActivityItem[] = [];

  for (const t of transactions) {
    activityItems.push({
      id: t.id,
      kind: t.payout_id ? "payout_receipt" : "transaction",
      type: t.type,
      timestamp: t.created_at,
      date: t.transaction_date,
      title: t.description || t.category || (t.type === "income" ? "Income" : "Expense"),
      category: t.category,
      ownership: t.ownership,
      expenseType: t.expense_type,
      inflowCategory: t.inflow_category ?? null,
      paymentMethod: t.payment_method ?? null,
      receiptPath: t.receipt_path ?? null,
      amountPaise: toPaise(t.amount),
      rupeeAmount: t.amount,
      payoutId: t.payout_id,
      source: t.source,
      note: t.description,
    });
  }

  for (const c of checkins) {
    const cashPaise = toPaise(c.cash_amount);
    const bankPaise = toPaise(c.bank_amount);
    const notMinePaise = toPaise(c.not_mine_amount);
    const totalPersonalPaise = cashPaise + bankPaise - notMinePaise;
    const ts = c.checked_at || c.created_at;

    activityItems.push({
      id: c.id,
      kind: "checkin",
      type: "checkin",
      timestamp: ts,
      date: ts.slice(0, 10),
      title: c.note || "Balance Check-in",
      category: "checkin",
      snapshot: {
        cashPaise,
        bankPaise,
        notMinePaise,
        totalPersonalPaise,
      },
      note: c.note,
      source: "manual",
    });
  }

  for (const p of payouts) {
    // Only surface scheduled or estimated payouts as future advisory items
    if (p.status === "scheduled" || p.status === "estimated" || p.status === "unearned") {
      const expDate = p.expected_date || p.created_at.slice(0, 10);
      const ts = p.expected_date ? `${p.expected_date}T00:00:00Z` : p.created_at;

      activityItems.push({
        id: p.id,
        kind: "expected_payout",
        type: "expected_payout",
        timestamp: ts,
        date: expDate,
        title: `${p.source || "Platform"} Payout (Expected)`,
        category: "payout",
        amountPaise: toPaise(p.expected_amount),
        rupeeAmount: p.expected_amount,
        payoutId: p.id,
        payoutStatus: p.status,
        expectedDate: p.expected_date,
        source: "system",
        note: p.note || `Scheduled for ${expDate}`,
      });
    }
  }

  activityItems.sort((a, b) => (b.timestamp > a.timestamp ? 1 : b.timestamp < a.timestamp ? -1 : 0));

  if (opts.limit && activityItems.length > opts.limit) {
    return activityItems.slice(0, opts.limit);
  }

  return activityItems;
}

// ---------- Candidate Confirmation (FLOVA Catch & Voice) ----------
/**
 * Confirms an AI-extracted candidate (receipt or voice) into a permanent transaction.
 * Requires user confirmation and throws when essential fields (amount, expenseType) are missing.
 * Reconciles both camelCase and snake_case candidate property representations (PR #15 and Phase 7 contracts),
 * ensuring the candidate UUID is strictly preserved across repeated retries to prevent duplicate database writes.
 */
export async function confirmCandidateTransaction(
  candidate: ExtractedReceiptCandidate | VoiceTransactionCandidate
): Promise<Transaction> {
  const amountPaise = candidate.amountPaise ?? candidate.amount_paise;
  if (amountPaise === null || amountPaise === undefined || amountPaise <= 0) {
    throw new Error("Cannot confirm transaction: amount is missing or invalid. User review required.");
  }

  // Preserve stable candidate ID across review, retries, and confirmation
  const stableId = candidate.id || candidate.candidate_id;

  const isReceipt = "merchant" in candidate;

  if (isReceipt) {
    const rc = candidate as ExtractedReceiptCandidate;
    const txType = rc.type ?? "expense";
    const expenseType = rc.expenseType ?? rc.expense_type;
    if (txType === "expense" && (!rc.ownership || rc.ownership === "mine") && !expenseType) {
      throw new Error("Choose whether this expense is living or work.");
    }

    const descText = rc.description || rc.notes;
    let description: string | undefined = undefined;
    if (rc.merchant && descText) {
      description = `${rc.merchant} - ${descText}`;
    } else if (rc.merchant) {
      description = rc.merchant;
    } else if (descText) {
      description = descText;
    }

    return addTransaction({
      id: stableId,
      type: txType,
      amount: amountPaise,
      category: rc.category || "other",
      description,
      expenseType: txType === "expense" ? (expenseType ?? undefined) : undefined,
      paymentMethod: rc.paymentMethod ?? undefined,
      receiptPath: rc.receiptPath ?? undefined,
      ownership: rc.ownership ?? "mine",
      date: rc.date ?? undefined,
      source: "ai_suggestion",
    });
  } else {
    const vc = candidate as VoiceTransactionCandidate;
    if (!vc.type) {
      throw new Error("Cannot confirm transaction: transaction type (income or expense) is required.");
    }
    const ownership = vc.ownership ?? "mine";
    const expenseType = vc.expenseType ?? vc.expense_type;
    if (vc.type === "expense" && ownership === "mine" && !expenseType) {
      throw new Error("Choose whether this expense is living or work.");
    }

    const resolvedExpenseType = vc.type === "expense" && ownership === "mine" ? (expenseType ?? undefined) : undefined;
    const desc = vc.description || vc.transcript || vc.raw_utterance || undefined;
    // Only what the person said or chose: a missing method stays missing (shown as "not marked").
    const paymentMethod = vc.paymentMethod ?? vc.payment_method ?? undefined;
    const inflowCategory = vc.type === "income" ? (vc.inflowCategory ?? vc.inflow_category ?? undefined) : undefined;

    return addTransaction({
      id: stableId,
      type: vc.type,
      amount: amountPaise,
      category: vc.category || "other",
      description: desc,
      expenseType: resolvedExpenseType,
      ...(paymentMethod ? { paymentMethod } : {}),
      ...(inflowCategory ? { inflowCategory } : {}),
      ownership,
      date: vc.date ?? undefined,
      source: "voice",
    });
  }
}
