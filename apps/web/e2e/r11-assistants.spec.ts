import { createServer, type Server } from "node:http";
import { readFile } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { Client, StreamableHTTPClientTransport, UnauthorizedError, type OAuthClientProvider } from "@modelcontextprotocol/client";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { newSignedInMember } from "./helpers/accounts";
import { loadDemoFromSettings } from "./helpers/data";

/**
 * R11 T016: a real MCP client is approved in the browser, its report is shown in a chat (a stand-in for the
 * chat's sealed frame, speaking MCP Apps), and the saved report page. Synthetic demo data only.
 */
const ADDRESS = "http://localhost:3000/api/mcp";

class Memory implements OAuthClientProvider {
  info: Awaited<ReturnType<NonNullable<OAuthClientProvider["clientInformation"]>>>;
  keys: Awaited<ReturnType<OAuthClientProvider["tokens"]>>;
  verifier = "";
  asked: URL | null = null;
  constructor(readonly redirectUrl: string) {}
  get clientMetadata() {
    return { client_name: "Chat Helper", redirect_uris: [this.redirectUrl], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" };
  }
  state = () => "s-1";
  clientInformation = () => this.info;
  saveClientInformation = (i: NonNullable<Memory["info"]>) => void (this.info = i);
  tokens = () => this.keys;
  saveTokens = (k: NonNullable<Memory["keys"]>) => void (this.keys = k);
  redirectToAuthorization = (url: URL) => void (this.asked = url);
  saveCodeVerifier = (v: string) => void (this.verifier = v);
  codeVerifier = () => this.verifier;
}

let app: Server;
let redirect = "";
test.beforeAll(async () => {
  // The assistant's own page that receives the answer.
  app = createServer((_req, res) => res.setHeader("content-type", "text/html").end("<!doctype html><html data-hydrated><title>Assistant</title><h1>Back in the assistant</h1>"));
  await new Promise<void>((ready) => app.listen(0, "127.0.0.1", ready));
  redirect = `http://127.0.0.1:${(app.address() as { port: number }).port}/callback`;
});
test.afterAll(() => void app.close());

async function ask(): Promise<{ memory: Memory; transport: StreamableHTTPClientTransport }> {
  const memory = new Memory(redirect);
  const transport = new StreamableHTTPClientTransport(new URL(ADDRESS), { authProvider: memory });
  const refused = await new Client({ name: "e2e", version: "1" }).connect(transport).catch((e: unknown) => e);
  expect(refused).toBeInstanceOf(UnauthorizedError);
  return { memory, transport };
}
async function finish(page: Page, { memory, transport }: Awaited<ReturnType<typeof ask>>): Promise<Client> {
  await expect(page.getByRole("heading", { name: "Back in the assistant" })).toBeVisible({ timeout: 15_000 });
  await transport.finishAuth(new URL(page.url()).searchParams);
  const client = new Client({ name: "e2e", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(ADDRESS), { authProvider: memory }));
  return client;
}
async function noViolations(page: Page, label: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`), label).toEqual([]);
}
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const assistants = (page: Page) => page.getByRole("region", { name: "AI assistants" });

test("approving keeps the request through sign-in, says what is allowed, and can be undone (US1)", async ({ page, request }) => {
  test.slow();
  const email = await newSignedInMember(page, request, "aiapprove");
  await page.context().clearCookies();
  const asking = await ask();

  // Signed out: sign in first, then the same request.
  await page.goto(asking.memory.asked!.toString());
  await expect(page).toHaveURL(/\/sign-in\?next=/);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("violet-kettle-orbit-27");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Connect Chat Helper?" })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("#approve-destination")).toContainText("an app on this computer");
  await expect(page.getByText(email)).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /Also allow recording/ })).not.toBeChecked();
  await noViolations(page, "approval page");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await sideways(page)).toBeLessThanOrEqual(0);

  await page.getByRole("button", { name: "Allow" }).click();
  const client = await finish(page, asking);
  expect((await client.listTools()).tools.length).toBe(18);

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/settings#ai-assistants");
  await expect(page.locator("#assistant-address")).toHaveText(ADDRESS);
  const row = assistants(page).getByRole("listitem").filter({ hasText: "Chat Helper" });
  await expect(row).toBeVisible();
  await row.getByRole("checkbox").check();
  await expect(assistants(page).getByRole("status")).toContainText("may now add and correct");
  await assistants(page).getByText("How to connect").click();
  await noViolations(page, "settings");
  await row.getByRole("button", { name: "Disconnect Chat Helper" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Disconnect" }).click();
  await expect(assistants(page).getByText("No assistant is connected.")).toBeVisible();
  await expect(client.callTool({ name: "get_overview", arguments: {} })).rejects.toThrow();
});

test("a request that is not genuine goes nowhere; refusing connects nothing (US1)", async ({ page, request }) => {
  await newSignedInMember(page, request, "airefuse");
  const asking = await ask();
  const forged = new URL(asking.memory.asked!);
  forged.searchParams.set("redirect_uri", "https://evil.example/cb");
  await page.goto(forged.toString());
  await expect(page.getByRole("heading", { name: "This connection request is not valid" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Allow" })).toHaveCount(0);

  await page.goto(asking.memory.asked!.toString());
  await page.getByRole("button", { name: "Refuse" }).click();
  await expect(page.getByRole("heading", { name: "Back in the assistant" })).toBeVisible();
  expect(new URL(page.url()).searchParams.get("error")).toBe("access_denied");
});

/** The chat's side of MCP Apps: a sealed frame, the first handshake, then the tool's result. */
async function showInChat(page: Page, view: string, result: unknown, theme: "light" | "dark") {
  await page.setContent(`<!doctype html><html data-hydrated><title>Chat</title><body style="margin:0"><iframe id="v" title="Report" sandbox="allow-scripts" style="border:0;width:100%;height:300px"></iframe></body></html>`);
  await page.evaluate(
    ({ view, result, theme }) => {
      const frame = document.getElementById("v") as HTMLIFrameElement;
      const log = ((window as unknown as { log: unknown[] }).log = [] as unknown[]);
      window.addEventListener("message", (e) => {
        if (e.source !== frame.contentWindow) return;
        const m = e.data;
        log.push(m);
        const post = (x: object) => frame.contentWindow!.postMessage({ jsonrpc: "2.0", ...x }, "*");
        if (m.method === "ui/initialize") post({ id: m.id, result: { protocolVersion: "2026-01-26", hostInfo: { name: "chat", version: "1" }, hostCapabilities: { openLinks: {} }, hostContext: { theme } } });
        if (m.method === "ui/notifications/initialized") post({ method: "ui/notifications/tool-result", params: result });
        if (m.method === "ui/notifications/size-changed") frame.style.height = `${m.params.height}px`;
        if (m.method === "ui/open-link") post({ id: m.id, result: {} });
      });
      // The policy chats put on a view that asks for nothing: no network at all.
      const policy = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:">`;
      frame.srcdoc = view.replace("<head>", `<head>${policy}`);
    },
    { view, result, theme },
  );
}

test("a visual report: in the chat, saved in the app, downloaded, hidden, renamed and deleted (US2)", async ({ page, request }) => {
  test.setTimeout(150_000);
  await newSignedInMember(page, request, "aireport");
  await loadDemoFromSettings(page);

  // Without an assistant: how to start, and an example with the user's own figures.
  await page.goto("/reports");
  await page.getByRole("link", { name: "Saved", exact: true }).click();
  await expect(page.getByText("No saved reports yet")).toBeVisible();
  await page.getByRole("link", { name: "See an example with your own figures" }).click();
  await expect(page.getByRole("heading", { name: "My year so far" })).toBeVisible({ timeout: 20_000 });

  const asking = await ask();
  await page.goto(asking.memory.asked!.toString());
  await page.getByRole("button", { name: "Allow" }).click();
  const client = await finish(page, asking);
  const result = await client.callTool({
    name: "create_report",
    arguments: {
      title: "Where the money went",
      period: "last_12_months",
      blocks: [
        { type: "key_figures", figures: ["income", "spending", "savings_rate"] },
        { type: "commentary", title: "In short", text: "Rent is the largest part.\n\nGroceries follow." },
        { type: "trend", measures: ["income", "spending"] },
        { type: "breakdown", of: "spending", by: "category", width: "half" },
        { type: "ranking", of: "spending", by: "payee", width: "half" },
        { type: "matrix", of: "spending" },
      ],
    },
  });
  expect(result.isError, JSON.stringify(result.content)).toBeFalsy();
  const { contents } = await client.readResource({ uri: "ui://finance-tracker/report.html" });
  const view = (contents[0] as { text: string }).text;

  const problems: string[] = [];
  page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
  for (const [theme, width] of [["light", 760], ["dark", 760], ["light", 360]] as const) {
    await page.setViewportSize({ width, height: 900 });
    await showInChat(page, view, result, theme);
    const frame = page.frameLocator("#v");
    await expect(frame.getByRole("heading", { name: "Where the money went" })).toBeVisible();
    await expect(frame.getByText("Written by Chat Helper, an AI assistant")).toBeVisible();
    expect(await frame.locator("html").getAttribute("data-theme")).toBe(theme);
    // The frame grows to the whole report, and the report never scrolls sideways.
    await expect.poll(async () => (await page.locator("#v").boundingBox())!.height).toBeGreaterThan(900);
    expect(await frame.locator("html").evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
    await frame.getByRole("button", { name: "Open in Finance Tracker" }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { log: { method?: string; params?: { url?: string } }[] }).log.find((m) => m.method === "ui/open-link")?.params?.url)).toContain("/reports/saved/");
    await page.screenshot({ path: test.info().outputPath(`chat-${theme}-${width}.png`), fullPage: true });
  }
  expect(problems).toEqual([]);

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/reports/saved");
  await page.getByRole("link", { name: "Where the money went" }).click();
  await expect(page.locator("#saved-report")).toContainText("Rent is the largest part.", { timeout: 20_000 });
  await noViolations(page, "saved report");
  for (const scheme of ["PNG", "PDF"] as const) {
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: scheme === "PNG" ? "Save image" : "Save PDF" }).click()]);
    expect(download.suggestedFilename()).toBe(`Where-the-money-went.${scheme.toLowerCase()}`);
    const bytes = await readFile(await download.path());
    expect(bytes.length).toBeGreaterThan(40_000);
    expect(bytes.subarray(0, 4).toString("latin1")).toBe(scheme === "PNG" ? "\x89PNG" : "%PDF");
    await download.saveAs(test.info().outputPath(`report.${scheme.toLowerCase()}`));
  }
  await page.screenshot({ path: test.info().outputPath("saved.png"), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await sideways(page)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.getByRole("switch", { name: "Hide balances" }).click();
  await expect(page.locator("#saved-report")).toHaveCount(0);
  await expect(page.getByText("hidden because Hide balances is on")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save image" })).toBeDisabled();
  await page.getByRole("switch", { name: "Hide balances" }).click();

  await page.getByRole("button", { name: "Rename" }).click();
  await page.getByLabel("Name", { exact: true }).fill("My year");
  await page.getByRole("dialog").getByRole("button", { name: "Rename" }).click();
  await expect(page.locator("#saved-report").getByRole("heading", { name: "My year" })).toBeVisible();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page).toHaveURL(/\/reports\/saved$/);
  await expect(page.getByText("No saved reports yet")).toBeVisible();
});
