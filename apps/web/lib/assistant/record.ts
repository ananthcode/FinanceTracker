import "server-only";
import { createHash } from "node:crypto";
import { Change, formatHlc, TransactionCreateFields, TransactionUpdateFields, type ChangeInput, type RejectionCode } from "@ft/core";
import { getTransaction, recordAsAssistant, searchTransactions } from "@ft/db";
import { Problem } from "./names";
import type { Session } from "./session";

/** Recording by an assistant (R11 US3): the same changes the app sends, so the same rules apply. */

const uuidFrom = (text: string) => {
  const h = createHash("sha256").update(text).digest("hex");
  // Shaped as a version 8 (custom) UUID, RFC 9562.
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

const REASONS: Partial<Record<RejectionCode, string>> = {
  DATE_BEFORE_OPENING: "The date is before the account's (or person's) opening date.",
  ACCOUNT_INACTIVE: "That account is archived or deleted.",
  INVALID_PERSON: "That payee is not a person. People are kept under People in the app.",
  INVALID_CATEGORY: "That category does not fit this kind of transaction (income categories are for income, the others for expenses and refunds).",
  INVALID_PLAN_LINK: "It cannot be linked to that planned payment.",
  LINES_MISMATCH: "The split no longer adds up to the amount.",
  LIMIT_REACHED: "A limit was reached.",
  NOT_FOUND: "Something it refers to no longer exists.",
};

/** The rules core knows, said before anything is sent. */
function check(schema: { safeParse(v: unknown): { success: boolean; error?: { issues: { message: string }[] } } }, fields: Record<string, unknown>) {
  const parsed = schema.safeParse(fields);
  if (!parsed.success) throw new Problem(`Not recorded: ${[...new Set(parsed.error!.issues.map((i) => i.message))].join(". ")}.`);
}

async function send(s: Session, change: Omit<ChangeInput, "hlc">) {
  const device = createHash("sha256").update(s.assistant.connectionId).digest("hex").slice(0, 16);
  const full = Change.parse({ ...change, hlc: formatHlc({ wall: Date.now(), counter: 0, device }) });
  const [result] = await recordAsAssistant(s.db, [full as ChangeInput]);
  if (!result || result.status === "rejected") {
    throw new Problem(`Not recorded: ${(result?.code && REASONS[result.code]) ?? "Finance Tracker did not accept it. Check the details with the user."}`);
  }
  return result;
}

const shown = async (s: Session, id: string) => {
  const saved = await getTransaction(s.db, id);
  return saved ? (await s.describe([saved]))[0]! : null;
};

/**
 * Adds one transaction. The same request sent twice adds it once: its ids come from its content. A likely
 * duplicate (same day, amount, account, kind and payee) is not added unless the user wants it.
 */
export async function addTransaction(s: Session, fields: Record<string, unknown>, allowDuplicate: boolean) {
  check(TransactionCreateFields, fields);
  if (!allowDuplicate) {
    const day = fields.date as string;
    const amount = fields.amountMinor as string;
    const { rows } = await searchTransactions(
      s.db,
      { from: day, to: day, minMinor: amount, maxMinor: amount, kinds: [fields.kind as never], ...(fields.accountId ? { accountId: fields.accountId as string } : {}) },
      null,
      20,
    );
    const same = rows.find((r) => r.payeeId === (fields.payeeId ?? null) && r.toAccountId === (fields.toAccountId ?? null) && r.status !== "void");
    if (same) {
      return {
        recorded: false,
        reason: "A matching transaction is already there: same day, amount, account and payee. Ask the user; if it really happened twice, call again with allow_duplicate true.",
        existing: (await s.describe([same]))[0],
      };
    }
  }
  const window = Math.floor(Date.now() / 600_000);
  const lines = ((fields.lines as Record<string, unknown>[] | undefined) ?? []).map((line) => ({ ...line, id: undefined }));
  const seed = allowDuplicate ? crypto.randomUUID() : `${s.assistant.connectionId}|${window}|${JSON.stringify(Object.entries({ ...fields, lines }).sort(([a], [b]) => (a < b ? -1 : 1)))}`;
  let id = uuidFrom(`entity|${seed}`);
  const result = await send(s, { changeId: uuidFrom(`change|${seed}`), entity: "transaction", entityId: id, kind: "create", fields });
  let saved = await shown(s, id);
  if (!saved && result.status === "duplicate") {
    // Recorded moments ago and deleted by the user since: this is a new wish.
    id = crypto.randomUUID();
    await send(s, { changeId: crypto.randomUUID(), entity: "transaction", entityId: id, kind: "create", fields });
    saved = await shown(s, id);
  }
  return { recorded: true, transaction: saved, undo: "The user can change or delete it in the app with the link." };
}

export async function changeTransaction(s: Session, id: string, fields: Record<string, unknown>) {
  check(TransactionUpdateFields, fields);
  const before = await shown(s, id);
  if (!before) throw new Problem("That transaction does not exist, or was deleted. Nothing was changed.");
  const result = await send(s, { changeId: crypto.randomUUID(), entity: "transaction", entityId: id, kind: "update", fields });
  if (result.appliedFields.length === 0 && result.ignoredFields.length > 0) {
    throw new Problem("Not changed: the user changed the same details more recently on another device.");
  }
  return { changed: true, before, after: await shown(s, id) };
}
