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
