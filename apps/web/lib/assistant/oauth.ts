import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { serverEnv } from "@/lib/env.server";
import { sha256Hex } from "@/lib/rate-limit";
import { appRpc } from "@/lib/supabase/admin";

/**
 * This site as the sign-in server for AI assistants (R11-01): OAuth 2.1 with PKCE S256, public clients and
 * registration by the assistant itself. The keys it gives out are random and only their hashes are stored;
 * they mean nothing to Supabase Auth, Storage or the rest of this site's API.
 */
export const siteUrl = () => new URL(serverEnv().webBaseUrl).origin;
export const mcpUrl = () => `${siteUrl()}/api/mcp`;

export const ACCESS_KEY = /^fta_[A-Za-z0-9_-]{43}$/;
export const newSecret = (prefix: "fta" | "ftr" | "ftc") => `${prefix}_${randomBytes(32).toString("base64url")}`;
export const hashSecret = (secret: string) => sha256Hex(secret);
/** PKCE S256 (RFC 7636): what the assistant must have sent when it asked, from the verifier it shows now. */
export const challengeOf = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");

/** The assistant may name what it wants access to (RFC 8707): only this server is accepted. */
export const isOurResource = (resource: string | null | undefined) => !resource || resource.replace(/\/$/, "") === mcpUrl() || resource.replace(/\/$/, "") === siteUrl();

export type OAuthErrorCode =
  | "invalid_request"
  | "invalid_client_metadata"
  | "invalid_redirect_uri"
  | "invalid_grant"
  | "invalid_target"
  | "unsupported_grant_type"
  | "temporarily_unavailable";

const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" };
export const oauthJson = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE });
export const oauthError = (error: OAuthErrorCode, description: string, status = 400) => oauthJson({ error, error_description: description }, status);

/** New access and refresh keys, made here and handed out only if the database accepts their hashes. */
export async function issueKeys(accept: (hashes: { p_access_hash: string; p_refresh_hash: string }) => ReturnType<typeof appRpc<{ ok?: boolean; error?: string }>>): Promise<Response> {
  const access = newSecret("fta");
  const refresh = newSecret("ftr");
  const { data, error } = await accept({ p_access_hash: hashSecret(access), p_refresh_hash: hashSecret(refresh) });
  if (error) return oauthError("temporarily_unavailable", "Please try again.", 503);
  if (!data?.ok) return oauthError("invalid_grant", "This approval or key is no longer valid. Connect again.");
  return oauthJson({ access_token: access, token_type: "Bearer", expires_in: 3600, refresh_token: refresh });
}
