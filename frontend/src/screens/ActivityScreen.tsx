// Activity — every income, expense, check-in and expected payout, newest first.
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ActivityRow } from "../app/ActivityRow";
import { paiseToInput } from "../app/moneyText";
import { TransactionForm, type TxSubmit } from "../app/TransactionForm";
import { useActivity } from "../app/useActivity";
import { UNDO_WINDOW_MS, UndoableDeletes } from "../app/undoDelete";
import { haptic } from "../native/haptics";
import { useDataVersion } from "../data/DataVersionProvider";
import { todayLocalISO } from "../data/dates";
import { deleteTransaction, updateTransaction } from "../services/data";
import { deleteReceiptObjectQuietly, getReceiptSignedUrl } from "../services/receiptStorage";
import { formatINR } from "../lib/money";
import type { ActivityItem } from "../types/contracts";
import { L } from "../ui/labels";
import { Button, Card, EmptyState, Notice, Screen, Sheet, Skeleton, cx, relativeDayLabel } from "../ui/kit";
import { IconActivity, IconRefresh, IconTrash, IconWallet } from "../ui/icons";

type Filter = "all" | "income" | "expense";
const ACTIVITY_PAGE = 200;

export function ActivityScreen() {
  const location = useLocation();
  const navigate = useNavigate();
  const { bump } = useDataVersion();
  // Newest first, a page at a time: "Show older entries" asks for the next page.
  const [limit, setLimit] = useState(ACTIVITY_PAGE);
  const [loadingMore, setLoadingMore] = useState(false);
  const { items, loading, error } = useActivity({ limit });
  useEffect(() => setLoadingMore(false), [items, error]);
  // Each list (entries, cash counts, coming money) is cut at `limit`; one full list means more exist.
  const hasMore = useMemo(() => {
    if (!items) return false;
    let entries = 0, checkins = 0, payouts = 0;
    for (const it of items) {
      if (it.kind === "checkin") checkins++;
      else if (it.kind === "expected_payout") payouts++;
      else entries++;
    }
    return entries >= limit || checkins >= limit || payouts >= limit;
  }, [items, limit]);
  const [filter, setFilter] = useState<Filter>("all");
  const [flash] = useState<string | null>(() => (location.state as { flash?: string } | null)?.flash ?? null);
  const [editing, setEditing] = useState<ActivityItem | null>(null);
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(() => new Set());
  const [undoItem, setUndoItem] = useState<ActivityItem | null>(null);
  const [deleteErr, setDeleteErr] = useState<string | null>(null);
  const today = todayLocalISO();

  // Deleting waits a few seconds so "Undo" can bring the entry back (see app/undoDelete.ts).
  const deletesRef = useRef<UndoableDeletes<ActivityItem> | null>(null);
  if (!deletesRef.current) {
    deletesRef.current = new UndoableDeletes<ActivityItem>(
      (hidden, latest) => {
        setHiddenIds(hidden);
        setUndoItem((prev) => latest ?? (prev && hidden.has(prev.id) ? prev : null));
        if (!latest) bump();
      },
      () => setDeleteErr("Could not delete that entry, so it is back in your list. Check your internet and try again.")
    );
  }
  useEffect(() => {
    const deletes = deletesRef.current!;
    const onHide = () => {
      if (document.visibilityState === "hidden") void deletes.flush();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      void deletes.flush();
    };
  }, []);

  function scheduleDelete(item: ActivityItem, receiptPath: string | null) {
    setDeleteErr(null);
    setEditing(null);
    haptic("heavy");
    deletesRef.current!.schedule(item, async () => {
      await deleteTransaction(item.id);
      if (receiptPath) await deleteReceiptObjectQuietly(receiptPath);
    });
  }

  // Drop the one-time "saved" message from history so back/refresh doesn't show it again.
  useEffect(() => {
    if (flash) navigate(location.pathname, { replace: true, state: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredItems = useMemo(() => {
    return (items ?? []).filter((it) => {
      if (hiddenIds.has(it.id)) return false;
      // Balance check-ins are snapshots, not money moving: they stay out of the list.
      if (it.kind === "checkin") return false;
      if (filter === "all") return true;
      return (it.kind === "transaction" || it.kind === "payout_receipt") && it.type === filter;
    });
  }, [items, filter, hiddenIds]);

  const groups = useMemo(() => {
    const map = new Map<string, ActivityItem[]>();
    for (const it of filteredItems) {
      const key = it.date || it.timestamp.slice(0, 10);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(it);
    }
    return [...map.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
  }, [filteredItems]);

  const notMinePaise = useMemo(() => {
    let sum = 0;
    for (const it of filteredItems) {
      if (it.ownership === "not_mine" && typeof it.amountPaise === "number") {
        sum += it.amountPaise;
      }
    }
    return sum;
  }, [filteredItems]);

  function open(it: ActivityItem) {
    if (it.kind === "expected_payout") navigate("/payouts");
    else if (it.kind === "transaction" || it.kind === "payout_receipt") setEditing(it);
  }

  return (
    <Screen
      title={L.activity.en}
      subtitle="Every rupee"
      right={
        <Link
          to="/import"
          className="min-h-[44px] px-3.5 rounded-full bg-brand-50 border border-brand-100 text-brand-800 text-[12.5px] font-semibold inline-flex items-center"
        >
          Import CSV
        </Link>
      }
    >
      {flash ? <Notice tone="success">{flash}</Notice> : null}
      {error ? <Notice tone="danger">{error}</Notice> : null}
      {deleteErr ? <Notice tone="danger">{deleteErr}</Notice> : null}

      <div className="-mx-4 px-4 flex gap-2 overflow-x-auto no-scrollbar">
        {(
          [
            ["all", "All"],
            ["income", "↓ Money in"],
            ["expense", "↑ Money out"],
          ] as Array<[Filter, string]>
        ).map(([v, l]) => (
          <button
            key={v}
            type="button"
            onClick={() => setFilter(v)}
            className={cx(
              "min-h-[44px] rounded-full px-4 text-[15px] font-semibold whitespace-nowrap transition-colors",
              filter === v
                ? "bg-ink text-white"
                : "bg-white text-ink border-[1.5px] border-line"
            )}
          >
            {l}
          </button>
        ))}
      </div>

      {loading ? (
        <Card className="p-3 space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-11" />
          ))}
        </Card>
      ) : groups.length === 0 ? (
        <Card>
          <EmptyState
            icon={<IconActivity size={22} />}
            title={filter === "all" ? "No activity yet" : "Nothing here yet"}
          >
            Record income or an expense and it will show up here.
          </EmptyState>
        </Card>
      ) : (
        groups.map(([date, list]) => {
          let net = 0;
          let hasPersonalTx = false;
          for (const it of list) {
            if (it.ownership === "not_mine") continue;
            if (it.kind === "checkin" || it.kind === "expected_payout") continue;
            if (it.type === "income") {
              net += it.amountPaise ?? 0;
              hasPersonalTx = true;
            } else if (it.type === "expense") {
              net -= it.amountPaise ?? 0;
              hasPersonalTx = true;
            }
          }
          return (
            <section key={date} className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <h2 className="font-display text-[17px] font-bold text-ink">{relativeDayLabel(date, today)}</h2>
                {hasPersonalTx ? (
                  <span
                    className={cx(
                      "font-display tabular-nums text-[14px] font-bold rounded-full px-2.5 py-0.5",
                      net >= 0 ? "bg-brand-50 text-brand-800" : "bg-terra-50 text-terra-800"
                    )}
                  >
                    {net >= 0 ? `+${formatINR(net)}` : `−${formatINR(Math.abs(net))}`}
                  </span>
                ) : null}
              </div>
              <div className="bg-white border-[1.5px] border-line rounded-[22px] overflow-hidden divide-y divide-[#F3EADA]">
                {list.map((it) => (
                  <ActivityRow key={`${it.kind}-${it.id}`} item={it} onClick={it.kind === "checkin" ? undefined : () => open(it)} />
                ))}
              </div>
            </section>
          );
        })
      )}

      {!loading && hasMore ? (
        <Button
          variant="secondary"
          loading={loadingMore}
          onClick={() => {
            setLoadingMore(true);
            setLimit((l) => l + ACTIVITY_PAGE);
          }}
        >
          Show older entries
        </Button>
      ) : null}

      {notMinePaise > 0 ? (
        <div className="bg-indigo-50 rounded-[18px] px-3.5 py-3 flex items-center gap-3">
          <span className="w-10 h-10 shrink-0 rounded-xl bg-white text-indigo-700 flex items-center justify-center">
            <IconWallet size={20} />
          </span>
          <p className="text-[14px] leading-snug text-indigo-700">
            <b>{formatINR(notMinePaise)} is not yours</b> · COD cash to give back. We keep it apart.
          </p>
        </div>
      ) : null}

      <Sheet open={!!editing} onClose={() => setEditing(null)} title="Edit entry">
        {editing ? (
          <EditBody
            key={editing.id}
            item={editing}
            onDone={() => {
              setEditing(null);
              bump();
            }}
            onDelete={(receiptPath) => scheduleDelete(editing, receiptPath)}
          />
        ) : null}
      </Sheet>

      {undoItem ? (
        <div
          key={undoItem.id}
          role="status"
          aria-live="polite"
          className="fixed inset-x-0 mx-auto z-40 w-[calc(100%-24px)] max-w-[456px] bottom-[calc(124px+var(--sab))] md:bottom-6 animate-fadeUp"
        >
          <div className="relative overflow-hidden rounded-[22px] border border-line bg-white shadow-pill">
            <div className="flex items-center gap-3 py-3 pl-3 pr-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-terra-50 text-terra-600">
                <IconTrash size={20} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-display text-[16px] font-semibold leading-tight text-ink">Entry deleted</p>
                <p className="mt-0.5 truncate text-[13.5px] text-ink-muted">
                  <span className="tabular-nums font-semibold text-ink-soft">{formatINR(undoItem.amountPaise ?? 0)}</span>
                  {undoItem.title ? <> · {undoItem.title}</> : null}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (deletesRef.current!.undo(undoItem.id)) haptic("success");
                }}
                className="flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-[14px] bg-brand-50 px-4 text-[15px] font-bold text-brand-700 transition-colors hover:bg-brand-100 active:bg-brand-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500"
              >
                <IconRefresh size={17} />
                Undo
              </button>
            </div>
            {/* Time left to undo: drains over the undo window. */}
            <div className="absolute inset-x-0 bottom-0 h-[3px] bg-brand-50">
              <div className="h-full origin-left bg-brand-500 animate-undoDrain" style={{ animationDuration: `${UNDO_WINDOW_MS}ms` }} />
            </div>
          </div>
        </div>
      ) : null}
    </Screen>
  );
}

function EditBody({ item, onDone, onDelete }: { item: ActivityItem; onDone: () => void; onDelete: (receiptPath: string | null) => void }) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [receiptPath, setReceiptPath] = useState<string | null>(item.receiptPath ?? null);
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null);
  const [receiptBusy, setReceiptBusy] = useState(false);
  const [receiptErr, setReceiptErr] = useState<string | null>(null);
  const [confirmRemoveReceipt, setConfirmRemoveReceipt] = useState(false);
  const type = item.type === "income" ? "income" : "expense";

  async function save(v: TxSubmit) {
    const isMineExpense = v.type === "expense" && v.ownership === "mine";
    const isMineIncome = v.type === "income" && v.ownership === "mine";
    await updateTransaction(item.id, {
      type: v.type,
      amount: v.amountPaise,
      category: v.category,
      description: v.note ? v.note.trim() : null,
      expenseType: isMineExpense ? v.expenseType : null,
      inflowCategory: isMineIncome ? v.inflowCategory : null,
      paymentMethod: v.paymentMethod,
      receiptPath,
      ownership: v.ownership,
      date: v.date,
    });
    onDone();
  }

  async function viewReceipt() {
    if (!receiptPath) return;
    setReceiptBusy(true);
    setReceiptErr(null);
    try {
      const url = await getReceiptSignedUrl(receiptPath);
      setReceiptUrl(url);
    } catch (e) {
      setReceiptErr(e instanceof Error ? e.message : "Could not load receipt evidence.");
    } finally {
      setReceiptBusy(false);
    }
  }

  async function removeReceipt() {
    if (!receiptPath) return;
    setReceiptBusy(true);
    setReceiptErr(null);
    try {
      await updateTransaction(item.id, {
        type,
        amount: item.amountPaise ?? 0,
        category: item.category || "other",
        receiptPath: null,
      });
      await deleteReceiptObjectQuietly(receiptPath);
      setReceiptPath(null);
      setReceiptUrl(null);
      setConfirmRemoveReceipt(false);
    } catch (e) {
      setReceiptErr(e instanceof Error ? e.message : "Could not remove receipt evidence.");
    } finally {
      setReceiptBusy(false);
    }
  }

  function remove() {
    setDeleting(true);
    onDelete(receiptPath);
  }

  return (
    <div className="space-y-4">
      {item.payoutId ? <Notice tone="info">This income is linked to an expected payout. Changing it updates what's been received.</Notice> : null}
      {receiptPath ? (
        <Card tone="soft" className="p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-ink">Receipt evidence</p>
              <p className="text-[11px] text-ink-muted">Stored privately · short-lived access</p>
            </div>
            <div className="flex items-center gap-1.5">
              <Button variant="secondary" className="h-8 w-auto px-3 text-xs" loading={receiptBusy} onClick={viewReceipt}>
                View
              </Button>
              <button
                type="button"
                onClick={() => setConfirmRemoveReceipt((v) => !v)}
                className="text-xs font-semibold text-terra-600 px-2 py-1 rounded-lg hover:bg-terra-50"
              >
                Remove
              </button>
            </div>
          </div>
          {receiptErr ? <Notice tone="danger">{receiptErr}</Notice> : null}
          {receiptUrl ? (
            receiptPath.toLowerCase().endsWith(".pdf") ? (
              <a
                href={receiptUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-block text-xs font-semibold text-brand-700 underline"
              >
                Open PDF receipt (expires in 2 min)
              </a>
            ) : (
              <div className="space-y-1.5">
                <img src={receiptUrl} alt="Saved receipt" className="w-full max-h-60 object-contain rounded-xl border border-line bg-white" />
                <a
                  href={receiptUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block text-[11px] font-semibold text-brand-700 underline"
                >
                  Open full size
                </a>
              </div>
            )
          ) : null}
          {confirmRemoveReceipt ? (
            <div className="p-2 rounded-xl bg-terra-50/70 border border-terra-200 space-y-2">
              <p className="text-xs text-ink">Remove this receipt image from private storage?</p>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" className="h-8 text-xs" onClick={() => setConfirmRemoveReceipt(false)} disabled={receiptBusy}>
                  Keep receipt
                </Button>
                <Button variant="danger" className="h-8 text-xs" loading={receiptBusy} onClick={removeReceipt}>
                  Confirm remove
                </Button>
              </div>
            </div>
          ) : null}
        </Card>
      ) : null}
      <TransactionForm
        initial={{
          type,
          amount: paiseToInput(item.amountPaise ?? null),
          category: item.category || "other",
          expenseType: item.expenseType ?? "",
          inflowCategory: item.inflowCategory ?? "",
          paymentMethod: item.paymentMethod ?? "",
          ownership: item.ownership ?? "mine",
          date: item.date,
          note: item.title && item.title !== item.category ? item.title : "",
        }}
        lockType={!!item.payoutId}
        submitLabel="Save changes"
        onSubmit={save}
      />
      {confirmDelete ? (
        <div className="space-y-2">
        <p className="text-[14px] leading-[1.45] text-ink-muted px-1">
          Delete <b className="text-ink tabular-nums">{formatINR(item.amountPaise ?? 0)}</b>
          {item.title ? <> · {item.title}</> : null}? Your balance and today&apos;s limit update straight away.
          You can undo for a few seconds.
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={() => setConfirmDelete(false)} disabled={deleting}>
            Keep it
          </Button>
          <Button variant="danger" onClick={remove} loading={deleting} data-haptic="none">
            Delete
          </Button>
        </div>
        </div>
      ) : (
        <Button variant="danger" icon={<IconTrash size={18} />} onClick={() => setConfirmDelete(true)}>
          Delete entry
        </Button>
      )}
    </div>
  );
}
