import type { Client } from "@modelcontextprotocol/client";
import { beforeAll, describe, expect, it } from "vitest";
import {
  addMonths,
  categoryTree,
  DEFAULT_PREFERENCES,
  exampleReport,
  formatAmountInput,
  monthlyTrend,
  periodOf,
  personBalanceOf,
  todayInZone,
  type PeriodPreset,
} from "@ft/core";
import { categoryPayeeTotals, createBearerClient, getPreferences, listCategories, listReports, monthTotals, searchTransactions } from "@ft/db";
import { POST as dataAction } from "@/app/api/me/data/route";
import { publicEnv } from "@/lib/env";
import { loadPlan } from "@/lib/plan-data";
import { loadPosition } from "@/lib/position-data";
import { loadQuickAdd } from "@/lib/templates-data";
import { loadWarranties } from "@/lib/warranty-data";
import { call, connect, setUpMember } from "@/test/assistant";
import { bearerRequest, type TestMember } from "@/test/sync";

/** R11 T012, T013: answers equal the screens' own figures (FR-007, SC-002), and visual reports. Demo household. */
let m: TestMember;
let client: Client;
let db: ReturnType<typeof createBearerClient>;
let prefs = DEFAULT_PREFERENCES;
let today = "";
const plain = (v: bigint) => formatAmountInput(v, "INR");
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- answers are plain JSON
const ask = async (name: string, args: Record<string, unknown> = {}): Promise<any> => {
  const r = await call(client, name, args);
  expect(r.error, r.text).toBe(false);
  return r.data;
};

beforeAll(async () => {
  m = await setUpMember("aianswers");
  expect((await dataAction(bearerRequest("http://localhost:3000/api/me/data", m.token, "POST", { action: "load" }))).status).toBe(200);
  db = createBearerClient({ url: publicEnv.supabaseUrl, anonKey: publicEnv.supabaseAnonKey }, m.token);
  prefs = (await getPreferences(db, m.id)) ?? DEFAULT_PREFERENCES;
  today = todayInZone(prefs.timezone);
  ({ client } = await connect(m));
}, 60_000);

describe("answers equal the screens", () => {
  it("overview, accounts and people", async () => {
    const [p, months] = await Promise.all([loadPosition(db, prefs), monthTotals(db, periodOf("this_month", today, prefs.fyStartMonth))]);
    const o = await ask("get_overview");
    expect(o.today).toBe(today);
    expect(o.net_worth.amount).toBe(plain(p.summary.netWorth));
    expect(o.owned.amount).toBe(plain(p.summary.owned));
    expect(o.owed.amount).toBe(plain(p.summary.owed));
    expect(o.this_month.income.amount).toBe(plain(months[0]?.incomeMinor ?? 0n));
    expect(o.this_month.spending.amount).toBe(plain(months[0]?.spendingMinor ?? 0n));
    expect(o.safe_to_spend.amount).toBe(plain(p.safe.resultMinor));
    expect(o.people.owe_the_user.amount).toBe(plain(p.owing.owedToYou));
    expect(o.payment_plan_this_month.still_to_pay.amount).toBe(plain(p.plan.views.get(p.currentMonth)!.totals.leftMinor));

    const a = await ask("list_accounts", { include_archived: true });
    const rows = p.summary.sections.flatMap((s) => s.rows);
    expect(a.accounts.map((x: { name: string; balance: { amount: string } }) => [x.name, x.balance.amount])).toEqual(rows.map((r) => [r.account.name, plain(r.balance)]));
    expect(a.archived).toHaveLength(p.summary.archived.length);
    const card = rows.find((r) => r.available);
    expect(card).toBeTruthy();
    expect(a.accounts.find((x: { id: string }) => x.id === card!.account.id).credit_available.amount).toBe(plain(card!.available!.available));

    const people = await ask("list_people");
    for (const x of p.people) {
      const b = personBalanceOf(x, p.peopleMovements);
      expect(people.people.find((y: { id: string }) => y.id === x.id)).toMatchObject({ name: x.name, amount: plain(b < 0n ? -b : b) });
    }
  });

  it("spending and income for eight periods, by category", async () => {
    const categories = await listCategories(db);
    for (const preset of ["this_month", "last_month", "this_fy", "last_12_months"] as PeriodPreset[]) {
      const period = periodOf(preset, today, prefs.fyStartMonth);
      const rows = await categoryPayeeTotals(db, period);
      for (const [of, kind] of [["spending", "expense"], ["income", "income"]] as const) {
        const tree = categoryTree(rows, kind, categories);
        const s = await ask("get_spending", { period: preset, of });
        expect(s.period, preset).toMatchObject(period);
        expect(s.total.amount, `${preset} ${of}`).toBe(plain(tree.totalMinor));
        const top = tree.nodes[0];
        if (top) expect(s.parts.find((x: { name: string }) => x.name === top.name)?.amount, `${preset} ${top.name}`).toBe(plain(top.totalMinor));
      }
    }
  });

  it("one category, and what changed since the month before", async () => {
    const last = periodOf("last_month", today, prefs.fyStartMonth);
    const categories = await listCategories(db);
    const tree = categoryTree(await categoryPayeeTotals(db, last), "expense", categories);
    const top = tree.nodes.find((n) => n.children.length > 0)!;
    const s = await ask("get_spending", { period: "last_month", category: top.name });
    expect(s.total.amount).toBe(plain(top.totalMinor));

    const before = { from: addMonths(last.from, -1), to: new Date(Date.parse(`${last.from}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10) };
    const old = categoryTree(await categoryPayeeTotals(db, before), "expense", categories);
    const c = await ask("get_spending", { period: "last_month", compare_with: "previous" });
    expect(c.compared.against).toMatchObject({ ...before, amount: plain(old.totalMinor) });
    expect(c.compared.change.amount).toBe(plain(tree.totalMinor - old.totalMinor));
  });

  it("month by month", async () => {
    const period = periodOf("last_12_months", today, prefs.fyStartMonth);
    const months = monthlyTrend(await monthTotals(db, period), period);
    const t = await ask("get_monthly_trend");
    expect(t.months).toHaveLength(12);
    t.months.forEach((row: Record<string, { amount: string }>, i: number) => {
      expect(row.Income!.amount).toBe(plain(months[i]!.incomeMinor));
      expect(row.Spending!.amount).toBe(plain(months[i]!.spendingMinor));
    });
  });

  it("searches with filters, names and pages", async () => {
    const period = periodOf("last_month", today, prefs.fyStartMonth);
    const expected = await searchTransactions(db, period, null, 200);
    const first = await ask("search_transactions", { period: "last_month", limit: 5 });
    expect(first.matching).toBe(expected.count);
    expect(first.total_in_minus_out.amount).toBe(plain(expected.totalMinor));
    expect(first.transactions.map((t: { id: string }) => t.id)).toEqual(expected.rows.slice(0, 5).map((r) => r.id));
    const second = await ask("search_transactions", { period: "last_month", limit: 5, next: first.next });
    expect(second.transactions.map((t: { id: string }) => t.id)).toEqual(expected.rows.slice(5, 10).map((r) => r.id));
    expect((await call(client, "search_transactions", { next: "rubbish" })).error).toBe(true);

    const p = await loadPosition(db, prefs);
    const account = p.accounts.find((x) => x.state === "active")!;
    const byAccount = await searchTransactions(db, { accountId: account.id }, null, 1);
    expect((await ask("search_transactions", { account: account.name, limit: 1 })).matching).toBe(byAccount.count);
  });

  it("the plan, warranties and templates", async () => {
    const plan = await loadPlan(db, prefs, "current");
    const v = plan.views.get(plan.months[0]!)!;
    const a = await ask("get_payment_plan");
    expect(a.payments.map((r: { name: string; status: string }) => [r.name, r.status])).toEqual(v.rows.map((r) => [r.name, r.status]));
    expect(a.planned.amount).toBe(plain(v.totals.plannedMinor));
    expect(a.still_to_pay.amount).toBe(plain(v.totals.leftMinor));
    expect((await call(client, "get_payment_plan", { month: "1999-01" })).error).toBe(true);

    const w = await loadWarranties(db, prefs);
    const b = await ask("list_warranties");
    expect(b.active.map((x: { item: string }) => x.item)).toEqual(w.active.map((x) => x.item));
    expect(w.active.length).toBeGreaterThan(0);
    const q = await loadQuickAdd(db, prefs);
    expect((await ask("list_templates")).templates.map((t: { id: string }) => t.id)).toEqual(q.templates.map((t) => t.id));
  });

  it("an unclear name gives choices and does nothing", async () => {
    const wrong = await call(client, "search_transactions", { account: "No such account" });
    expect(wrong).toMatchObject({ error: true });
    expect(wrong.text).toContain("find_names");
    const many = await call(client, "get_spending", { period: "this_month", category: "e" });
    expect(many.error).toBe(true);
    expect(many.text).toContain("Did the user mean");
  });
});

describe("visual reports", () => {
  const { title, period, blocks } = exampleReport();

  it("makes one, saves it, and gives the chat a drawing and the AI its figures", async () => {
    const res = await client.callTool({ name: "create_report", arguments: { title, period, blocks: [...blocks, { type: "commentary", text: "Spending <b>rose</b> <script>alert(1)</script>." }] } });
    expect(res.isError, JSON.stringify(res.content)).toBeFalsy();
    const html = (res._meta as Record<string, string>)["finance-tracker/report"]!;
    expect(html).toContain('class="ftr"');
    expect(html).not.toContain("<script");
    expect(html).toContain("&#60;script&#62;");
    const text = (res.content as { text: string }[])[0]!.text;
    expect(text).toMatch(/http:\/\/localhost:3000\/reports\/saved\/[0-9a-f-]{36}/);
    expect(text).not.toContain("<div");
    expect(text.length).toBeLessThan(12_000);

    const [saved] = await listReports(db);
    expect(saved).toMatchObject({ title, madeBy: "Test Assistant" });
    const spent = categoryTree(await categoryPayeeTotals(db, periodOf("this_fy", today, prefs.fyStartMonth)), "expense", await listCategories(db)).totalMinor;
    expect(text.replaceAll(",", "")).toContain(plain(spent));
  });

  it("opens, changes and lists it; categories go by name", async () => {
    const top = categoryTree(await categoryPayeeTotals(db, periodOf("last_12_months", today, prefs.fyStartMonth)), "expense", await listCategories(db)).nodes[0]!;
    const made = await call(client, "create_report", { title: "One category", period: "last_12_months", blocks: [{ type: "trend", categories: [top.name] }] });
    expect(made.error, made.text).toBe(false);
    const changed = await call(client, "update_report", { report: "One category", title: "Renamed by the AI", blocks: [{ type: "key_figures", figures: ["income"] }] });
    expect(changed.error, changed.text).toBe(false);
    const opened = await call(client, "open_report", { report: "Renamed by the AI" });
    expect(opened.text).toContain('"key_figures"');
    expect(opened.meta).toHaveProperty(["finance-tracker/report"]);
    expect((await ask("list_reports")).reports.map((r: { title: string }) => r.title)).toContain("Renamed by the AI");
  });

  it("refuses a design it cannot draw and saves nothing", async () => {
    const before = (await listReports(db)).length;
    for (const bad of [
      { title: "x", period: "this_month", blocks: [] },
      { title: "x", period: "whenever", blocks },
      { title: "x", period: "this_month", blocks: [{ type: "pie3d" }] },
      { title: "x", period: "this_month", blocks: [{ type: "trend", categories: ["No such category"] }] },
    ]) {
      const refused = await client.callTool({ name: "create_report", arguments: bad }).then((r) => r.isError === true, () => true);
      expect(refused, JSON.stringify(bad)).toBe(true);
    }
    expect((await listReports(db)).length).toBe(before);
  });

  it("offers the view chats show reports in, with nothing loaded from elsewhere", async () => {
    const { tools } = await client.listTools();
    const uri = "ui://finance-tracker/report.html";
    for (const name of ["create_report", "open_report", "update_report"]) expect(tools.find((t) => t.name === name)?._meta).toMatchObject({ ui: { resourceUri: uri } });
    const { contents } = await client.readResource({ uri });
    expect(contents[0]).toMatchObject({ uri, mimeType: "text/html;profile=mcp-app" });
    const page = (contents[0] as { text: string }).text;
    expect(page).not.toMatch(/https?:\/\/|<link|src=|@import|url\(/);
  });
});
