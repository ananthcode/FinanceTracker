/**
 * Report designs (R11; FR-009, research R11-05): what a report shows, chosen by an assistant from
 * ready-made blocks. A design holds no figures: core calculates them each time the report opens.
 */
import { z } from "zod";
import { addMonthsIso, daysBetween, monthsInclusive, shiftDays } from "./dates";
import { financialYearPeriod, monthEndOf, periodOf, UNCATEGORISED_ID, type Period } from "../reports";
import { fiscalYearOf } from "../dates";

export const REPORT_PERIODS = [
  "this_month",
  "last_month",
  "last_3_months",
  "last_6_months",
  "last_12_months",
  "this_fy",
  "last_fy",
] as const;
export const REPORT_FIGURES = [
  "spending",
  "income",
  "net",
  "savings_rate",
  "average_monthly_spending",
  "net_worth",
  "safe_to_spend",
  "money_in_accounts",
  "card_dues",
  "owed_to_you",
  "you_owe",
] as const;
export type ReportFigure = (typeof REPORT_FIGURES)[number];
export const REPORT_MEASURES = ["spending", "income", "net"] as const;
export type ReportMeasure = (typeof REPORT_MEASURES)[number];
export const MAX_REPORT_BLOCKS = 12;
/** As app._report_range allows. */
export const MAX_REPORT_DAYS = 3660;

const iso = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, "Not a calendar date");

export const reportPeriodSchema = z
  .union([z.enum(REPORT_PERIODS), z.strictObject({ from: iso, to: iso })])
  .refine((p) => typeof p === "string" || (p.from <= p.to && daysBetween(p.from, p.to) <= MAX_REPORT_DAYS), "The period must run forwards and be at most 10 years")
  .describe('A preset, or exact dates {"from": "yyyy-mm-dd", "to": "yyyy-mm-dd"}');
export type ReportPeriod = z.output<typeof reportPeriodSchema>;

// Control characters other than line breaks have no place in shown text.
const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    // eslint-disable-next-line no-control-regex
    .refine((v) => !/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(v), "Plain text only");
const categoryId = z.union([z.uuid(), z.literal(UNCATEGORISED_ID)]);

const common = {
  title: text(80).optional(),
  period: reportPeriodSchema.optional().describe("Leave out to use the report's period"),
  width: z.enum(["full", "half"]).optional().describe("half: two blocks side by side on a wide screen"),
};
const of = z.enum(["spending", "income"]);
const against = z.enum(["previous", "last_year"]);

const blocksWith = <C extends z.ZodType<string>>(category: C) => z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("key_figures"), ...common, figures: z.array(z.enum(REPORT_FIGURES)).min(1).max(6), compare: against.optional() }),
  z.strictObject({
    type: z.literal("trend"),
    ...common,
    measures: z.array(z.enum(REPORT_MEASURES)).min(1).max(3).optional(),
    categories: z.array(category).min(1).max(6).optional().describe("Instead of measures: one line per category"),
    style: z.enum(["bars", "lines"]).optional(),
  }),
  z.strictObject({
    type: z.literal("breakdown"),
    ...common,
    of,
    by: z.enum(["category", "payee"]),
    category: category.optional().describe("Only this category and its sub-categories"),
    limit: z.int().min(3).max(20).optional(),
  }),
  z.strictObject({ type: z.literal("comparison"), ...common, of, by: z.enum(["category", "payee"]), against, limit: z.int().min(3).max(20).optional() }),
  z.strictObject({ type: z.literal("ranking"), ...common, of, by: z.enum(["category", "payee", "transaction"]), limit: z.int().min(3).max(20).optional() }),
  z.strictObject({ type: z.literal("calendar"), ...common, of }),
  z.strictObject({ type: z.literal("matrix"), ...common, of, limit: z.int().min(3).max(15).optional() }),
  z.strictObject({ type: z.literal("commentary"), title: common.title, width: common.width, text: text(2000) }),
]);
export const reportBlockSchema = blocksWith(categoryId);
/** As an assistant writes it: categories by name or id, to be looked up before the design is checked. */
export const reportBlockInputSchema = blocksWith(z.string().trim().min(1).max(200).describe('Category name or id, or "uncategorised"'));
export type ReportBlock = z.output<typeof reportBlockSchema>;

export const reportDesignSchema = z.strictObject({
  version: z.literal(1),
  title: text(120),
  subtitle: text(200).optional(),
  period: reportPeriodSchema,
  blocks: z.array(reportBlockSchema).min(1).max(MAX_REPORT_BLOCKS),
});
export type ReportDesign = z.output<typeof reportDesignSchema>;

/** The dates a report period covers on `today`. */
export function resolveReportPeriod(period: ReportPeriod, today: string, fyStartMonth: number): Period {
  if (typeof period !== "string") return { from: period.from, to: period.to };
  const month = `${today.slice(0, 7)}-01`;
  switch (period) {
    case "last_3_months":
      return { from: addMonthsIso(month, -2), to: monthEndOf(month) };
    case "last_6_months":
      return { from: addMonthsIso(month, -5), to: monthEndOf(month) };
    case "last_fy": {
      const { startYear } = fiscalYearOf(today, fyStartMonth);
      return financialYearPeriod(`${startYear - 1}-${String(fyStartMonth).padStart(2, "0")}-01`, fyStartMonth);
    }
    default:
      return periodOf(period, today, fyStartMonth);
  }
}

/**
 * What a period is compared with: the same length just before it, or the same dates a year earlier. A
 * period still running is compared with the same number of days, so a half-finished month is not set
 * against a whole one.
 */
export function comparisonPeriod(period: Period, today: string, against: "previous" | "last_year"): { current: Period; before: Period } {
  const end = today >= period.from && today < period.to ? today : period.to;
  const current = { from: period.from, to: end };
  const wholeMonths = period.from.endsWith("-01") && period.to === monthEndOf(period.to);
  if (against === "last_year" || wholeMonths) {
    const back = against === "last_year" ? 12 : monthsInclusive(period.from, period.to);
    const to = end === period.to && wholeMonths ? monthEndOf(addMonthsIso(`${end.slice(0, 7)}-01`, -back)) : addMonthsIso(end, -back);
    return { current, before: { from: addMonthsIso(period.from, -back), to } };
  }
  const days = daysBetween(period.from, period.to) + 1;
  return { current, before: { from: shiftDays(period.from, -days), to: shiftDays(end, -days) } };
}
