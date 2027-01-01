/**
 * Works out every figure of a report from the database's totals (R11; FR-007, FR-009). The totals and the
 * rules are those of the app's own screens (R6), so a report never disagrees with them (SC-002).
 */
import type { CategoryView } from "../categories/types";
import {
  categoryTree,
  monthlyTrend,
  monthsOf,
  NO_PAYEE_ID,
  UNCATEGORISED_ID,
  type MonthTotalRow,
  type Period,
  type ReportNode,
  type TotalRow,
} from "../reports";
import { comparisonPeriod, resolveReportPeriod, type ReportBlock, type ReportDesign, type ReportFigure, type ReportMeasure } from "./design";
import { daysBetween, monthsInclusive } from "./dates";

export interface DayTotal {
  date: string;
  incomeMinor: bigint;
  spendingMinor: bigint;
}
export interface CategoryMonthTotal {
  month: string;
  kind: "expense" | "income";
  categoryId: string | null;
  totalMinor: bigint;
}
/** Where the user stands today, as the Dashboard shows it. */
export interface ReportPosition {
  netWorthMinor: bigint;
  safeToSpendMinor: bigint;
  heldMinor: bigint;
  cardOwedMinor: bigint;
  owedToYouMinor: bigint;
  youOweMinor: bigint;
}
export interface LargestTransaction {
  id: string;
  date: string;
  label: string;
  amountMinor: bigint;
}

/** Reads what a report needs. Implementations read as the user, so only their own data is possible. */
export interface ReportSource {
  categories(): Promise<readonly Pick<CategoryView, "id" | "name" | "parentId" | "kind">[]>;
  payeeNames(): Promise<ReadonlyMap<string, string>>;
  totals(period: Period): Promise<readonly TotalRow[]>;
  months(period: Period): Promise<readonly MonthTotalRow[]>;
  categoryMonths(period: Period): Promise<readonly CategoryMonthTotal[]>;
  days(period: Period): Promise<readonly DayTotal[]>;
  largest(kind: "expense" | "income", period: Period, limit: number): Promise<readonly LargestTransaction[]>;
  position(): Promise<ReportPosition>;
}

export interface Entry {
  id: string;
  name: string;
  amountMinor: bigint;
  /** Of the whole, in tenths of a percent; null when the whole is not positive. */
  shareTenths: number | null;
  /** The next level down (payees of a category); empty at the last level. */
  children: Entry[];
}
export interface Series {
  key: string;
  name: string;
  points: bigint[];
}
export interface FigureView {
  figure: ReportFigure;
  /** Money in minor units, or tenths of a percent for savings_rate; null when it cannot be worked out. */
  value: bigint | null;
  unit: "money" | "percent";
  before: bigint | null;
  /** True: about today, whatever the period. */
  asOfToday: boolean;
}
export interface AmountChange {
  id: string;
  name: string;
  nowMinor: bigint;
  beforeMinor: bigint;
  changeMinor: bigint;
}

interface Base {
  title: string;
  width: "full" | "half";
  period: Period;
}
export type BlockView =
  | (Base & { type: "key_figures"; figures: FigureView[]; before: Period | null })
  | (Base & { type: "trend"; months: string[]; /** How many of the months have begun: later ones have no marks. */ begun: number; series: Series[]; style: "bars" | "lines"; empty: boolean })
  | (Base & { type: "breakdown"; of: "spending" | "income"; by: "category" | "payee"; entries: Entry[]; totalMinor: bigint })
  | (Base & { type: "comparison"; of: "spending" | "income"; by: "category" | "payee"; current: Period; before: Period; changes: AmountChange[]; nowMinor: bigint; beforeMinor: bigint })
  | (Base & { type: "ranking"; of: "spending" | "income"; by: "category" | "payee" | "transaction"; entries: (Entry & { date?: string })[] })
  | (Base & { type: "calendar"; of: "spending" | "income"; days: { date: string; amountMinor: bigint }[] })
  | (Base & { type: "matrix"; of: "spending" | "income"; months: string[]; rows: { id: string; name: string; cells: bigint[]; totalMinor: bigint }[]; totals: bigint[] })
  | { type: "commentary"; title: string | null; width: "full" | "half"; text: string };

export interface ReportView {
  title: string;
  subtitle: string | null;
  period: Period;
  /** True when the period holds no income or spending at all. */
  empty: boolean;
  blocks: BlockView[];
  /** Plain sentences about what no longer matches the design (a deleted category). */
  notes: string[];
}

/** "Income, spending and left over": one title from several names. */
const joined = (names: readonly string[]) =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** "Everything else": what a limited list leaves out. */
export const REST_ID = "rest";
const MAX_CALENDAR_DAYS = 366;
const MAX_MATRIX_MONTHS = 13;

const kindOf = (of: "spending" | "income") => (of === "income" ? "income" : "expense") as "income" | "expense";
const ofWord = (of: "spending" | "income") => (of === "income" ? "Income" : "Spending");
const share = (part: bigint, whole: bigint): number | null => (whole > 0n ? Number((part * 2000n + (part >= 0n ? whole : -whole)) / (whole * 2n)) : null);
const desc = (a: bigint, b: bigint) => (a === b ? 0 : a > b ? -1 : 1);
const abs = (v: bigint) => (v < 0n ? -v : v);

const FIGURE_AT_TODAY: Partial<Record<ReportFigure, keyof ReportPosition>> = {
  net_worth: "netWorthMinor",
  safe_to_spend: "safeToSpendMinor",
  money_in_accounts: "heldMinor",
  card_dues: "cardOwedMinor",
  owed_to_you: "owedToYouMinor",
  you_owe: "youOweMinor",
};

function limited(entries: Entry[], limit: number, whole: bigint): Entry[] {
  // A list one longer than the limit shows its last entry rather than "Everything else" for one.
  if (entries.length <= limit + 1) return entries;
  const rest = entries.slice(limit).reduce((s, e) => s + e.amountMinor, 0n);
  return [...entries.slice(0, limit), { id: REST_ID, name: `Everything else (${entries.length - limit})`, amountMinor: rest, shareTenths: share(rest, whole), children: [] }];
}

export async function computeReport(design: ReportDesign, source: ReportSource, ctx: { today: string; fyStartMonth: number }): Promise<ReportView> {
  const categories = await source.categories();
  const known = new Map(categories.map((c) => [c.id, c]));
  const notes = new Set<string>();
  const main = resolveReportPeriod(design.period, ctx.today, ctx.fyStartMonth);

  const categoryName = (id: string) => (id === UNCATEGORISED_ID ? "Uncategorised" : (known.get(id)?.name ?? "Deleted category"));
  /** A category in the design that is still there; otherwise says so once. */
  const stillThere = (id: string): boolean => {
    if (id === UNCATEGORISED_ID || known.has(id)) return true;
    notes.add("A category this report was designed with has been deleted or merged, so it is left out.");
    return false;
  };
  const topOf = (id: string | null): string => {
    if (id === null) return UNCATEGORISED_ID;
    let at = id;
    for (let i = 0; i < 10; i++) {
      const parent = known.get(at)?.parentId;
      if (!parent) break;
      at = parent;
    }
    return at;
  };
  const isWithin = (id: string | null, ancestor: string): boolean => {
    if (ancestor === UNCATEGORISED_ID) return id === null;
    for (let at: string | null | undefined = id, i = 0; at && i < 10; at = known.get(at)?.parentId, i++) if (at === ancestor) return true;
    return false;
  };

  const payeeEntries = async (rows: readonly { payeeId: string | null; totalMinor: bigint }[], whole: bigint): Promise<Entry[]> => {
    const names = await source.payeeNames();
    const sums = new Map<string, bigint>();
    for (const r of rows) sums.set(r.payeeId ?? NO_PAYEE_ID, (sums.get(r.payeeId ?? NO_PAYEE_ID) ?? 0n) + r.totalMinor);
    return [...sums]
      .filter(([, v]) => v !== 0n)
      .sort((a, b) => desc(a[1], b[1]))
      .map(([id, v]) => ({ id, name: id === NO_PAYEE_ID ? "No payee" : (names.get(id) ?? "Deleted payee"), amountMinor: v, shareTenths: share(v, whole), children: [] }));
  };

  const entriesBy = async (period: Period, of: "spending" | "income", by: "category" | "payee", category?: string): Promise<{ entries: Entry[]; total: bigint }> => {
    const kind = kindOf(of);
    const all = (await source.totals(period)).filter((r) => r.kind === kind && (!category || isWithin(r.categoryId, category)));
    const total = all.reduce((s, r) => s + r.totalMinor, 0n);
    if (by === "payee") return { entries: await payeeEntries(all, total), total };
    const tree = categoryTree(all, kind, categories);
    // Inside one category: its sub-categories, and its own amount as one more entry.
    const within = category ? tree.byId.get(category) : undefined;
    const nodes: ReportNode[] = !category ? tree.nodes : within ? [...within.children] : [];
    const entries = await Promise.all(
      nodes.map(async (n): Promise<Entry> => {
        const rows = all.filter((r) => (r.categoryId ?? UNCATEGORISED_ID) === n.id || isWithin(r.categoryId, n.id));
        return { id: n.id, name: n.name, amountMinor: n.totalMinor, shareTenths: share(n.totalMinor, total), children: await payeeEntries(rows, n.totalMinor) };
      }),
    );
    if (within && within.ownMinor !== 0n) {
      const own = all.filter((r) => (r.categoryId ?? UNCATEGORISED_ID) === within.id);
      entries.push({
        id: within.id,
        name: within.children.length > 0 ? `${within.name} itself` : within.name,
        amountMinor: within.ownMinor,
        shareTenths: share(within.ownMinor, total),
        children: await payeeEntries(own, within.ownMinor),
      });
    }
    return { entries: entries.sort((a, b) => desc(a.amountMinor, b.amountMinor)), total };
  };

  const sums = async (period: Period) => {
    let income = 0n;
    let spending = 0n;
    for (const r of await source.totals(period)) {
      if (r.kind === "income") income += r.totalMinor;
      else spending += r.totalMinor;
    }
    return { income, spending };
  };
  const flowFigure = (figure: ReportFigure, s: { income: bigint; spending: bigint }, period: Period): bigint | null => {
    switch (figure) {
      case "spending":
        return s.spending;
      case "income":
        return s.income;
      case "net":
        return s.income - s.spending;
      case "savings_rate":
        return s.income > 0n ? BigInt(share(s.income - s.spending, s.income)!) : null;
      default: {
        // Months that have begun, so a year still running is not averaged over months to come.
        const end = ctx.today >= period.from && ctx.today < period.to ? ctx.today : period.to;
        const months = BigInt(monthsInclusive(period.from, end));
        return (s.spending * 2n + months) / (months * 2n);
      }
    }
  };

  const view = async (b: ReportBlock): Promise<BlockView | null> => {
    const width = b.width ?? "full";
    if (b.type === "commentary") return { type: "commentary", title: b.title ?? null, width, text: b.text };
    const period = b.period ? resolveReportPeriod(b.period, ctx.today, ctx.fyStartMonth) : main;
    switch (b.type) {
      case "key_figures": {
        const compare = b.compare ? comparisonPeriod(period, ctx.today, b.compare) : null;
        const [now, nowToDate, before] = await Promise.all([sums(period), compare ? sums(compare.current) : null, compare ? sums(compare.before) : null]);
        const position = b.figures.some((f) => FIGURE_AT_TODAY[f]) ? await source.position() : null;
        const figures = [...new Set(b.figures)].map((figure): FigureView => {
          const at = FIGURE_AT_TODAY[figure];
          if (at) return { figure, value: position![at], unit: "money", before: null, asOfToday: true };
          // A change is only shown where the figure and the one before it cover the same number of days.
          const fair = nowToDate !== null && flowFigure(figure, nowToDate, compare!.current) === flowFigure(figure, now, period);
          return {
            figure,
            value: flowFigure(figure, now, period),
            unit: figure === "savings_rate" ? "percent" : "money",
            before: before && fair ? flowFigure(figure, before, compare!.before) : null,
            asOfToday: false,
          };
        });
        return { type: b.type, title: b.title ?? "Key figures", width, period, figures, before: compare?.before ?? null };
      }
      case "trend": {
        const months = monthsOf(period);
        let series: Series[];
        if (b.categories) {
          const ids = [...new Set(b.categories)].filter(stillThere);
          const rows = await source.categoryMonths(period);
          series = ids.map((id) => {
            // Refunds are negative in their category; an income category's rows are income.
            const kind = id === UNCATEGORISED_ID ? "expense" : known.get(id)!.kind;
            const points = months.map((m) => rows.reduce((s, r) => (r.month === m && r.kind === kind && isWithin(r.categoryId, id) ? s + r.totalMinor : s), 0n));
            return { key: id, name: categoryName(id), points };
          });
        } else {
          const rows = monthlyTrend(await source.months(period), period);
          const pick: Record<ReportMeasure, (r: (typeof rows)[number]) => bigint> = { spending: (r) => r.spendingMinor, income: (r) => r.incomeMinor, net: (r) => r.netMinor };
          series = [...new Set<ReportMeasure>(b.measures ?? ["income", "spending"])].map((m) => ({ key: m, name: m === "net" ? "Net" : ofWord(m), points: rows.map(pick[m]) }));
        }
        const empty = series.every((s) => s.points.every((p) => p === 0n));
        const style = b.style ?? (b.categories || months.length > 18 ? "lines" : "bars");
        const begun = Math.max(1, months.filter((m) => m <= ctx.today).length);
        return { type: b.type, begun, title: b.title ?? `${joined(series.map((s) => s.name)) || "Trend"} by month`, width, period, months, series, style, empty };
      }
      case "breakdown": {
        if (b.category && !stillThere(b.category)) return null;
        const { entries, total } = await entriesBy(period, b.of, b.by, b.category);
        const title = b.title ?? `${b.category ? categoryName(b.category) : ofWord(b.of)} by ${b.by}`;
        return { type: b.type, title, width, period, of: b.of, by: b.by, entries: limited(entries, b.limit ?? 8, total), totalMinor: total };
      }
      case "comparison": {
        const { current, before } = comparisonPeriod(period, ctx.today, b.against);
        const [now, then] = await Promise.all([entriesBy(current, b.of, b.by), entriesBy(before, b.of, b.by)]);
        const ids = new Map([...then.entries, ...now.entries].map((e) => [e.id, e.name]));
        const at = (list: Entry[], id: string) => list.find((e) => e.id === id)?.amountMinor ?? 0n;
        const changes = [...ids]
          .map(([id, name]): AmountChange => {
            const nowMinor = at(now.entries, id);
            const beforeMinor = at(then.entries, id);
            return { id, name, nowMinor, beforeMinor, changeMinor: nowMinor - beforeMinor };
          })
          .filter((c) => c.changeMinor !== 0n)
          .sort((a, c) => desc(abs(a.changeMinor), abs(c.changeMinor)))
          .slice(0, b.limit ?? 8);
        return { type: b.type, title: b.title ?? `What changed in ${ofWord(b.of).toLowerCase()}`, width, period, of: b.of, by: b.by, current, before, changes, nowMinor: now.total, beforeMinor: then.total };
      }
      case "ranking": {
        const limit = b.limit ?? 10;
        const what = b.by === "transaction" ? (b.of === "income" ? "receipts" : "payments") : b.by === "payee" ? "payees" : "categories";
        const title = b.title ?? `Largest ${what}${b.by === "transaction" ? "" : ` by ${ofWord(b.of).toLowerCase()}`}`;
        if (b.by === "transaction") {
          const rows = await source.largest(kindOf(b.of), period, limit);
          return { type: b.type, title, width, period, of: b.of, by: b.by, entries: rows.map((r) => ({ id: r.id, name: r.label, date: r.date, amountMinor: r.amountMinor, shareTenths: null, children: [] })) };
        }
        const { entries } = await entriesBy(period, b.of, b.by);
        return { type: b.type, title, width, period, of: b.of, by: b.by, entries: entries.filter((e) => e.amountMinor > 0n).slice(0, limit).map((e) => ({ ...e, children: [] })) };
      }
      case "calendar": {
        // A year of days at most: the latest part of a longer period.
        const to = ctx.today >= period.from && ctx.today < period.to ? ctx.today : period.to;
        let from = period.from;
        if (daysBetween(from, to) >= MAX_CALENDAR_DAYS) {
          from = monthsOf({ from, to }).slice(-12)[0]!;
          notes.add("A calendar of days shows the last 12 months of a longer period.");
        }
        const rows = await source.days({ from, to });
        const days = rows.map((d) => ({ date: d.date, amountMinor: b.of === "income" ? d.incomeMinor : d.spendingMinor })).filter((d) => d.amountMinor !== 0n);
        return { type: b.type, title: b.title ?? `${ofWord(b.of)} day by day`, width, period: { from, to }, of: b.of, days };
      }
      case "matrix": {
        const to = ctx.today >= period.from && ctx.today < period.to ? ctx.today : period.to;
        let months = monthsOf({ from: period.from, to });
        let from = period.from;
        if (months.length > MAX_MATRIX_MONTHS) {
          months = months.slice(-12);
          from = months[0]!;
          notes.add("A table of months shows the last 12 months of a longer period.");
        }
        const kind = kindOf(b.of);
        const rows = new Map<string, bigint[]>();
        for (const r of await source.categoryMonths({ from, to: period.to })) {
          const i = months.indexOf(r.month);
          if (r.kind !== kind || i < 0) continue;
          const top = topOf(r.categoryId);
          const cells = rows.get(top) ?? months.map(() => 0n);
          cells[i]! += r.totalMinor;
          rows.set(top, cells);
        }
        const list = [...rows]
          .map(([id, cells]) => ({ id, name: categoryName(id), cells, totalMinor: cells.reduce((s, c) => s + c, 0n) }))
          .sort((x, y) => desc(x.totalMinor, y.totalMinor));
        const totals = months.map((_, i) => list.reduce((s, r) => s + r.cells[i]!, 0n));
        const limit = b.limit ?? 10;
        const shown = list.length <= limit + 1 ? list : list.slice(0, limit);
        if (shown.length < list.length) {
          const rest = list.slice(limit);
          const cells = months.map((_, i) => rest.reduce((s, r) => s + r.cells[i]!, 0n));
          shown.push({ id: REST_ID, name: `Everything else (${rest.length})`, cells, totalMinor: cells.reduce((s, c) => s + c, 0n) });
        }
        return { type: b.type, title: b.title ?? `${ofWord(b.of)} by category and month`, width, period: { from, to: period.to }, of: b.of, months, rows: shown, totals };
      }
    }
  };

  const [blocks, whole] = await Promise.all([Promise.all(design.blocks.map(view)), source.totals(main)]);
  return {
    title: design.title,
    subtitle: design.subtitle ?? null,
    period: main,
    empty: whole.length === 0,
    blocks: blocks.filter((b): b is BlockView => b !== null),
    notes: [...notes],
  };
}
