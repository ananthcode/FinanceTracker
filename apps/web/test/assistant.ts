import { randomBytes } from "node:crypto";
import { Client, StreamableHTTPClientTransport, UnauthorizedError, type OAuthClientProvider } from "@modelcontextprotocol/client";
import { GET as serverMetadata } from "@/app/.well-known/oauth-authorization-server/route";
import { GET as resourceMetadata } from "@/app/.well-known/oauth-protected-resource/[[...path]]/route";
import { DELETE as mcpDelete, GET as mcpGet, POST as mcpPost } from "@/app/api/mcp/route";
import { POST as approve } from "@/app/api/oauth/approve/route";
import { POST as register } from "@/app/api/oauth/register/route";
import { POST as revoke } from "@/app/api/oauth/revoke/route";
import { POST as token } from "@/app/api/oauth/token/route";
import { mcpUrl } from "@/lib/assistant/oauth";
import { testAdmin } from "./fixtures";
import { bearerRequest, newMember, type TestMember } from "./sync";

/** A real MCP client talking to the route handlers in this process (R11 T012). Synthetic data only. */
export const REDIRECT = "http://127.0.0.1:45454/callback";

/** Each run comes from its own address (documentation range), so repeated runs do not use up each other's limits. */
const ADDRESS = `2001:db8::${randomBytes(2).toString("hex")}:${randomBytes(2).toString("hex")}`;

export const site = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
  const request = new Request(input, init);
  if (!request.headers.has("x-forwarded-for")) request.headers.set("x-forwarded-for", ADDRESS);
  const { pathname } = new URL(request.url);
  const method = request.method;
  const resource = /^\/\.well-known\/oauth-protected-resource(?:\/(.*))?$/.exec(pathname);
  if (resource) return resourceMetadata(request, { params: Promise.resolve({ path: resource[1]?.split("/") }) });
  if (pathname === "/.well-known/oauth-authorization-server") return serverMetadata();
  if (pathname === "/api/oauth/register" && method === "POST") return register(request);
  if (pathname === "/api/oauth/token" && method === "POST") return token(request);
  if (pathname === "/api/oauth/revoke" && method === "POST") return revoke(request);
  if (pathname === "/api/mcp") return method === "POST" ? mcpPost(request) : method === "DELETE" ? mcpDelete(request) : mcpGet(request);
  return new Response(null, { status: 404 });
};

/** What an assistant remembers about its connection. */
export class Memory implements OAuthClientProvider {
  redirectUrl = REDIRECT;
  info: Awaited<ReturnType<NonNullable<OAuthClientProvider["clientInformation"]>>>;
  keys: Awaited<ReturnType<OAuthClientProvider["tokens"]>>;
  verifier = "";
  asked: URL | null = null;
  constructor(readonly name = "Test Assistant") {}
  get clientMetadata() {
    return { client_name: this.name, redirect_uris: [REDIRECT], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" };
  }
  state() {
    return "state-123";
  }
  clientInformation() {
    return this.info;
  }
  saveClientInformation(info: NonNullable<typeof this.info>) {
    this.info = info;
  }
  tokens() {
    return this.keys;
  }
  saveTokens(keys: NonNullable<typeof this.keys>) {
    this.keys = keys;
  }
  redirectToAuthorization(url: URL) {
    this.asked = url;
  }
  saveCodeVerifier(v: string) {
    this.verifier = v;
  }
  codeVerifier() {
    return this.verifier;
  }
}

export async function setUpMember(prefix = "ai"): Promise<TestMember> {
  const m = await newMember(prefix);
  const { error } = await testAdmin().from("profiles").update({ display_name: "Test Member", setup_completed_at: new Date().toISOString() }).eq("user_id", m.id);
  if (error) throw new Error(`setup failed: ${error.message}`);
  return m;
}

/** The user's answer on the approval page. */
export async function answer(m: TestMember, asked: URL, choice: { allow?: boolean; canRecord?: boolean } = {}): Promise<Response> {
  const q = asked.searchParams;
  return approve(
    bearerRequest("http://localhost:3000/api/oauth/approve", m.token, "POST", {
      clientId: q.get("client_id"),
      redirectUri: q.get("redirect_uri"),
      challenge: q.get("code_challenge"),
      state: q.get("state"),
      resource: q.get("resource"),
      allow: choice.allow ?? true,
      canRecord: choice.canRecord ?? false,
    }),
  );
}

export const transportFor = (memory: Memory) => new StreamableHTTPClientTransport(new URL(mcpUrl()), { authProvider: memory, fetch: site });

/** The whole way: refused, discover, register, approve, exchange, connect. */
export async function connect(m: TestMember, options: { canRecord?: boolean; name?: string } = {}) {
  const memory = new Memory(options.name);
  const first = transportFor(memory);
  const refused = await new Client({ name: "test", version: "1" }).connect(first).then(
    () => null,
    (e: unknown) => e,
  );
  if (!(refused instanceof UnauthorizedError) || !memory.asked) throw new Error(`expected to be asked to sign in, got ${String(refused)}`);
  const res = await answer(m, memory.asked, options);
  if (res.status !== 200) throw new Error(`approve: ${res.status} ${await res.text()}`);
  const back = new URL(((await res.json()) as { to: string }).to);
  await first.finishAuth(back.searchParams);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(transportFor(memory));
  return { client, memory, back };
}

export async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as { type: string; text: string }[])[0]?.text ?? "";
  return { error: result.isError === true, text, meta: result._meta as Record<string, unknown> | undefined, get data() { return JSON.parse(text) as Record<string, never> & Record<string, unknown>; } };
}
