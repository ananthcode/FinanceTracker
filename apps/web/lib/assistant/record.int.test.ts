import { randomUUID } from "node:crypto";
import type { Client } from "@modelcontextprotocol/client";
import { beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_PREFERENCES, todayInZone } from "@ft/core";
import { createBearerClient, listAccounts, listCategories, listPayees, searchTransactions } from "@ft/db";
import { PATCH as permit } from "@/app/api/me/assistants/[id]/route";
import { POST as dataAction } from "@/app/api/me/data/route";
import { POST as push } from "@/app/api/sync/push/route";
import { publicEnv } from "@/lib/env";
import { loadPlan } from "@/lib/plan-data";
import { call, connect, setUpMember } from "@/test/assistant";
import { testAdmin } from "@/test/fixtures";
import { bearerRequest, FakeDevice, type TestMember } from "@/test/sync";

/** R11 T018: recording only when allowed, by exact names, once, and named in the history (FR-014, FR-015). */
let m: TestMember;
let client: Client;
let db: ReturnType<typeof createBearerClient>;
let names: { account: string; other: string; payee: string; person: string; category: string; income: string };
const today = todayInZone(DEFAULT_PREFERENCES.timezone);
const total = async () => (await searchTransactions(db, {}, null, 1)).count;
const allow = async (canRecord: boolean) => {
  const { data } = await db.from("ai_connections").select("id").single();
  const id = data!.id as string;
  expect((await permit(bearerRequest(`http://localhost:3000/api/me/assistants/${id}`, m.token, "PATCH", { canRecord }), { params: Promise.resolve({ id }) })).status).toBe(200);
};

beforeAll(async () => {
  m = await setUpMember("airecord");
  expect((await dataAction(bearerRequest("http://localhost:3000/api/me/data", m.token, "POST", { action: "load" }))).status).toBe(200);
  db = createBearerClient({ url: publicEnv.supabaseUrl, anonKey: publicEnv.supabaseAnonKey }, m.token);
  const [accounts, payees, categories] = await Promise.all([listAccounts(db), listPayees(db), listCategories(db)]);
  const held = accounts.filter((a) => a.state === "active" && a.type === "bank");
  const unique = (list: { name: string }[]) => list.find((x) => list.filter((y) => y.name === x.name).length === 1)!.name;
  names = {
    account: held[0]!.name,
    other: accounts.find((a) => a.state === "active" && a.id !== held[0]!.id)!.name,
    payee: unique(payees.filter((p) => p.kind === "business")),
    person: unique(payees.filter((p) => p.kind === "person")),
    category: unique(categories.filter((c) => c.kind === "expense" && !c.parentId)),
    income: unique(categories.filter((c) => c.kind === "income")),
  };
  ({ client } = await connect(m));
}, 60_000);

describe("recording by an assistant", () => {
  it("is off until the user allows it: every tool says so and nothing changes", async () => {
    const before = await total();
    for (const [tool, args] of [
      ["record_transaction", { kind: "expense", amount: "10", account: names.account }],
      ["edit_transaction", { transaction: randomUUID(), notes: "x" }],
      ["record_from_template", { template: "Anything" }],
      ["record_planned_payment", { payment: "Anything" }],
    ] as const) {
      const r = await call(client, tool, args);
      expect(r.error, tool).toBe(true);
      expect(r.text, tool).toContain("Recording is switched off");
    }
    expect(await total()).toBe(before);
  });

  it("adds each kind with the app's own rules", async () => {
    await allow(true);
    const before = await total();
    for (const args of [
      { kind: "expense", amount: "1,250.50", account: names.account, payee: names.payee, category: names.category, notes: "By the assistant" },
      { kind: "income", amount: "77", account: names.account, category: names.income },
      { kind: "transfer", amount: "88", account: names.account, to_account: names.other },
      { kind: "person", amount: "99", account: names.account, person: names.person, person_action: "lent" },
    ]) {
      const r = await call(client, "record_transaction", args);
      expect(r.error, `${args.kind}: ${r.text}`).toBe(false);
      expect(r.data, args.kind).toMatchObject({ recorded: true, transaction: { kind: args.kind, date: today, account: names.account } });
    }
    expect(await total()).toBe(before + 4);
    const { rows } = await searchTransactions(db, { text: "By the assistant" }, null, 5);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ amountMinor: 125050n, confirmed: true });
    const { data: history } = await testAdmin().from("audit_events").select("*").eq("target_id", rows[0]!.id);
    expect(JSON.stringify(history)).toContain("Test Assistant");
  });

  it("does not add a likely duplicate until the user says so", async () => {
    const args = { kind: "expense", amount: "431.07", account: names.account, payee: names.payee };
    expect((await call(client, "record_transaction", args)).data).toMatchObject({ recorded: true });
    const before = await total();
    const again = await call(client, "record_transaction", args);
    expect(again.data).toMatchObject({ recorded: false });
    expect(again.text).toContain("allow_duplicate");
    expect(await total()).toBe(before);
    expect((await call(client, "record_transaction", { ...args, allow_duplicate: true })).data).toMatchObject({ recorded: true });
    expect(await total()).toBe(before + 1);
  });

  it("the same request twice at once adds one", async () => {
    const before = await total();
    const args = { kind: "expense", amount: "512.09", account: names.account, notes: "Sent twice" };
    await Promise.all([call(client, "record_transaction", args), call(client, "record_transaction", args)]);
    expect(await total()).toBe(before + 1);
  });

  it("a deleted one can be recorded again", async () => {
    const args = { kind: "expense", amount: "613.11", account: names.account };
    const first = (await call(client, "record_transaction", args)).data as unknown as { transaction: { id: string } };
    const res = await push(
      bearerRequest("http://localhost:3000/api/sync/push", m.token, "POST", { device: "android", changes: [new FakeDevice().change("transaction", first.transaction.id, "delete", undefined, {}, Date.now() + 1000)] }),
    );
    expect(((await res.json()) as { results: { status: string }[] }).results[0]!.status).toBe("applied");
    const second = (await call(client, "record_transaction", args)).data as unknown as { recorded: boolean; transaction: { id: string } };
    expect(second.recorded).toBe(true);
    expect(second.transaction.id).not.toBe(first.transaction.id);
  });

  it("refuses part of a name, a wrong amount and what the rules forbid, and changes nothing", async () => {
    const before = await total();
    for (const args of [
      { kind: "expense", amount: "5", account: names.account.slice(0, 3) },
      { kind: "expense", amount: "0", account: names.account },
      { kind: "expense", amount: "-5", account: names.account },
      { kind: "expense", amount: "5" },
      { kind: "transfer", amount: "5", account: names.account, to_account: names.account },
      { kind: "expense", amount: "5", account: names.account, category: names.income },
      { kind: "person", amount: "5", account: names.account },
      { kind: "expense", amount: "5", account: names.account, date: "1990-01-01" },
    ]) {
      expect((await call(client, "record_transaction", args)).error, JSON.stringify(args)).toBe(true);
    }
    expect(await total()).toBe(before);
  });

  it("corrects a transaction and shows before and after", async () => {
    const made = (await call(client, "record_transaction", { kind: "expense", amount: "20", account: names.account, notes: "Wrong" })).data as unknown as { transaction: { id: string } };
    const id = made.transaction.id;
    const r = await call(client, "edit_transaction", { transaction: id, amount: "25.50", category: names.category, notes: "Right" });
    expect(r.error, r.text).toBe(false);
    expect(r.data).toMatchObject({ changed: true, before: { amount: "20.00", notes: "Wrong" }, after: { amount: "25.50", notes: "Right" } });
    expect((await call(client, "edit_transaction", { transaction: randomUUID(), notes: "x" })).error).toBe(true);
  });

  it("records from a template and pays the plan", async () => {
    const templates = ((await call(client, "list_templates")).data as unknown as { templates: { name: string; usual_amount: unknown; pays?: string; needs_attention?: boolean }[] }).templates;
    const t = templates.find((x) => typeof x.usual_amount === "object" && !x.pays && !x.needs_attention)!;
    const r = await call(client, "record_from_template", { template: t.name, allow_duplicate: true });
    expect(r.error, r.text).toBe(false);
    const open = templates.find((x) => x.usual_amount === "asked each time" && !x.needs_attention);
    if (open) expect((await call(client, "record_from_template", { template: open.name })).text).toContain("Ask the user how much");

    const prefs = DEFAULT_PREFERENCES;
    const plan = await loadPlan(db, prefs, "current");
    const v = plan.views.get(plan.months[0]!)!;
    const due = [...v.carried, ...v.rows].find((x) => x.leftMinor > 0n && !x.notSet && plan.items.filter((i) => i.name === x.name).length === 1)!;
    expect(due).toBeTruthy();
    const paid = await call(client, "record_planned_payment", { payment: due.name, month: due.month.slice(0, 7), date: today, account: names.account });
    expect(paid.error, paid.text).toBe(false);
    const after = (await loadPlan(db, prefs, [due.month])).views.get(due.month)!.rows.find((x) => x.itemId === due.itemId)!;
    expect(after.leftMinor).toBe(0n);
  });

  it("stops the moment the user switches it off", async () => {
    await allow(false);
    const before = await total();
    expect((await call(client, "record_transaction", { kind: "expense", amount: "3", account: names.account })).text).toContain("Recording is switched off");
    expect(await total()).toBe(before);
  });
});
