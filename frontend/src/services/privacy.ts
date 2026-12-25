// "Download my data" and "Delete my account" (DPDP Act 2023: right to access and right to erasure).
// Both run as the signed-in person; the database functions only ever touch that person's rows.
import { supabase } from "../lib/supabase";
import { IS_NATIVE_APP } from "../native/platform";
import { cancelAllReminders } from "../notifications/reminderScheduler";
import { RECEIPTS_BUCKET } from "./receiptStorage";
import { signOut } from "./auth";

type NativeShare = { shareFile?: (name: string, mime: string, content: string) => boolean };

export function exportFileName(now = new Date()): string {
  const d = now.toISOString().slice(0, 10);
  return `flova-my-data-${d}.json`;
}

/** Everything FLOVA stores for the signed-in person, as one JSON document. */
export async function fetchMyData(): Promise<unknown> {
  const { data, error } = await supabase.rpc("export_my_data");
  if (error) throw new Error("Could not collect your data. Check your internet and try again.");
  return data;
}

/** Saves the export: a file download on the web, the Android share sheet in the app. */
export async function downloadMyData(): Promise<void> {
  const json = JSON.stringify(await fetchMyData(), null, 2);
  const name = exportFileName();
  const bridge = (window as { FlovaSystemUI?: NativeShare }).FlovaSystemUI;
  if (IS_NATIVE_APP && bridge?.shareFile) {
    if (!bridge.shareFile(name, "application/json", json)) throw new Error("Could not save the file. Try again.");
    return;
  }
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

type TxRow = {
  transaction_date?: string; type?: string; amount?: string | number; category?: string; description?: string | null;
  expense_type?: string | null; inflow_category?: string | null; payment_method?: string | null; ownership?: string; source?: string;
};

function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  // A cell starting with = + - @ would run as a formula in Excel or Sheets; prefix it so it stays text.
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Every income and expense as a spreadsheet (opens in Excel, Google Sheets or WPS), oldest first. */
export function transactionsToCsv(rows: TxRow[]): string {
  const header = ["Date", "Type", "Amount (Rs)", "Category", "Note", "Living or work", "Income kind", "Paid by", "Whose money", "Added by"];
  const sorted = [...rows].sort((a, b) => String(a.transaction_date ?? "").localeCompare(String(b.transaction_date ?? "")));
  const lines = sorted.map((r) =>
    [
      r.transaction_date,
      r.type === "income" ? "Money in" : r.type === "expense" ? "Money out" : r.type,
      r.amount === undefined || r.amount === null ? "" : Number(r.amount).toFixed(2),
      r.category,
      r.description,
      r.expense_type,
      r.inflow_category,
      r.payment_method,
      r.ownership === "not_mine" ? "Someone else's" : "Mine",
      r.source,
    ].map(csvCell).join(",")
  );
  // BOM so Excel reads ₹ and Indian-language notes correctly.
  return "\uFEFF" + [header.join(","), ...lines].join("\r\n") + "\r\n";
}

/** Saves a spreadsheet of all entries: a file download on the web, the share sheet in the app. */
export async function downloadMyTransactionsCsv(): Promise<void> {
  const data = (await fetchMyData()) as { transactions?: TxRow[] };
  const csv = transactionsToCsv(data.transactions ?? []);
  const name = `flova-entries-${new Date().toISOString().slice(0, 10)}.csv`;
  const bridge = (window as { FlovaSystemUI?: NativeShare }).FlovaSystemUI;
  if (IS_NATIVE_APP && bridge?.shareFile) {
    if (!bridge.shareFile(name, "text/csv", csv)) throw new Error("Could not save the file. Try again.");
    return;
  }
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Removes the person's receipt photos, then their account and every row that belongs to it. */
export async function deleteMyAccount(): Promise<void> {
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth.user?.id;
  if (!uid) throw new Error("Sign in again, then try deleting.");

  // Receipt photos live in storage under "<user id>/"; storage is not cleared by the database.
  try {
    for (let round = 0; round < 20; round++) {
      const { data: files, error } = await supabase.storage.from(RECEIPTS_BUCKET).list(uid, { limit: 100 });
      if (error || !files || files.length === 0) break;
      const { error: rmError } = await supabase.storage.from(RECEIPTS_BUCKET).remove(files.map((f) => `${uid}/${f.name}`));
      if (rmError) break;
    }
  } catch {
    // Photos are best-effort; the account and all records are still deleted below.
  }

  const { error } = await supabase.rpc("delete_my_account");
  if (error) throw new Error("Could not delete your account. Check your internet and try again.");
  await cancelAllReminders();
  try {
    await signOut();
  } catch {
    // The login no longer exists; clearing the local session is enough.
  }
}
