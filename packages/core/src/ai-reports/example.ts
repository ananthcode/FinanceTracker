import type { ReportDesign } from "./design";

/** The app's own example report (Reports › Saved): what a report can hold, without any assistant. */
export function exampleReport(): ReportDesign {
  return {
    version: 1,
    title: "My year so far",
    subtitle: "An example of a visual report",
    period: "this_fy",
    blocks: [
      { type: "key_figures", figures: ["income", "spending", "savings_rate", "net_worth"], title: "At a glance" },
      { type: "trend", measures: ["income", "spending"], title: "Income and spending by month" },
      { type: "breakdown", of: "spending", by: "category", limit: 6, title: "Where the money went", width: "half" },
      { type: "comparison", of: "spending", by: "category", against: "previous", period: "last_month", limit: 6, title: "What changed last month", width: "half" },
      { type: "calendar", of: "spending", period: "last_3_months", title: "Spending day by day" },
      { type: "matrix", of: "spending", limit: 8, title: "Categories month by month" },
      { type: "ranking", of: "spending", by: "payee", limit: 8, title: "Largest payees", width: "half" },
      { type: "ranking", of: "spending", by: "transaction", limit: 8, title: "Largest payments", width: "half" },
    ],
  };
}
