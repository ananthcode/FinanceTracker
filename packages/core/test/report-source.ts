import {
  categoryPayeeTotals,
  isCounted,
  monthTotalsOf,
  postingsOf,
  type CategoryMonthTotal,
  type CategoryView,
  type DayTotal,
  type Period,
  type ReportSource,
  type TransactionView,
} from "../src";

/** A report source over transactions in memory, with the same rules as the database readers. */
export function memorySource(transactions: readonly TransactionView[], categories: readonly CategoryView[], payees: readonly { id: string; name: string }[]): ReportSource {
  const postings = (p: Period) =>
    transactions
      .filter((t) => isCounted(t) && t.date >= p.from && t.date <= p.to)
      .flatMap((t) => postingsOf(t, () => "bank").flatMap((x) => (x.type === "category" ? [{ date: t.date, kind: x.kind, categoryId: x.categoryId, effect: x.effect }] : [])));
  return {
    categories: async () => categories,
    payeeNames: async () => new Map(payees.map((p) => [p.id, p.name])),
    totals: async (p) => categoryPayeeTotals(transactions, p),
    months: async (p) => monthTotalsOf(transactions, p),
    categoryMonths: async (p) => {
      const sums = new Map<string, CategoryMonthTotal>();
      for (const x of postings(p)) {
        const month = `${x.date.slice(0, 7)}-01`;
        const key = `${month}|${x.kind}|${x.categoryId}`;
        const row = sums.get(key) ?? { month, kind: x.kind, categoryId: x.categoryId, totalMinor: 0n };
        row.totalMinor += x.effect;
        sums.set(key, row);
      }
      return [...sums.values()];
    },
    days: async (p) => {
      const sums = new Map<string, DayTotal>();
      for (const x of postings(p)) {
        const row = sums.get(x.date) ?? { date: x.date, incomeMinor: 0n, spendingMinor: 0n };
        if (x.kind === "income") row.incomeMinor += x.effect;
        else row.spendingMinor += x.effect;
        sums.set(x.date, row);
      }
      return [...sums.values()];
    },
    largest: async (kind, p, limit) =>
      transactions
        .filter((t) => isCounted(t) && t.kind === kind && t.date >= p.from && t.date <= p.to)
        .sort((a, b) => (a.amountMinor > b.amountMinor ? -1 : 1))
        .slice(0, limit)
        .map((t) => ({ id: t.id, date: t.date, label: payees.find((x) => x.id === t.payeeId)?.name ?? t.notes ?? "Expense", amountMinor: t.amountMinor })),
    position: async () => ({ netWorthMinor: 10_00_000_00n, safeToSpendMinor: 50_000_00n, heldMinor: 12_00_000_00n, cardOwedMinor: 25_000_00n, owedToYouMinor: 15_000_00n, youOweMinor: 0n }),
  };
}
