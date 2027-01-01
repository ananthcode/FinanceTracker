import { describe, expect, it } from "vitest";
import {
  axisTicks,
  categoryPayeeTotals,
  categoryTree,
  comparisonPeriod,
  computeReport,
  demoLists,
  demoTransactions,
  describeReport,
  drawReport,
  exampleReport,
  formatMoneyCompact,
  monthTotalsOf,
  reportDesignSchema,
  resolveReportPeriod,
  type BlockView,
  type DrawOptions,
  type ReportBlock,
  type ReportDesign,
} from "../src";
import { memorySource } from "./report-source";

/** R11 T005 – T007 — report designs, figures and drawing (FR-009 – FR-013; SC-002). */
const TODAY = "2026-12-10";
const lists = demoLists();
const { transactions } = demoTransactions(TODAY);
const source = memorySource(transactions, lists.categories, lists.payees);
const ctx = { today: TODAY, fyStartMonth: 4 };
const options: DrawOptions = { currency: "INR", numberFormat: "indian", dateFormat: "dd/MM/yyyy", madeBy: "Claude", today: TODAY };
const design = (blocks: unknown[], extra: Partial<ReportDesign> = {}) => reportDesignSchema.parse({ version: 1, title: "T", period: "this_fy", blocks, ...extra });
const compute = async <T extends BlockView["type"]>(block: ReportBlock & { type: T }, extra: Partial<ReportDesign> = {}) =>
  (await computeReport(design([block], extra), source, ctx)).blocks[0] as Extract<BlockView, { type: T }>;
const sum = (v: readonly bigint[]) => v.reduce((a, b) => a + b, 0n);
const FY = { from: "2026-04-01", to: "2027-03-31" };

describe("report designs", () => {
  it("accepts the example, and nothing with figures or markup options", () => {
    expect(reportDesignSchema.parse(exampleReport())).toEqual(exampleReport());
    const bad = (b: unknown) => reportDesignSchema.safeParse({ version: 1, title: "T", period: "this_fy", blocks: [b] }).success;
    expect(bad({ type: "key_figures", figures: ["spending"], values: ["100.00"] })).toBe(false);
    expect(bad({ type: "breakdown", of: "spending", by: "category", totalMinor: "5" })).toBe(false);
    expect(bad({ type: "html", html: "<b>x</b>" })).toBe(false);
    expect(bad({ type: "commentary", text: "x".repeat(2001) })).toBe(false);
    expect(bad({ type: "commentary", text: "hidden \u202e text" })).toBe(false);
    expect(bad({ type: "commentary", text: "two\nlines" })).toBe(true);
  });

  it("refuses impossible, backward and very long periods", () => {
    const ok = (period: unknown) => reportDesignSchema.safeParse({ version: 1, title: "T", period, blocks: [{ type: "commentary", text: "x" }] }).success;
    expect(ok({ from: "2026-02-30", to: "2026-03-01" })).toBe(false);
    expect(ok({ from: "2026-03-02", to: "2026-03-01" })).toBe(false);
    expect(ok({ from: "2006-01-01", to: "2026-03-01" })).toBe(false);
    expect(ok({ from: "2026-03-01", to: "2026-03-01" })).toBe(true);
  });

  it("resolves periods from today, financial years April to March", () => {
    const at = (p: Parameters<typeof resolveReportPeriod>[0]) => resolveReportPeriod(p, TODAY, 4);
    expect(at("this_fy")).toEqual(FY);
    expect(at("last_fy")).toEqual({ from: "2025-04-01", to: "2026-03-31" });
    expect(at("last_3_months")).toEqual({ from: "2026-10-01", to: "2026-12-31" });
    expect(at("last_6_months")).toEqual({ from: "2026-07-01", to: "2026-12-31" });
    expect(resolveReportPeriod("last_fy", "2027-02-10", 4)).toEqual({ from: "2025-04-01", to: "2026-03-31" });
  });

  it("compares like with like", () => {
    const month = { from: "2026-12-01", to: "2026-12-31" };
    // Running month: the same ten days.
    expect(comparisonPeriod(month, TODAY, "previous")).toEqual({ current: { from: "2026-12-01", to: TODAY }, before: { from: "2026-11-01", to: "2026-11-10" } });
    // Finished months: whole months, whatever their length.
    expect(comparisonPeriod({ from: "2026-02-01", to: "2026-02-28" }, TODAY, "previous").before).toEqual({ from: "2026-01-01", to: "2026-01-31" });
    expect(comparisonPeriod({ from: "2024-02-01", to: "2024-02-29" }, TODAY, "last_year").before).toEqual({ from: "2023-02-01", to: "2023-02-28" });
    expect(comparisonPeriod({ from: "2026-03-01", to: "2026-03-31" }, "2026-03-31", "previous").before).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    // Any other length: the same number of days just before.
    expect(comparisonPeriod({ from: "2026-05-10", to: "2026-05-19" }, TODAY, "previous").before).toEqual({ from: "2026-04-30", to: "2026-05-09" });
  });
});

describe("report figures (SC-002: the same as the Reports screen)", () => {
  const months = monthTotalsOf(transactions, FY);
  const income = sum(months.map((m) => m.incomeMinor));
  const spending = sum(months.map((m) => m.spendingMinor));
  const tree = categoryTree(categoryPayeeTotals(transactions, FY), "expense", lists.categories);

  it("key figures", async () => {
    const b = await compute({ type: "key_figures", figures: ["spending", "income", "net", "savings_rate", "average_monthly_spending", "net_worth"] });
    const v = Object.fromEntries(b.figures.map((f) => [f.figure, f.value]));
    expect(v).toMatchObject({ spending, income, net: income - spending, net_worth: 10_00_000_00n });
    expect(Number(v.savings_rate)).toBeCloseTo((Number(income - spending) / Number(income)) * 1000, -0.5);
    // Nine months of the year have begun, not twelve.
    expect(Number(v.average_monthly_spending)).toBeCloseTo(Number(spending) / 9, -1);
  });

  it("a change is shown only over the same number of days", async () => {
    const b = await compute({ type: "key_figures", figures: ["spending", "net_worth"], compare: "previous", period: "last_month" });
    const before = sum(monthTotalsOf(transactions, { from: "2026-10-01", to: "2026-10-31" }).map((m) => m.spendingMinor));
    expect(b.figures[0]).toMatchObject({ before });
    expect(b.figures[1]).toMatchObject({ before: null, asOfToday: true });
  });

  it("trend, by measure and by category", async () => {
    const t = await compute({ type: "trend" });
    expect(t.months).toHaveLength(12);
    expect(t.begun).toBe(9); // January to March have not happened: no marks, not zeros
    expect(t.series.map((s) => [s.name, sum(s.points)])).toEqual([["Income", income], ["Spending", spending]]);
    const top = tree.nodes.find((n) => n.children.length > 0)!;
    const c = await compute({ type: "trend", categories: [top.id] });
    expect(sum(c.series[0]!.points)).toBe(top.totalMinor); // sub-categories included
  });

  it("breakdowns add up at every level", async () => {
    const b = await compute({ type: "breakdown", of: "spending", by: "category", limit: 4 });
    expect(b.totalMinor).toBe(spending);
    expect(sum(b.entries.map((e) => e.amountMinor))).toBe(spending);
    expect(b.entries).toHaveLength(5);
    expect(b.entries.slice(0, 4).map((e) => e.name)).toEqual(tree.nodes.slice(0, 4).map((n) => n.name));
    for (const e of b.entries.slice(0, 4)) expect(sum(e.children.map((c) => c.amountMinor)), e.name).toBe(e.amountMinor);
    const top = tree.nodes.find((n) => n.children.length > 0)!;
    const inside = await compute({ type: "breakdown", of: "spending", by: "category", category: top.id, limit: 20 });
    expect(inside.totalMinor).toBe(top.totalMinor);
    expect(sum(inside.entries.map((e) => e.amountMinor))).toBe(top.totalMinor);
    const payees = await compute({ type: "breakdown", of: "spending", by: "payee", limit: 20 });
    expect(sum(payees.entries.map((e) => e.amountMinor))).toBe(spending);
  });

  it("comparison, ranking, calendar and matrix", async () => {
    const c = await compute({ type: "comparison", of: "spending", by: "category", against: "previous", period: "last_month", limit: 20 });
    expect(sum(c.changes.map((x) => x.changeMinor))).toBe(c.nowMinor - c.beforeMinor);
    const r = await compute({ type: "ranking", of: "spending", by: "transaction", limit: 5 });
    expect(r.entries).toHaveLength(5);
    expect([...r.entries].sort((a, b) => (a.amountMinor > b.amountMinor ? -1 : 1))).toEqual(r.entries);
    const d = await compute({ type: "calendar", of: "spending" });
    expect(sum(d.days.map((x) => x.amountMinor))).toBe(spending);
    const m = await compute({ type: "matrix", of: "spending", limit: 5 });
    expect(sum(m.rows.map((x) => x.totalMinor))).toBe(spending);
    expect(sum(m.totals)).toBe(spending);
  });

  it("says so when a category is gone or there is nothing in the period", async () => {
    const gone = "00000000-0000-4000-8000-000000000000";
    const v = await computeReport(design([{ type: "breakdown", of: "spending", by: "category", category: gone }, { type: "trend", categories: [gone] }]), source, ctx);
    expect(v.notes).toHaveLength(1);
    expect(v.blocks).toHaveLength(1);
    const none = await computeReport({ ...exampleReport(), period: { from: "2010-01-01", to: "2010-12-31" }, blocks: exampleReport().blocks.map((b) => ("period" in b ? { ...b, period: undefined } : b)) as ReportBlock[] }, source, ctx);
    expect(none.empty).toBe(true);
    const html = drawReport(none, options);
    expect(html).toContain("There is no income or spending recorded");
    expect(html).not.toMatch(/class="(plot|seg|cals)"/);
  });
});

describe("report drawing", () => {
  it("is well-formed, without scripts or outside resources, and gives every chart a table", async () => {
    const html = drawReport(await computeReport(exampleReport(), source, ctx), options);
    const open: string[] = [];
    for (const [, close, name, self] of html.matchAll(/<(\/?)([a-z0-9]+)(?:\s+[a-zA-Z-]+="[^"<]*")*\s*(\/?)>/g)) {
      if (self) continue;
      if (close) expect(open.pop()).toBe(name);
      else open.push(name!);
    }
    expect(open).toEqual([]);
    // Every "<" belongs to a tag the pattern above read.
    expect(html.replace(/<(\/?)([a-z0-9]+)(?:\s+[a-zA-Z-]+="[^"<]*")*\s*(\/?)>/g, "")).not.toContain("<");
    expect(html).not.toMatch(/<script|<img|<iframe|https?:|url\(|\son[a-z]+=/i);
    expect(html.match(/role="img"/g)).toHaveLength(2);
    expect(html.match(/Show as a table/g)).toHaveLength(2);
    expect(html).toContain("Titles and comments by Claude");
  });

  it("shows text from an assistant or a record as text", async () => {
    const evil = `<img src=x onerror="alert(1)"> & 'quote'`;
    const v = await computeReport(design([{ type: "commentary", title: evil, text: evil }], { title: evil }), source, ctx);
    const html = drawReport(v, { ...options, madeBy: evil });
    expect(html).not.toContain("<img");
    expect(html).toContain("&#60;img src=x onerror=&#34;alert(1)&#34;&#62; &#38; &#39;quote&#39;");
  });

  it("tells the same figures in words", async () => {
    const v = await computeReport(exampleReport(), source, ctx);
    const words = describeReport(v, options);
    const b = v.blocks.find((x) => x.type === "breakdown")!;
    expect(words).toContain(b.type === "breakdown" ? b.entries[0]!.name : "");
    expect(words).toContain("Total: ₹");
  });
});

describe("axes and short amounts", () => {
  it("picks clean steps that cover the values, zero included", () => {
    expect(axisTicks(0n, 87_345_00n, 100n)).toEqual([0n, 50_000_00n, 100_000_00n]);
    expect(axisTicks(0n, 2_00n, 100n)).toEqual([0n, 1_00n, 2_00n]);
    expect(axisTicks(-30_000_00n, 45_000_00n, 100n)).toEqual([-40_000_00n, -20_000_00n, 0n, 20_000_00n, 40_000_00n, 60_000_00n]);
    expect(axisTicks(0n, 0n, 100n)).toEqual([0n]);
  });

  it("shortens in lakh and crore, or thousand and million", () => {
    const inr = (v: bigint, numberFormat: "indian" | "international" = "indian") => formatMoneyCompact(v, "INR", { numberFormat });
    expect([0n, 99_49n, 999_00n, 1_000_00n, 45_250_00n, 99_999_00n, 1_25_000_00n, 3_40_00_000_00n, -1_25_000_00n].map((v) => inr(v))).toEqual(
      ["₹0", "₹99", "₹999", "₹1K", "₹45.3K", "₹1L", "₹1.3L", "₹3.4Cr", "-₹1.3L"],
    );
    expect(inr(1_25_000_00n, "international")).toBe("₹125K");
    expect(inr(34_00_00_000_00n, "international")).toBe("₹340M");
  });
});
