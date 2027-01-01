/**
 * A report in words, for assistants that cannot show it and so the AI can talk about it (R11; FR-010).
 * The same figures as the drawing.
 */
import { formatDate } from "../dates";
import { formatMoney } from "../money/format";
import type { Period } from "../reports";
import type { BlockView, ReportView } from "./compute";
import { FIGURE_NAMES, reportMonthName, tenths, type DrawOptions } from "./draw";

export function describeReport(view: ReportView, o: DrawOptions): string {
  const money = (v: bigint) => formatMoney(v, o.currency, o);
  const span = (p: Period) => `${formatDate(p.from, o)} to ${formatDate(p.to, o)}`;
  const signed = (v: bigint) => (v === 0n ? "no change" : `${money(v < 0n ? -v : v)} ${v > 0n ? "more" : "less"}`);
  const lines = (b: BlockView): string[] => {
    switch (b.type) {
      case "commentary":
        return [];
      case "key_figures":
        return b.figures.map((f) => {
          const value = f.value === null ? "not available" : f.unit === "percent" ? tenths(f.value) : money(f.value);
          const change =
            b.before && f.before !== null && f.value !== null
              ? f.unit === "percent"
                ? ` (${tenths(f.before)} from ${span(b.before)})`
                : ` (${signed(f.value - f.before)} than ${span(b.before)})`
              : "";
          return `${FIGURE_NAMES[f.figure]}: ${value}${f.asOfToday ? " today" : change}`;
        });
      case "trend":
        return b.empty ? ["Nothing recorded."] : b.months.slice(0, b.begun).map((m, i) => `${reportMonthName(m)}: ${b.series.map((s) => `${s.name} ${money(s.points[i]!)}`).join(", ")}`);
      case "breakdown":
        return b.entries.length === 0
          ? ["Nothing recorded."]
          : [...b.entries.map((e) => `${e.name}: ${money(e.amountMinor)}${e.shareTenths === null ? "" : ` (${tenths(e.shareTenths)})`}`), `Total: ${money(b.totalMinor)}`];
      case "comparison":
        return [
          `${money(b.nowMinor)} from ${span(b.current)}, ${money(b.beforeMinor)} from ${span(b.before)}: ${signed(b.nowMinor - b.beforeMinor)}`,
          ...b.changes.map((c) => `${c.name}: ${signed(c.changeMinor)} (${money(c.beforeMinor)} to ${money(c.nowMinor)})`),
        ];
      case "ranking":
        return b.entries.length === 0 ? ["Nothing recorded."] : b.entries.map((e, i) => `${i + 1}. ${e.name}${e.date ? `, ${formatDate(e.date, o)}` : ""}: ${money(e.amountMinor)}`);
      case "calendar": {
        if (b.days.length === 0) return ["Nothing recorded."];
        const top = [...b.days].sort((x, y) => (x.amountMinor === y.amountMinor ? 0 : x.amountMinor > y.amountMinor ? -1 : 1)).slice(0, 5);
        return [`${b.days.length} days with ${b.of}. Highest:`, ...top.map((d) => `${formatDate(d.date, o)}: ${money(d.amountMinor)}`)];
      }
      case "matrix":
        return b.rows.length === 0 ? ["Nothing recorded."] : b.rows.map((r) => `${r.name}: ${money(r.totalMinor)} in total; latest month ${money(r.cells[r.cells.length - 1]!)}`);
    }
  };
  const parts = [`${view.title} (${span(view.period)})`];
  if (view.empty) parts.push("There is no income or spending recorded in this period.");
  for (const b of view.blocks) {
    const body = lines(b);
    if (body.length === 0) continue;
    parts.push(`${b.title}${b.type !== "commentary" && (b.period.from !== view.period.from || b.period.to !== view.period.to) ? ` (${span(b.period)})` : ""}\n${body.map((l) => `- ${l}`).join("\n")}`);
  }
  parts.push(...view.notes);
  return parts.join("\n\n");
}
