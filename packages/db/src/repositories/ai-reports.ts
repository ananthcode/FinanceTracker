import type { SupabaseClient } from "@supabase/supabase-js";
import type { CategoryMonthTotal, DayTotal, Period, ReportDesign, TransactionView } from "@ft/core";
import { assistantError } from "./assistants";
import { TRANSACTION_COLUMNS, transactionFromRow } from "./transactions";

/** Saved visual reports and the readers their blocks need (R11). The caller's client: own rows only. */
export interface SavedReport {
  id: string;
  title: string;
  /** Null when the app made it (the example). */
  madeBy: string | null;
  createdAt: string;
  updatedAt: string;
}
const COLUMNS = "id, title, made_by, created_at, updated_at";
const fromRow = (r: Record<string, unknown>): SavedReport => ({
  id: r.id as string,
  title: r.title as string,
  madeBy: (r.made_by as string | null) ?? null,
  createdAt: r.created_at as string,
  updatedAt: r.updated_at as string,
});

export async function listReports(db: SupabaseClient): Promise<SavedReport[]> {
  const { data, error } = await db.from("ai_reports").select(COLUMNS).order("updated_at", { ascending: false }).order("id").limit(200);
  if (error) throw new Error(`REPORTS_READ_FAILED: ${error.code ?? ""}`);
  return data.map(fromRow);
}

/** One saved report with its design as stored: check it with reportDesignSchema before using it. */
export async function getReport(db: SupabaseClient, id: string): Promise<(SavedReport & { design: unknown }) | null> {
  const { data, error } = await db.from("ai_reports").select(`${COLUMNS}, design`).eq("id", id).maybeSingle();
  if (error) throw new Error(`REPORTS_READ_FAILED: ${error.code ?? ""}`);
  return data ? { ...fromRow(data as Record<string, unknown>), design: (data as Record<string, unknown>).design } : null;
}

export async function saveReport(db: SupabaseClient, id: string | null, design: ReportDesign): Promise<string> {
  const { data, error } = await db.schema("app").rpc("ai_report_save", { p_id: id, p_title: design.title, p_design: design });
  if (error) throw assistantError(error);
  return data as string;
}

export async function renameReport(db: SupabaseClient, id: string, title: string): Promise<boolean> {
  const { data, error } = await db.schema("app").rpc("ai_report_rename", { p_id: id, p_title: title });
  if (error) throw assistantError(error);
  return data === true;
}

export async function deleteReport(db: SupabaseClient, id: string): Promise<boolean> {
  const { data, error } = await db.schema("app").rpc("ai_report_delete", { p_id: id });
  if (error) throw assistantError(error);
  return data === true;
}

export async function categoryMonthTotals(db: SupabaseClient, period: Period): Promise<CategoryMonthTotal[]> {
  const { data, error } = await db.schema("app").rpc("category_month_totals", { p_from: period.from, p_to: period.to });
  if (error) throw new Error(`REPORT_READ_FAILED: ${error.code ?? ""}`);
  return (data as (Omit<CategoryMonthTotal, "totalMinor"> & { totalMinor: string })[]).map((r) => ({ ...r, totalMinor: BigInt(r.totalMinor) }));
}

export async function dayTotals(db: SupabaseClient, period: Period): Promise<DayTotal[]> {
  const { data, error } = await db.schema("app").rpc("day_totals", { p_from: period.from, p_to: period.to });
  if (error) throw new Error(`REPORT_READ_FAILED: ${error.code ?? ""}`);
  return (data as { date: string; incomeMinor: string; spendingMinor: string }[]).map((r) => ({
    date: r.date,
    incomeMinor: BigInt(r.incomeMinor),
    spendingMinor: BigInt(r.spendingMinor),
  }));
}

/** The largest counted expenses or income of a period, largest first. */
export async function largestTransactions(db: SupabaseClient, kind: "expense" | "income", period: Period, limit: number): Promise<TransactionView[]> {
  const { data, error } = await db
    .from("transactions")
    .select(TRANSACTION_COLUMNS)
    .eq("kind", kind)
    .eq("state", "active")
    .eq("confirmed", true)
    .neq("status", "void")
    .gte("date", period.from)
    .lte("date", period.to)
    .order("amount_minor", { ascending: false })
    .order("date", { ascending: false })
    .order("id")
    .limit(limit);
  if (error) throw new Error(`TRANSACTIONS_READ_FAILED: ${error.code ?? ""}`);
  return (data as unknown as Record<string, unknown>[]).map(transactionFromRow);
}
