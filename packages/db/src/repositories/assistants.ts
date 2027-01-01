import type { SupabaseClient } from "@supabase/supabase-js";
import { ChangeResult, type ChangeInput } from "@ft/core";

/** AI connections (R11, specs/011-ai-connections/data-model.md). The caller's client: own rows only. */
export interface AssistantConnection {
  id: string;
  name: string;
  /** Where approvals go back to: the provider's address, or this computer. */
  host: string;
  canRecord: boolean;
  approvedAt: string;
  lastUsedAt: string | null;
}

export async function listAssistants(db: SupabaseClient): Promise<AssistantConnection[]> {
  const { data, error } = await db
    .from("ai_connections")
    .select("id, name, host, can_record, approved_at, last_used_at")
    .is("revoked_at", null)
    .order("approved_at", { ascending: false });
  if (error) throw new Error(`ASSISTANTS_READ_FAILED: ${error.code ?? ""}`);
  return data.map((r) => ({
    id: r.id as string,
    name: r.name as string,
    host: r.host as string,
    canRecord: r.can_record as boolean,
    approvedAt: r.approved_at as string,
    lastUsedAt: (r.last_used_at as string | null) ?? null,
  }));
}

/** The assistant asking for approval, or null when it or its return address is not registered. */
export async function assistantForApproval(db: SupabaseClient, clientId: string, redirectUri: string): Promise<{ name: string; connected: boolean } | null> {
  const { data, error } = await db.schema("app").rpc("ai_client_for_approval", { p_client: clientId, p_redirect_uri: redirectUri });
  if (error) throw new Error(`ASSISTANT_READ_FAILED: ${error.code ?? ""}`);
  return (data as { name: string; connected: boolean } | null) ?? null;
}

const KNOWN = ["LIMIT_REACHED", "VALIDATION_FAILED", "USER_INACTIVE", "AI_KEY_INVALID", "AI_RECORDING_OFF", "AI_NOT_ALLOWED", "NOT_FOUND"] as const;
export type AssistantErrorCode = (typeof KNOWN)[number] | "UNAVAILABLE";

/** A refusal the database gave by name. Never carries the database's own message (it may quote values). */
export class AssistantError extends Error {
  constructor(readonly code: AssistantErrorCode) {
    super(code);
    this.name = "AssistantError";
  }
}
export function assistantError(error: { message: string }): AssistantError {
  return new AssistantError(KNOWN.find((c) => error.message.includes(c)) ?? "UNAVAILABLE");
}

export async function approveAssistant(
  db: SupabaseClient,
  input: { clientId: string; redirectUri: string; challenge: string; codeHash: string; canRecord: boolean },
): Promise<string> {
  const { data, error } = await db.schema("app").rpc("ai_approve", {
    p_client: input.clientId,
    p_redirect_uri: input.redirectUri,
    p_challenge: input.challenge,
    p_code_hash: input.codeHash,
    p_can_record: input.canRecord,
  });
  if (error) throw assistantError(error);
  return data as string;
}

export async function setAssistantRecording(db: SupabaseClient, id: string, canRecord: boolean): Promise<boolean> {
  const { data, error } = await db.schema("app").rpc("ai_set_recording", { p_connection: id, p_can_record: canRecord });
  if (error) throw assistantError(error);
  return data === true;
}

export async function disconnectAssistant(db: SupabaseClient, id: string): Promise<boolean> {
  const { data, error } = await db.schema("app").rpc("ai_disconnect", { p_connection: id });
  if (error) throw assistantError(error);
  return data === true;
}

// ------------------------------------------------------------------ as the assistant (createAssistantClient)

export interface CurrentAssistant {
  connectionId: string;
  userId: string;
  name: string;
  clientId: string;
  canRecord: boolean;
}

/** Who this access key belongs to; notes that it was used. */
export async function touchAssistant(db: SupabaseClient): Promise<CurrentAssistant> {
  const { data, error } = await db.schema("app").rpc("ai_touch");
  if (error) throw assistantError(error);
  return data as CurrentAssistant;
}

/** Records or edits transactions, when the user allowed it (app.ai_record). */
export async function recordAsAssistant(db: SupabaseClient, changes: ChangeInput[]): Promise<ChangeResult[]> {
  const { data, error } = await db.schema("app").rpc("ai_record", { p_changes: changes });
  if (error) throw assistantError(error);
  return ChangeResult.array().parse(data);
}
