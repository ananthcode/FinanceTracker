import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { createAssistantClient, listAssistants, createBearerClient } from "@ft/db";
import { DELETE as disconnect, PATCH as permit } from "@/app/api/me/assistants/[id]/route";
import { GET as pull } from "@/app/api/sync/pull/route";
import { challengeOf, mcpUrl } from "@/lib/assistant/oauth";
import { publicEnv } from "@/lib/env";
import { answer, call, connect, Memory, REDIRECT, setUpMember, site, transportFor } from "@/test/assistant";
import { testAdmin } from "@/test/fixtures";
import { bearerRequest } from "@/test/sync";

/** R11 T012: connecting with a real MCP client, and what the keys can never do (FR-001 to FR-005, SC-004). */
const config = { url: publicEnv.supabaseUrl, anonKey: publicEnv.supabaseAnonKey };
const form = (fields: Record<string, string>) => ({ method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString() });
const tokenUrl = "http://localhost:3000/api/oauth/token";
const rpc = (key: string | null, extra: Record<string, string> = {}) =>
  site(mcpUrl(), {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(key ? { authorization: `Bearer ${key}` } : {}), ...extra },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });

describe("connecting an assistant", () => {
  it("discovers, registers, is approved, and lists every tool with what it does", async () => {
    const m = await setUpMember();
    const { client, back, memory } = await connect(m);
    expect(back.origin + back.pathname).toBe(REDIRECT);
    expect(back.searchParams.get("state")).toBe("state-123");
    expect(back.searchParams.get("iss")).toBe("http://localhost:3000");
    expect(memory.asked!.searchParams.get("code_challenge_method")).toBe("S256");

    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      ["create_report", "edit_transaction", "find_names", "get_monthly_trend", "get_overview", "get_payment_plan", "get_spending", "list_accounts", "list_people", "list_reports", "list_templates",
        "list_warranties", "open_report", "record_from_template", "record_planned_payment", "record_transaction", "search_transactions", "update_report"],
    );
    for (const t of tools) {
      expect(t.description, t.name).toBeTruthy();
      expect(t.annotations?.readOnlyHint, t.name).toBe(!/^(create|update|record|edit)_/.test(t.name));
    }
    expect(client.getInstructions()).toContain("Do not add up lists yourself");
    expect((await call(client, "get_overview")).data).toMatchObject({ currency: "INR", this_connection_may_record: false });

    const [mine] = await listAssistants(createBearerClient(config, m.token));
    expect(mine).toMatchObject({ name: "Test Assistant", canRecord: false });
    expect(mine!.lastUsedAt).not.toBeNull();
    // Only hashes are stored.
    const { data: rows } = await testAdmin().from("ai_connections").select("*").eq("user_id", m.id);
    expect(JSON.stringify(rows)).not.toContain(memory.keys!.access_token);
  });

  it("refusing gives no key", async () => {
    const m = await setUpMember();
    const memory = new Memory();
    await import("@modelcontextprotocol/client").then(({ Client }) => new Client({ name: "t", version: "1" }).connect(transportFor(memory)).catch(() => null));
    const res = await answer(m, memory.asked!, { allow: false });
    const to = new URL(((await res.json()) as { to: string }).to);
    expect(to.searchParams.get("error")).toBe("access_denied");
    expect(to.searchParams.get("code")).toBeNull();
    expect(await listAssistants(createBearerClient(config, m.token))).toEqual([]);
  });

  it("an approval code works once, only with its own secret, address and assistant", async () => {
    const m = await setUpMember();
    const start = async () => {
      const reg = (await (await site("http://localhost:3000/api/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Raw", redirect_uris: [REDIRECT] }) })).json()) as { client_id: string };
      const verifier = "v".repeat(50);
      const asked = new URL("http://localhost:3000/oauth/authorize");
      asked.search = new URLSearchParams({ client_id: reg.client_id, redirect_uri: REDIRECT, code_challenge: challengeOf(verifier) }).toString();
      const to = new URL(((await (await answer(m, asked)).json()) as { to: string }).to);
      return { client_id: reg.client_id, code: to.searchParams.get("code")!, code_verifier: verifier, redirect_uri: REDIRECT, grant_type: "authorization_code" };
    };
    const good = await start();
    const first = await site(tokenUrl, form(good));
    expect(first.status).toBe(200);
    expect(first.headers.get("cache-control")).toBe("no-store");
    const keys = (await first.json()) as { access_token: string };
    expect((await rpc(keys.access_token)).status).toBe(200);
    expect(await (await site(tokenUrl, form(good))).json()).toMatchObject({ error: "invalid_grant" });

    for (const wrong of [{ code_verifier: "w".repeat(50) }, { redirect_uri: "http://127.0.0.1:45454/other" }, { client_id: randomUUID() }]) {
      const res = await site(tokenUrl, form({ ...(await start()), ...wrong }));
      expect(res.status, JSON.stringify(wrong)).toBe(400);
      expect(await res.json()).toMatchObject({ error: "invalid_grant" });
    }
    expect(await (await site(tokenUrl, form({ ...(await start()), resource: "https://elsewhere.example/api/mcp" }))).json()).toMatchObject({ error: "invalid_target" });
    expect(await (await site(tokenUrl, form({ grant_type: "password", client_id: good.client_id }))).json()).toMatchObject({ error: "unsupported_grant_type" });
  });

  it("only sends the browser to a registered address, and only registers safe ones", async () => {
    const m = await setUpMember();
    const registering = (uri: string) =>
      site("http://localhost:3000/api/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "X\u202e\nY", redirect_uris: [uri] }) });
    for (const bad of ["http://evil.example/cb", "javascript:alert(1)", "https://user@evil.example/", "https://ok.example/cb#x", "not a url"]) {
      expect((await registering(bad)).status, bad).toBe(400);
    }
    const reg = (await (await registering("https://ok.example/cb")).json()) as { client_id: string; client_name: string };
    expect(reg.client_name).toBe("XY");
    const asked = (redirect: string) => {
      const u = new URL("http://localhost:3000/oauth/authorize");
      u.search = new URLSearchParams({ client_id: reg.client_id, redirect_uri: redirect, code_challenge: "a".repeat(43) }).toString();
      return u;
    };
    expect((await answer(m, asked("https://ok.example/cb"))).status).toBe(200);
    for (const other of ["https://ok.example/cb/more", "https://ok.example.evil.example/cb", "https://evil.example/cb"]) {
      for (const allow of [true, false]) expect((await answer(m, asked(other), { allow })).status, other).toBe(400);
    }
  });

  it("slows down an address that registers too many assistants", async () => {
    const from = `2001:db8:1::${randomUUID().slice(0, 4)}:${randomUUID().slice(0, 4)}`;
    const statuses: number[] = [];
    for (let i = 0; i < 31; i++) {
      const res = await site("http://localhost:3000/api/oauth/register", { method: "POST", headers: { "x-forwarded-for": from }, body: JSON.stringify({ redirect_uris: ["https://ok.example/cb"] }) });
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 30).every((x) => x === 201)).toBe(true);
    expect(statuses[30]).toBe(429);
  });

  it("refreshing replaces the keys, and a retry right away is forgiven", async () => {
    const m = await setUpMember();
    const { memory } = await connect(m);
    const client_id = memory.info!.client_id;
    const refresh = (token: string) => site(tokenUrl, form({ grant_type: "refresh_token", refresh_token: token, client_id }));
    const old = memory.keys!;
    const next = (await (await refresh(old.refresh_token!)).json()) as { access_token: string; refresh_token: string };
    expect(next.access_token).not.toBe(old.access_token);
    expect((await rpc(next.access_token)).status).toBe(200);
    // Reuse after the grace time ends the connection: ai_keys.test.sql.
    const again = (await (await refresh(old.refresh_token!)).json()) as { access_token: string };
    expect(again.access_token).toBeTruthy();
  });

  it("disconnecting and switching permissions work at once", async () => {
    const m = await setUpMember();
    const { client, memory } = await connect(m);
    const [mine] = await listAssistants(createBearerClient(config, m.token));
    const params = { params: Promise.resolve({ id: mine!.id }) };
    const url = `http://localhost:3000/api/me/assistants/${mine!.id}`;
    const stranger = await setUpMember("aistranger");
    expect((await permit(bearerRequest(url, stranger.token, "PATCH", { canRecord: true }), params)).status).toBe(404);
    expect((await disconnect(bearerRequest(url, stranger.token, "DELETE"), params)).status).toBe(404);

    expect((await permit(bearerRequest(url, m.token, "PATCH", { canRecord: true }), params)).status).toBe(200);
    expect((await call(client, "get_overview")).data).toMatchObject({ this_connection_may_record: true });
    expect((await disconnect(bearerRequest(url, m.token, "DELETE"), params)).status).toBe(204);
    const res = await rpc(memory.keys!.access_token);
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain("resource_metadata=");
    expect((await site(tokenUrl, form({ grant_type: "refresh_token", refresh_token: memory.keys!.refresh_token!, client_id: memory.info!.client_id }))).status).toBe(400);
  });
});

describe("what a key can never do", () => {
  it("needs its own key: no key, a made-up one, a sign-in token or a cookie are refused", async () => {
    const m = await setUpMember();
    for (const key of [null, "x", `fta_${"a".repeat(43)}`, m.token, publicEnv.supabaseAnonKey]) expect((await rpc(key)).status).toBe(401);
    expect((await rpc(null, { cookie: "sb-local-auth-token=anything" })).status).toBe(401);
  });

  it("is useless on the rest of the site and on the database's own address", async () => {
    const m = await setUpMember();
    const { memory } = await connect(m, { canRecord: true });
    const key = memory.keys!.access_token;
    expect((await pull(bearerRequest("http://localhost:3000/api/sync/pull?cursor=0", key))).status).toBe(401);
    const asBearer = createClient(config.url, config.anonKey, { global: { headers: { Authorization: `Bearer ${key}` } }, auth: { persistSession: false } });
    expect((await asBearer.from("accounts").select("id")).error).not.toBeNull();
    expect((await asBearer.auth.getUser(key)).data.user).toBeNull();

    // With the header the server uses, only the listed rights are there, recording allowed or not.
    const db = createAssistantClient(config, key);
    expect((await db.from("accounts").select("id")).error).toBeNull();
    for (const table of ["profiles", "attachments", "person_rates", "audit_events", "invitations", "ai_connections"]) {
      expect((await db.from(table).select("*").limit(1)).error, table).not.toBeNull();
    }
    for (const table of ["transactions", "accounts", "categories", "ai_reports"]) {
      expect((await db.from(table).delete().neq("id", randomUUID())).error, `delete ${table}`).not.toBeNull();
      expect((await db.from(table).insert({ id: randomUUID() })).error, `insert ${table}`).not.toBeNull();
    }
    for (const fn of ["reset_my_data", "load_demo", "import_begin", "apply_changes", "ai_set_recording", "ai_disconnect", "ai_approve", "ai_report_delete", "ai_exchange_code"]) {
      expect((await db.schema("app").rpc(fn, {})).error, fn).not.toBeNull();
    }
    expect((await db.storage.from("attachments").list(m.id)).data ?? []).toEqual([]);
  });

  it("never sees another user's records", async () => {
    const [a, b] = [await setUpMember("aiown"), await setUpMember("aiother")];
    await testAdmin().from("accounts").insert({ user_id: b.id, server_seq: 0, id: randomUUID(), name: "Not yours", type: "bank", opening_balance_minor: "100", opening_balance_date: "2026-01-01", currency: "INR", colour: "blue", icon: "bank", sort_key: "a0" });
    const { client } = await connect(a);
    expect((await call(client, "list_accounts", { include_archived: true })).text).not.toContain("Not yours");
    expect((await call(client, "find_names", { kind: "account" })).data).toEqual({ names: [] });
  });

  it("a disabled user's assistant stops", async () => {
    const m = await setUpMember();
    const { memory } = await connect(m);
    await testAdmin().from("profiles").update({ status: "disabled" }).eq("user_id", m.id);
    expect((await rpc(memory.keys!.access_token)).status).toBe(401);
  });
});
