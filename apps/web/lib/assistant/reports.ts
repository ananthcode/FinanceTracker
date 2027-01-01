import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  categoryPath,
  computeReport,
  indexCategories,
  todayInZone,
  type CategoryView,
  type DateFormat,
  type DrawOptions,
  type Period,
  type Preferences,
  type ReportDesign,
  type ReportSource,
  type ReportView,
} from "@ft/core";
import { categoryMonthTotals, categoryPayeeTotals, dayTotals, largestTransactions, listCategories, listPayees, monthTotals } from "@ft/db";
import { loadPosition } from "@/lib/position-data";

/** Asks once, however many blocks need the same thing. */
export function once<T>(load: () => Promise<T>): () => Promise<T> {
  let asked: Promise<T> | undefined;
  return () => (asked ??= load());
}
function perPeriod<T>(load: (p: Period) => Promise<T>): (p: Period) => Promise<T> {
  const asked = new Map<string, Promise<T>>();
  return (p) => {
    const key = `${p.from}|${p.to}`;
    let found = asked.get(key);
    if (!found) asked.set(key, (found = load(p)));
    return found;
  };
}

/** Reads what a report needs with the caller's client: the user's own, or a connected assistant's (R11). */
export function reportSource(db: SupabaseClient, prefs: Preferences): ReportSource {
  const categories = once<CategoryView[]>(() => listCategories(db));
  const payeeNames = once(async () => new Map((await listPayees(db)).map((p) => [p.id, p.name])));
  return {
    categories,
    payeeNames,
    totals: perPeriod((p) => categoryPayeeTotals(db, p)),
    months: perPeriod((p) => monthTotals(db, p)),
    categoryMonths: perPeriod((p) => categoryMonthTotals(db, p)),
    days: perPeriod((p) => dayTotals(db, p)),
    async largest(kind, period, limit) {
      const [rows, names, all] = await Promise.all([largestTransactions(db, kind, period, limit), payeeNames(), categories()]);
      const index = indexCategories(all);
      return rows.map((t) => ({
        id: t.id,
        date: t.date,
        amountMinor: t.amountMinor,
        label:
          (t.payeeId && names.get(t.payeeId)) ||
          t.notes?.trim().split("\n")[0]?.slice(0, 80) ||
          (t.categoryId && categoryPath(t.categoryId, index)) ||
          (kind === "income" ? "Income" : "Expense"),
      }));
    },
    position: once(async () => {
      const p = await loadPosition(db, prefs);
      return {
        netWorthMinor: p.summary.netWorth,
        safeToSpendMinor: p.safe.resultMinor,
        heldMinor: p.counted.heldMinor,
        cardOwedMinor: p.counted.cardOwedMinor,
        owedToYouMinor: p.owing.owedToYou,
        youOweMinor: p.owing.youOwe,
      };
    }),
  };
}

export const drawOptions = (prefs: Preferences, madeBy: string | null): DrawOptions => ({
  currency: prefs.baseCurrency,
  numberFormat: prefs.numberFormat,
  dateFormat: prefs.dateFormat as DateFormat,
  madeBy,
  today: todayInZone(prefs.timezone),
});

export const viewReport = (design: ReportDesign, db: SupabaseClient, prefs: Preferences, source = reportSource(db, prefs)): Promise<ReportView> =>
  computeReport(design, source, { today: todayInZone(prefs.timezone), fyStartMonth: prefs.fyStartMonth });
