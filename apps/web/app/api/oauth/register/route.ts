import { z } from "zod";
import { clientAddressOf } from "@/lib/api/handler";
import { oauthError, oauthJson } from "@/lib/assistant/oauth";
import { hitRateLimit } from "@/lib/rate-limit";
import { appRpc } from "@/lib/supabase/admin";

const PER_HOUR = 30;
const Body = z.object({ client_name: z.string().max(200).optional(), redirect_uris: z.array(z.string().max(500)).min(1).max(5) }).loose();

/** The name is shown on the approval page: one line, without characters that hide or reorder text. */
const shownName = (name: string | undefined) =>
  (name ?? "").replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "").replace(/\s+/g, " ").trim().slice(0, 80).trim() || "AI assistant";

/**
 * POST /api/oauth/register: an assistant introduces itself (RFC 7591, R11). This gives no access; the user
 * still has to approve. A request with no usable return address is refused.
 */
export async function POST(request: Request) {
  try {
    if (!(await hitRateLimit("assistant-register", clientAddressOf(request), 3600, PER_HOUR))) {
      return oauthError("temporarily_unavailable", "Too many requests. Please try again later.", 429);
    }
    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return oauthError("invalid_client_metadata", "Send client_name and one to five redirect_uris.");
    const name = shownName(parsed.data.client_name);
    const { data, error } = await appRpc<string>("ai_register_client", { p_name: name, p_redirect_uris: parsed.data.redirect_uris });
    if (error?.message.includes("VALIDATION_FAILED")) return oauthError("invalid_redirect_uri", "Return addresses must use https, or be on this computer.");
    if (error || !data) return oauthError("temporarily_unavailable", "Please try again.", 503);
    return oauthJson(
      {
        client_id: data,
        client_id_issued_at: Math.floor(Date.now() / 1000),
        client_name: name,
        redirect_uris: parsed.data.redirect_uris,
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      },
      201,
    );
  } catch {
    return oauthError("temporarily_unavailable", "Please try again.", 503);
  }
}
