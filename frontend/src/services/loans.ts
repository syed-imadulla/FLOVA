// Loans with kisht (EMIs). A loan is a row in `loans` plus one bill row per remaining kisht (commitments
// with loan_id), so the engine holds back only the kisht due inside its window. Creating, moving a
// Debt / EMI bill in, and closing all go through database functions that check the owner.
import { supabase, unwrap } from "../lib/supabase";
import { toPaise } from "../lib/money";
import { closeCommitmentOccurrence } from "./data";
import type { ISODate, Loan, LoanKisht, LoanLenderKind, LoanWithKisht, Paise } from "../types/contracts";

export async function listLoans(): Promise<LoanWithKisht[]> {
  const loans = unwrap(
    await supabase.from("loans").select("*").order("created_at", { ascending: true }),
    "Load loans"
  ) as Loan[];
  if (loans.length === 0) return [];
  const rows = unwrap(
    await supabase
      .from("commitments")
      .select("id, loan_id, amount, due_date, status, paid_on")
      .not("loan_id", "is", null)
      .order("due_date", { ascending: true }),
    "Load kisht"
  ) as Array<{ id: string; loan_id: string; amount: number | string; due_date: string; status: LoanKisht["status"]; paid_on: string | null }>;
  const byLoan = new Map<string, LoanKisht[]>();
  for (const r of rows) {
    const k: LoanKisht = {
      id: r.id,
      loanId: r.loan_id,
      amountPaise: toPaise(r.amount as number),
      dueDate: r.due_date,
      status: r.status,
      paidOn: r.paid_on,
    };
    const list = byLoan.get(r.loan_id) ?? [];
    list.push(k);
    byLoan.set(r.loan_id, list);
  }
  return loans.map((l) => ({ ...l, kisht: byLoan.get(l.id) ?? [] }));
}

export interface NewLoanInput {
  lenderName: string;
  lenderKind: LoanLenderKind;
  title: string;
  kishtPaise: Paise;
  kishtLeft: number;
  nextDue: ISODate;
  kishtEvery: "week" | "month";
  takenOn?: ISODate | null;
  /** Optional details, only to show the interest. */
  principalPaise?: Paise | null;
  totalKisht?: number | null;
  rateBp?: number | null;
  rateType?: "flat" | "reducing" | null;
}

export interface LoanDetailsInput {
  principalPaise: Paise | null;
  totalKisht: number | null;
  rateBp: number | null;
  rateType: "flat" | "reducing" | null;
}

/** Checks optional loan details against the kisht. Same rules as the database. */
export function validateLoanDetails(kishtPaise: Paise, kishtLeft: number, d: LoanDetailsInput): string | null {
  if (d.principalPaise !== null && (!Number.isInteger(d.principalPaise) || d.principalPaise < 1 || d.principalPaise > 1_000_000_000))
    return "Amount borrowed must be between ₹0.01 and ₹1,00,00,000.";
  if (d.totalKisht !== null && (!Number.isInteger(d.totalKisht) || d.totalKisht < 1 || d.totalKisht > 360)) return "Total kisht must be 1 to 360.";
  if (d.totalKisht !== null && d.totalKisht < kishtLeft) return "Total kisht cannot be less than the kisht still left.";
  if (d.rateBp !== null && (!Number.isInteger(d.rateBp) || d.rateBp < 0 || d.rateBp > 10000)) return "Interest rate must be 0 to 100%.";
  if (d.rateBp !== null && !d.rateType) return "Is the rate flat or reducing?";
  if (d.principalPaise !== null && d.principalPaise > kishtPaise * (d.totalKisht ?? kishtLeft))
    return "The kisht add up to less than the amount borrowed. Check the numbers.";
  return null;
}

/** "12.5" → 1250 basis points; blank → null; nonsense → NaN (refused by validation). */
export function parseRateBp(raw: string): number | null {
  const t = raw.replace("%", "").trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? Math.round(n * 100) : Number.NaN;
}

export function validateNewLoan(input: NewLoanInput): string | null {
  if (!input.lenderName.trim()) return "Who gave the loan?";
  if (!input.title.trim()) return "What is the loan for?";
  if (!Number.isInteger(input.kishtPaise) || input.kishtPaise < 1) return "Enter the kisht amount.";
  if (input.kishtPaise > 100_000_000) return "A kisht can be at most ₹10,00,000.";
  if (!Number.isInteger(input.kishtLeft) || input.kishtLeft < 1 || input.kishtLeft > 120) return "Kisht left must be 1 to 120.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.nextDue)) return "Pick the next kisht date.";
  return validateLoanDetails(input.kishtPaise, input.kishtLeft, {
    principalPaise: input.principalPaise ?? null,
    totalKisht: input.totalKisht ?? null,
    rateBp: input.rateBp ?? null,
    rateType: input.rateBp == null ? null : input.rateType ?? null,
  });
}

export async function createLoan(input: NewLoanInput): Promise<Loan> {
  const err = validateNewLoan(input);
  if (err) throw new Error(err);
  return unwrap(
    await supabase.rpc("create_loan", {
      p_lender_name: input.lenderName.trim(),
      p_lender_kind: input.lenderKind,
      p_title: input.title.trim(),
      p_kisht_paise: input.kishtPaise,
      p_kisht_left: input.kishtLeft,
      p_next_due: input.nextDue,
      p_kisht_every: input.kishtEvery,
      p_taken_on: input.takenOn ?? null,
      p_principal_paise: input.principalPaise ?? null,
      p_total_kisht: input.totalKisht ?? null,
      p_interest_rate_bp: input.rateBp ?? null,
      p_rate_type: input.rateBp == null ? null : input.rateType ?? null,
    }),
    "Save loan"
  ) as Loan;
}

/** Moves an existing "Debt / EMI" bill into a loan with this many kisht left (that bill is kisht 1). */
export async function convertBillToLoan(input: {
  commitmentId: string;
  lenderName: string;
  lenderKind: LoanLenderKind;
  kishtLeft: number;
}): Promise<Loan> {
  if (!input.lenderName.trim()) throw new Error("Who gave the loan?");
  if (!Number.isInteger(input.kishtLeft) || input.kishtLeft < 1 || input.kishtLeft > 120) throw new Error("Kisht left must be 1 to 120.");
  return unwrap(
    await supabase.rpc("convert_commitment_to_loan", {
      p_commitment_id: input.commitmentId,
      p_lender_name: input.lenderName.trim(),
      p_lender_kind: input.lenderKind,
      p_kisht_left: input.kishtLeft,
    }),
    "Move EMI to loans"
  ) as Loan;
}

/** Adds, changes or clears the optional details of a loan (pass nulls to clear). */
export async function setLoanDetails(loanId: string, d: LoanDetailsInput): Promise<Loan> {
  return unwrap(
    await supabase.rpc("set_loan_details", {
      p_loan_id: loanId,
      p_principal_paise: d.principalPaise,
      p_total_kisht: d.totalKisht,
      p_interest_rate_bp: d.rateBp,
      p_rate_type: d.rateBp === null ? null : d.rateType,
    }),
    "Save loan details"
  ) as Loan;
}

/** Cancels the kisht still to come and closes the loan; paid kisht stay as history. */
export async function closeLoan(loanId: string): Promise<Loan> {
  return unwrap(await supabase.rpc("close_loan", { p_loan_id: loanId }), "Close loan") as Loan;
}

/** Marks one kisht paid (the same database step as "Paid" in Bills). */
export async function payKisht(kishtId: string): Promise<void> {
  await closeCommitmentOccurrence(kishtId, "paid", false);
}
