import { z } from "zod";
import { clientAddressOf } from "@/lib/api/handler";
import { hashSecret, oauthError } from "@/lib/assistant/oauth";
import { hitRateLimit } from "@/lib/rate-limit";
import { appRpc } from "@/lib/supabase/admin";

/** POST /api/oauth/revoke: the assistant ends its own connection (RFC 7009). An unknown key is not an error. */
export async function POST(request: Request) {
  try {
    if (!(await hitRateLimit("assistant-key", clientAddressOf(request), 60, 120))) return oauthError("temporarily_unavailable", "Please try again later.", 429);
    const form = new URLSearchParams(await request.text());
    const token = form.get("token");
    const client = form.get("client_id");
    if (!token || !z.uuid().safeParse(client).success) return oauthError("invalid_request", "token and client_id are needed.");
    const { error } = await appRpc("ai_revoke", { p_client: client, p_key_hash: hashSecret(token) });
    if (error) return oauthError("temporarily_unavailable", "Please try again.", 503);
    return new Response(null, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch {
    return oauthError("temporarily_unavailable", "Please try again.", 503);
  }
}
