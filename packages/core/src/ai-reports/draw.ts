/**
 * Draws a computed report as HTML (R11; FR-010, FR-011): no scripts, no outside resources, every text
 * escaped, a table for every chart, and nothing told by colour alone. The same markup serves the chat
 * view, the saved page and the downloads. It is also well-formed XML, so it can be drawn into an image.
 */
import { formatDate, type DateFormat } from "../dates";
import { formatMoneyCompact } from "../money/compact";
import { formatMoney, minorUnitsOf, type NumberFormat } from "../money/format";
import type { Period } from "../reports";
import { REST_ID, type BlockView, type AmountChange, type Entry, type FigureView, type ReportView, type Series } from "./compute";
import { daysBetween, shiftDays, weekdayOf } from "./dates";
import type { ReportFigure } from "./design";

export interface DrawOptions {
  currency: string;
  numberFormat: NumberFormat;
  dateFormat: DateFormat;
  /** Who designed it; null for the app's own example. */
  madeBy: string | null;
  today: string;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const reportMonthName = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

export const FIGURE_NAMES: Record<ReportFigure, string> = {
  spending: "Spending",
  income: "Income",
  net: "Income minus spending",
  savings_rate: "Share of income saved",
  average_monthly_spending: "Average spending per month",
  net_worth: "Net worth",
  safe_to_spend: "Safe to spend",
  money_in_accounts: "Money in accounts",
  card_dues: "Owed on cards",
  owed_to_you: "People owe you",
  you_owe: "You owe people",
};

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const biggest = (values: readonly bigint[]) => values.reduce((m, v) => (v > m ? v : m), 0n);
const absOf = (v: bigint) => (v < 0n ? -v : v);
/** `part` of `whole` as a CSS percentage, two decimals. */
const pct = (part: bigint, whole: bigint) => (whole > 0n && part > 0n ? `${Number((part * 10_000n) / whole) / 100}%` : "0%");
export const tenths = (t: number | bigint) => {
  const n = Number(t);
  const a = Math.abs(n);
  return `${n < 0 ? "-" : ""}${Math.floor(a / 10)}${a % 10 === 0 ? "" : `.${a % 10}`}%`;
};

/** Clean axis steps (1, 2 or 5 × a power of ten, in whole units) covering `lo`…`hi`, zero included. */
export function axisTicks(lo: bigint, hi: bigint, unit: bigint): bigint[] {
  const span = hi - lo;
  if (span <= 0n) return [0n];
  let step = unit;
  const factors = [1n, 2n, 5n];
  for (let power = 1n; ; power *= 10n) {
    const f = factors.find((x) => span <= x * power * unit * 4n);
    if (f) {
      step = f * power * unit;
      break;
    }
  }
  const first = lo < 0n ? -((-lo + step - 1n) / step) : 0n;
  const last = hi > 0n ? (hi + step - 1n) / step : 0n;
  const ticks: bigint[] = [];
  for (let i = first; i <= last; i++) ticks.push(i * step);
  return ticks;
}

/** Five steps of "more" for a shaded cell; 0 for nothing. Shades follow the share of the largest. */
const shade = (v: bigint, max: bigint) => (v <= 0n || max <= 0n ? 0 : Math.min(5, Number((v * 5n + max - 1n) / max)));

export function drawReport(view: ReportView, o: DrawOptions): string {
  const money = (v: bigint) => escape(formatMoney(v, o.currency, o));
  const short = (v: bigint) => escape(formatMoneyCompact(v, o.currency, o));
  const date = (iso: string) => escape(formatDate(iso, o));
  const span = (p: Period) => (p.from === p.to ? date(p.from) : `${date(p.from)} to ${date(p.to)}`);
  const samePeriod = (p: Period) => p.from === view.period.from && p.to === view.period.to;
  const nothing = (what: string) => `<p class="none">No ${what} in this period.</p>`;
  const words = (of: "spending" | "income") => of;

  // One colour per category wherever it appears in the report, in the checked order.
  const colours = new Map<string, string>([
    ["income", "var(--c1)"],
    ["spending", "var(--c2)"],
    ["net", "var(--c3)"],
  ]);
  let next = 1;
  const colourOf = (id: string) => {
    if (id === REST_ID) return "var(--rest)";
    let c = colours.get(id);
    if (!c) {
      c = next <= 6 ? `var(--c${next++})` : "var(--rest)";
      colours.set(id, c);
    }
    return c;
  };

  const figure = (f: FigureView, before: Period | null): string => {
    const value = f.value === null ? "Not available" : f.unit === "percent" ? tenths(f.value) : money(f.value);
    let line = "";
    if (f.asOfToday) line = `<div class="d">today, ${date(o.today)}</div>`;
    else if (f.value === null) line = `<div class="d">no income in this period</div>`;
    else if (before && f.before !== null) {
      const change = f.value - f.before;
      const goodUp = f.figure === "income" || f.figure === "net" || f.figure === "savings_rate";
      const cls = change === 0n ? "" : change > 0n === goodUp ? "up-good" : "up-bad";
      const amount = f.unit === "percent" ? `${tenths(absOf(change)).slice(0, -1)} points` : money(absOf(change));
      const share = f.unit === "money" && f.before > 0n ? ` (${tenths((absOf(change) * 2000n + f.before) / (f.before * 2n))})` : "";
      line =
        change === 0n
          ? `<div class="d">the same as ${span(before)}</div>`
          : `<div class="d"><b class="${cls}">${change > 0n ? "▲" : "▼"} ${amount}${share} ${change > 0n ? "more" : "less"}</b> than ${span(before)}</div>`;
    }
    return `<div class="tile"><dt>${FIGURE_NAMES[f.figure]}</dt><dd class="v">${value}</dd>${line ? `<dd>${line}</dd>` : ""}</div>`;
  };

  const table = (caption: string, head: string[], rows: string[][], foot?: string[]) =>
    `<div class="x" role="region" tabindex="0" aria-label="${escape(caption)}"><table><caption class="sr">${escape(caption)}</caption><thead><tr>${head
      .map((h) => `<th scope="col">${h}</th>`)
      .join("")}</tr></thead><tbody>${rows.map((r) => `<tr><th scope="row">${r[0]}</th>${r.slice(1).map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody>${
      foot ? `<tfoot><tr><th scope="row">${foot[0]}</th>${foot.slice(1).map((c) => `<td>${c}</td>`).join("")}</tr></tfoot>` : ""
    }</table></div>`;
  const asTable = (inner: string) => `<details class="tbl"><summary>Show as a table</summary>${inner}</details>`;

  const trend = (b: Extract<BlockView, { type: "trend" }>): string => {
    if (b.empty || b.series.length === 0) return nothing("income or spending");
    const all = b.series.flatMap((s) => s.points);
    const lo = all.reduce((m, v) => (v < m ? v : m), 0n);
    const ticks = axisTicks(lo, biggest(all), 10n ** BigInt(minorUnitsOf(o.currency)));
    const bottom = ticks[0]!;
    const height = ticks[ticks.length - 1]! - bottom;
    const up = (v: bigint) => pct(v - bottom, height);
    const n = b.months.length;
    const every = Math.ceil(n / 12);
    const lines = b.style === "lines" && n > 1;
    const colour = (s: Series) => colourOf(s.key);
    const tip = (i: number) =>
      `<span class="tip" aria-hidden="true"><b>${reportMonthName(b.months[i]!)}</b>${b.series.map((s) => `${escape(s.name)}: ${money(s.points[i]!)}`).join("<br/>")}</span>`;
    const marks = (s: Series, i: number) => {
      const v = s.points[i]!;
      if (lines) return `<i class="dot" style="bottom:${up(v)};background:${colour(s)}"></i>`;
      const from = v >= 0n ? 0n : v;
      return `<span><i class="${v < 0n ? "neg" : "pos"}" style="bottom:${up(from)};height:${pct(absOf(v), height)};background:${colour(s)}"></i></span>`;
    };
    // Months still to come keep their place on the axis, without a mark: they are not zero.
    const cols = b.months
      .map((_, i) => {
        if (i >= b.begun) return `<div class="later"></div>`;
        const inner = b.series.map((s) => marks(s, i)).join("");
        const edge = i < n / 4 ? " first" : i >= n - n / 4 ? " last" : "";
        return `<div class="col${edge}">${lines ? inner : `<div class="bars">${inner}</div>`}${tip(i)}</div>`;
      })
      .join("");
    const svg = lines
      ? `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${b.series
          .map((s) => `<polyline style="stroke:${colour(s)}" points="${s.points.slice(0, b.begun).map((v, i) => `${((i + 0.5) * 100) / n},${100 - Number(((v - bottom) * 10_000n) / height) / 100}`).join(" ")}"/>`)
          .join("")}</svg>`
      : "";
    const widest = ticks.map(short).reduce((w, t) => (t.length > w.length ? t : w), "");
    const key = b.series.length > 1 ? `<ul class="key">${b.series.map((s) => `<li><i class="${lines ? "l" : "s"}" style="background:${colour(s)}"></i>${escape(s.name)}</li>`).join("")}</ul>` : "";
    const totals = b.series.map((s) => money(s.points.reduce((a, v) => a + v, 0n)));
    return `${key}<div class="plot" role="img" aria-label="${escape(`${b.title}. The same numbers are in the table below.`)}"><div class="ys"><span class="w">${widest}</span>${ticks
      .map((t) => `<span style="bottom:${up(t)}">${short(t)}</span>`)
      .join("")}</div><div class="area">${ticks.map((t) => `<hr class="${t === 0n ? "zero" : "g"}" style="bottom:${up(t)}"/>`).join("")}${svg}<div class="cols">${cols}</div></div><div class="xs">${b.months
      .map((m, i) => {
        const shown = i % every === 0;
        return `<span class="${(i / every) % 2 === 1 ? "odd" : "even"}">${shown ? MONTHS[Number(m.slice(5, 7)) - 1] + (n > 12 || i === 0 || m.slice(5, 7) === "01" ? `<br/>${m.slice(2, 4)}` : "") : ""}</span>`;
      })
      .join("")}</div></div>${asTable(
      table(b.title, ["Month", ...b.series.map((s) => escape(s.name))], b.months.slice(0, b.begun).map((m, i) => [reportMonthName(m), ...b.series.map((s) => money(s.points[i]!))]), ["Total", ...totals]),
    )}`;
  };

  const row = (e: Entry & { date?: string }, colour: string, max: bigint, swatch: boolean) =>
    `<div class="row"><span class="n">${swatch ? `<i class="sw" style="background:${colour}"></i>` : ""}${escape(e.name)}${e.date ? ` <small>${date(e.date)}</small>` : ""}</span><span class="a">${money(e.amountMinor)}${
      e.shareTenths === null ? "" : `<small>${tenths(e.shareTenths)}</small>`
    }</span>${max > 0n ? `<span class="track"><i style="width:${pct(e.amountMinor, max)};background:${colour}"></i></span>` : ""}</div>`;

  const breakdown = (b: Extract<BlockView, { type: "breakdown" }>): string => {
    if (b.entries.length === 0) return nothing(words(b.of));
    // Up to six parts read as one bar; more, or a negative part (refunds), read better as separate bars.
    const parts = b.entries.length <= 7 && b.entries.length > 1 && b.entries.every((e) => e.amountMinor > 0n) && b.entries.filter((e) => e.id !== REST_ID).length <= 6;
    const max = biggest(b.entries.map((e) => e.amountMinor));
    const colour = (e: Entry) => (parts ? colourOf(e.id) : colourOf(b.of));
    const bar = parts ? `<div class="seg" aria-hidden="true">${b.entries.map((e) => `<i style="flex:${pct(e.amountMinor, b.totalMinor).slice(0, -1)} 1 0;background:${colour(e)}"></i>`).join("")}</div>` : "";
    const items = b.entries
      .map((e) => {
        const line = row(e, colour(e), parts ? 0n : max, parts);
        if (e.children.length === 0) return `<li>${line}</li>`;
        const shown = e.children.slice(0, 10);
        const rest = e.children.slice(10);
        const more = rest.length > 0 ? [...shown, { id: REST_ID, name: `Everyone else (${rest.length})`, amountMinor: rest.reduce((s, c) => s + c.amountMinor, 0n), shareTenths: null, children: [] }] : shown;
        return `<li><details><summary>${line}</summary><ul class="kids">${more.map((c) => `<li>${row(c, "", 0n, false)}</li>`).join("")}</ul></details></li>`;
      })
      .join("");
    return `${bar}<ul class="rows">${items}</ul><div class="row"><b>Total</b><b class="a">${money(b.totalMinor)}</b></div>`;
  };

  const comparison = (b: Extract<BlockView, { type: "comparison" }>): string => {
    if (b.nowMinor === 0n && b.beforeMinor === 0n) return nothing(words(b.of));
    const total = b.nowMinor - b.beforeMinor;
    const saying = (v: bigint) => (v === 0n ? "the same" : `${v > 0n ? "▲" : "▼"} ${money(absOf(v))} ${v > 0n ? "more" : "less"}`);
    const lead = `<p>${money(b.nowMinor)} from ${span(b.current)}, ${money(b.beforeMinor)} from ${span(b.before)}: <b>${saying(total)}</b>.</p>`;
    const max = biggest(b.changes.map((c) => absOf(c.changeMinor)));
    // More spending is the warm colour, more income the cool one; the arrow and word say it too.
    const colour = (c: AmountChange) => (c.changeMinor > 0n === (b.of === "spending") ? "var(--more)" : "var(--less)");
    const items = b.changes
      .map(
        (c) =>
          `<li><div class="row"><span class="n">${escape(c.name)}<br/><small>${money(c.beforeMinor)} → ${money(c.nowMinor)}</small></span><span class="a">${saying(c.changeMinor)}</span><span class="chg"><i class="${
            c.changeMinor > 0n ? "r" : "l"
          }" style="width:${pct(absOf(c.changeMinor), max)};background:${colour(c)}"></i></span></div></li>`,
      )
      .join("");
    return `${lead}<ul class="rows">${items}</ul>`;
  };

  const ranking = (b: Extract<BlockView, { type: "ranking" }>): string => {
    if (b.entries.length === 0) return nothing(words(b.of));
    const max = biggest(b.entries.map((e) => e.amountMinor));
    return `<ol class="rows">${b.entries.map((e) => `<li>${row(e, colourOf(b.of), max, false)}</li>`).join("")}</ol>`;
  };

  const scale = (max: bigint) => `<p class="scale"><span>Nothing</span><i></i>${[1, 2, 3, 4, 5].map((q) => `<i class="q${q}"></i>`).join("")}<span>${money(max)}</span></p>`;

  const calendar = (b: Extract<BlockView, { type: "calendar" }>): string => {
    if (b.days.length === 0) return nothing(words(b.of));
    const by = new Map(b.days.map((d) => [d.date, d.amountMinor]));
    const max = biggest(b.days.map((d) => d.amountMinor));
    const months: string[] = [];
    for (let i = 0; i <= daysBetween(b.period.from, b.period.to); i++) {
      const m = shiftDays(b.period.from, i).slice(0, 7);
      if (months[months.length - 1] !== m) months.push(m);
    }
    const month = (m: string) => {
      const cells = ["M", "T", "W", "T", "F", "S", "S"].map((d) => `<span class="h">${d}</span>`);
      for (let i = 0; i < weekdayOf(`${m}-01`); i++) cells.push(`<span class="out"></span>`);
      for (let d = `${m}-01`; d.startsWith(m); d = shiftDays(d, 1)) {
        if (d > b.period.to) break;
        if (d < b.period.from) {
          cells.push(`<span class="out"></span>`);
          continue;
        }
        const v = by.get(d) ?? 0n;
        cells.push(`<span class="q${shade(v, max)}" title="${date(d)}: ${money(v)}">${Number(d.slice(8))}</span>`);
      }
      return `<div class="cal"><h4>${reportMonthName(`${m}-01`)}</h4><div class="g">${cells.join("")}</div></div>`;
    };
    return `<div class="cals${months.length === 1 ? " one" : ""}" role="img" aria-label="${escape(`${b.title}. The same numbers are in the table below.`)}">${months.map(month).join("")}</div>${scale(max)}${asTable(
      table(b.title, ["Day", b.of === "income" ? "Income" : "Spending"], b.days.map((d) => [date(d.date), money(d.amountMinor)])),
    )}`;
  };

  const matrix = (b: Extract<BlockView, { type: "matrix" }>): string => {
    if (b.rows.length === 0) return nothing(words(b.of));
    const max = biggest(b.rows.filter((r) => r.id !== REST_ID).flatMap((r) => r.cells));
    const head = `<tr><th scope="col">Category</th>${b.months.map((m) => `<th scope="col">${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}</th>`).join("")}<th scope="col">Total</th></tr>`;
    const cell = (r: (typeof b.rows)[number], v: bigint) => {
      const q = r.id === REST_ID ? 0 : shade(v, max);
      return `<td${q > 0 ? ` class="q${q}"` : ""} title="${money(v)}">${v === 0n ? "–" : short(v)}</td>`;
    };
    const body = b.rows.map((r) => `<tr><th scope="row">${escape(r.name)}</th>${r.cells.map((v) => cell(r, v)).join("")}<td>${money(r.totalMinor)}</td></tr>`).join("");
    const foot = `<tr><th scope="row">Total</th>${b.totals.map((v) => `<td title="${money(v)}">${short(v)}</td>`).join("")}<td>${money(b.totals.reduce((s, v) => s + v, 0n))}</td></tr>`;
    return `<div class="x" role="region" tabindex="0" aria-label="${escape(b.title)}"><table class="mx"><caption class="sr">${escape(b.title)}</caption><thead>${head}</thead><tbody>${body}</tbody><tfoot>${foot}</tfoot></table></div>`;
  };

  const block = (b: BlockView): string => {
    if (b.type === "commentary") {
      const paragraphs = b.text
        .split(/\n+/)
        .filter((p) => p.trim())
        .map((p) => `<p>${escape(p.trim())}</p>`)
        .join("");
      return `<section class="b ${b.width}"><div class="note"><p class="by">${o.madeBy ? `Written by ${escape(o.madeBy)}, an AI assistant` : "Comment"}</p>${b.title ? `<h3>${escape(b.title)}</h3>` : ""}${paragraphs}</div></section>`;
    }
    const inner =
      b.type === "key_figures"
        ? `<dl class="tiles">${b.figures.map((f) => figure(f, b.before)).join("")}</dl>`
        : b.type === "trend"
          ? trend(b)
          : b.type === "breakdown"
            ? breakdown(b)
            : b.type === "comparison"
              ? comparison(b)
              : b.type === "ranking"
                ? ranking(b)
                : b.type === "calendar"
                  ? calendar(b)
                  : matrix(b);
    return `<section class="b ${b.width}"><h3>${escape(b.title)}</h3><p class="when">${samePeriod(b.period) ? "" : span(b.period)}</p>${inner}</section>`;
  };

  const by = o.madeBy ? `Titles and comments by ${escape(o.madeBy)}, an AI assistant. ` : "";
  const empty = view.empty ? `<p class="none">There is no income or spending recorded from ${span(view.period)}.</p>` : "";
  return `<article class="ftr"><header><h2>${escape(view.title)}</h2>${view.subtitle ? `<p class="sub">${escape(view.subtitle)}</p>` : ""}<p class="sub">${span(view.period)}</p></header>${empty}<div class="grid">${view.blocks
    .map(block)
    .join("")}</div><footer>${view.notes.map((n) => `<p>${escape(n)}</p>`).join("")}<p>${by}Every amount calculated by Finance Tracker on ${date(o.today)}.</p></footer></article>`;
}
