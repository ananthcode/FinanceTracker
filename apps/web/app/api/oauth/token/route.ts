import { z } from "zod";
import { clientAddressOf } from "@/lib/api/handler";
import { challengeOf, hashSecret, isOurResource, issueKeys, oauthError } from "@/lib/assistant/oauth";
import { hitRateLimit } from "@/lib/rate-limit";
import { appRpc } from "@/lib/supabase/admin";

/** Assistants share their provider's addresses, so this is generous; the keys themselves cannot be guessed. */
const PER_MINUTE = 120;

/**
 * POST /api/oauth/token: an approval code, or a refresh key, for new keys (R11-01). Codes work once and only
 * with the secret behind the request that asked for them (PKCE); a refresh key is replaced each time, and
 * using a replaced one ends the connection (app.ai_refresh).
 */
export async function POST(request: Request) {
  try {
    if (!(await hitRateLimit("assistant-key", clientAddressOf(request), 60, PER_MINUTE))) {
      return oauthError("temporarily_unavailable", "Too many requests. Please try again later.", 429);
    }
    const form = new URLSearchParams(await request.text());
    const get = (key: string) => (form.getAll(key).length === 1 ? form.get(key)! : null);
    const client = get("client_id");
    if (!z.uuid().safeParse(client).success) return oauthError("invalid_request", "client_id is missing or unknown.");
    if (!isOurResource(form.get("resource"))) return oauthError("invalid_target", "This server only gives access to its own address.");

    switch (get("grant_type")) {
      case "authorization_code": {
        const code = get("code");
        const redirect = get("redirect_uri");
        const verifier = get("code_verifier");
        if (!code || !redirect || !verifier || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) {
          return oauthError("invalid_request", "code, redirect_uri and code_verifier are needed.");
        }
        return await issueKeys((hashes) =>
          appRpc("ai_exchange_code", { p_client: client, p_code_hash: hashSecret(code), p_redirect_uri: redirect, p_challenge: challengeOf(verifier), ...hashes }),
        );
      }
      case "refresh_token": {
        const refresh = get("refresh_token");
        if (!refresh) return oauthError("invalid_request", "refresh_token is needed.");
        return await issueKeys((hashes) => appRpc("ai_refresh", { p_client: client, p_key_hash: hashSecret(refresh), ...hashes }));
      }
      default:
        return oauthError("unsupported_grant_type", "Use authorization_code or refresh_token.");
    }
  } catch {
    return oauthError("temporarily_unavailable", "Please try again.", 503);
  }
}
