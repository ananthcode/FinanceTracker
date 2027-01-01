import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { DEFAULT_PREFERENCES, exampleReport, todayInZone } from "@ft/core";
import { POST as dataAction } from "@/app/api/me/data/route";
import { call, connect, setUpMember } from "@/test/assistant";
import { testAdmin } from "@/test/fixtures";
import { bearerRequest } from "@/test/sync";

/** R11 SC-005: with 20,000 transactions, answers within 3 seconds and a report within 5. */
it("answers in 3 s and draws a report in 5 s with 20,000 transactions", async () => {
  const m = await setUpMember("aiperf");
  expect((await dataAction(bearerRequest("http://localhost:3000/api/me/data", m.token, "POST", { action: "load" }))).status).toBe(200);
  const db = testAdmin();
  const { data: base } = await db.from("transactions").select("*").eq("user_id", m.id).eq("kind", "expense").eq("lines", "[]").is("plan_item_id", null).limit(50);
  expect(base!.length).toBeGreaterThan(10);
  const day = Date.parse(`${todayInZone(DEFAULT_PREFERENCES.timezone)}T00:00:00Z`);
  for (let i = 0; i < 20_000; i += 1000) {
    const rows = Array.from({ length: 1000 }, (_, k) => ({
      ...base![(i + k) % base!.length]!,
      id: randomUUID(),
      date: new Date(day - (((i + k) % 700) + 1) * 86_400_000).toISOString().slice(0, 10),
      warranty_until: null,
      warranty_note: null,
      server_seq: 0,
    }));
    const { error } = await db.from("transactions").insert(rows);
    expect(error).toBeNull();
  }
  const { client } = await connect(m);
  const { title, blocks } = exampleReport();
  for (const [name, args, limit] of [
    ["get_overview", {}, 3000],
    ["get_spending", { period: "last_12_months", compare_with: "previous" }, 3000],
    ["get_monthly_trend", {}, 3000],
    ["search_transactions", { period: "last_12_months" }, 3000],
    ["get_payment_plan", {}, 3000],
    ["create_report", { title, period: "last_12_months", blocks }, 5000],
  ] as const) {
    const started = Date.now();
    const r = await call(client, name, args);
    const took = Date.now() - started;
    process.stdout.write(`SC-005 ${name}: ${took} ms\n`);
    expect(r.error, r.text).toBe(false);
    expect(took, name).toBeLessThan(limit);
  }
}, 110_000);
