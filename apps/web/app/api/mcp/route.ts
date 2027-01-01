import { createMcpHandler } from "mcp-handler";
import { AssistantError, createAssistantClient, touchAssistant } from "@ft/db";
import { newErrorId } from "@/lib/api/errors";
import { logError } from "@/lib/api/log";
import { ACCESS_KEY, siteUrl } from "@/lib/assistant/oauth";
import { INSTRUCTIONS, registerTools } from "@/lib/assistant/tools";
import { publicEnv } from "@/lib/env";
import { hitRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const PER_MINUTE = 120;

const handler = createMcpHandler(registerTools, {
  serverInfo: { name: "Finance Tracker", version: "1.0.0" },
  instructions: INSTRUCTIONS,
  maxSubscriptions: 0,
  telemetry: false,
});

const refuse = (status: number, error: string, message: string, headers: Record<string, string> = {}) =>
  Response.json({ jsonrpc: "2.0", id: null, error: { code: -32001, message }, error_code: error }, { status, headers: { "Cache-Control": "no-store", ...headers } });

/** 401 tells the assistant where to sign in (RFC 9728); it then opens the approval page for the user. */
const signIn = (withKey: boolean) =>
  refuse(401, "invalid_token", withKey ? "This connection has ended or its key has expired." : "Connect to Finance Tracker first.", {
    "WWW-Authenticate": `Bearer ${withKey ? 'error="invalid_token", ' : ""}resource_metadata="${siteUrl()}/.well-known/oauth-protected-resource/api/mcp"`,
  });

/**
 * /api/mcp: the one address AI assistants connect to (R11, FR-001). Needs an assistant's own key in the
 * Authorization header: cookies and app sign-ins are not looked at, so a web page cannot use a signed-in
 * browser to reach it. What the key may do is decided in the database (app.ai_gate), not here.
 */
async function serve(request: Request): Promise<Response> {
  const [scheme, key] = (request.headers.get("authorization") ?? "").split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !key) return signIn(false);
  if (!ACCESS_KEY.test(key)) return signIn(true);
  try {
    if (!(await hitRateLimit("assistant", key, 60, PER_MINUTE))) {
      return refuse(429, "slow_down", "Too many requests. Wait a minute.", { "Retry-After": "60" });
    }
    const assistant = await touchAssistant(createAssistantClient({ url: publicEnv.supabaseUrl, anonKey: publicEnv.supabaseAnonKey }, key));
    request.auth = { token: key, clientId: assistant.clientId, scopes: [], extra: { assistant } };
  } catch (err) {
    if (err instanceof AssistantError && (err.code === "AI_KEY_INVALID" || err.code === "USER_INACTIVE")) return signIn(true);
    logError({ errorId: newErrorId(), route: "/api/mcp", errorClass: err instanceof Error ? err.name : "UnknownError", status: 503 });
    return refuse(503, "unavailable", "Finance Tracker is not available just now. Try again in a moment.", { "Retry-After": "10" });
  }
  return handler(request);
}

export { serve as GET, serve as POST, serve as DELETE };
