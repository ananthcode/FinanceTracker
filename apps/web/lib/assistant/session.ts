import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  categoryPath,
  DEFAULT_PREFERENCES,
  formatAmountInput,
  indexCategories,
  parseAmountInput,
  resolveReportPeriod,
  todayInZone,
  transactionLabel,
  UNCATEGORISED_ID,
  type DateFormat,
  type Period,
  type Preferences,
  type ReportPeriod,
  type TransactionView,
} from "@ft/core";
// Not a screen: an assistant is given amounts and dates as text, in the user's own formats.
// eslint-disable-next-line no-restricted-imports
import { formatDate, formatMoney } from "@ft/core";
import { AssistantError, getPreferences, listAccounts, listCategories, listPayees, listTags, type CurrentAssistant } from "@ft/db";
import { loadPosition } from "@/lib/position-data";
import { siteUrl } from "./oauth";
import { once } from "./reports";

/** Something the assistant can put right or should tell the user: its message is the tool's answer. */
export class Problem extends Error {}

export type NameKind = "account" | "payee" | "person" | "category" | "tag";
export interface Named {
  id: string;
  name: string;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fold = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s*[›>/]\s*/g, " › ").replace(/\s+/g, " ").trim();

/**
 * Finds what a name or id means. An exact name (ignoring case) always wins; a part of exactly one name is
 * enough for looking up but not for recording (`strict`), where a wrong guess would change records.
 */
export function matchName(list: readonly Named[], text: string, what: string, strict: boolean): Named {
  const wanted = text.trim();
  if (UUID.test(wanted)) {
    const byId = list.find((x) => x.id === wanted.toLowerCase());
    if (byId) return byId;
    throw new Problem(`No ${what} has the id ${wanted}. Use find_names.`);
  }
  const key = fold(wanted);
  const exact = list.filter((x) => fold(x.name) === key);
  // A category is also known by its own name, without its parents.
  const own = exact.length > 0 ? exact : list.filter((x) => fold(x.name).split(" › ").at(-1) === key);
  if (own.length === 1) return own[0]!;
  const near = own.length > 1 ? own : list.filter((x) => key !== "" && (fold(x.name).includes(key) || key.includes(fold(x.name))));
  if (near.length === 1 && !strict) return near[0]!;
  if (near.length === 0) throw new Problem(`No ${what} is called "${wanted}". Use find_names to see the names, or ask the user.`);
  throw new Problem(
    `"${wanted}" is not the exact name of one ${what}. Did the user mean: ${near.slice(0, 5).map((x) => `"${x.name}" (id ${x.id})`).join(", ")}${near.length > 5 ? `, or one of ${near.length - 5} more` : ""}?`,
  );
}

export type Session = ReturnType<typeof openSession> extends Promise<infer S> ? S : never;

/** One tool call by one connected assistant: its user's preferences and names, and how to show values. */
export async function openSession(db: SupabaseClient, assistant: CurrentAssistant) {
  const prefs: Preferences = (await getPreferences(db, assistant.userId)) ?? DEFAULT_PREFERENCES;
  const today = todayInZone(prefs.timezone);
  const currency = prefs.baseCurrency;
  const accounts = once(() => listAccounts(db));
  const payees = once(() => listPayees(db));
  const categories = once(() => listCategories(db));
  const tags = once(() => listTags(db));
  const position = once(() => loadPosition(db, prefs));

  const lists: Record<NameKind, () => Promise<Named[]>> = {
    account: async () => (await accounts()).map(({ id, name }) => ({ id, name })),
    payee: async () => (await payees()).map(({ id, name }) => ({ id, name })),
    person: async () => (await payees()).filter((p) => p.kind === "person").map(({ id, name }) => ({ id, name })),
    category: once(async () => {
      const all = await categories();
      const index = indexCategories(all);
      return all.map((c) => ({ id: c.id, name: categoryPath(c.id, index) }));
    }),
    tag: () => tags(),
  };

  const amount = (minor: bigint) => ({ amount: formatAmountInput(minor, currency), text: formatMoney(minor, currency, prefs) });
  const date = (iso: string) => formatDate(iso, { dateFormat: prefs.dateFormat as DateFormat });

  return {
    db,
    assistant,
    prefs,
    today,
    currency,
    accounts,
    payees,
    categories,
    tags,
    position,
    amount,
    date,
    lists,
    names: (kind: NameKind) => lists[kind](),
    async find(kind: NameKind, text: string, strict = false): Promise<Named> {
      if (kind === "category" && fold(text) === UNCATEGORISED_ID) return { id: UNCATEGORISED_ID, name: "Uncategorised" };
      return matchName(await lists[kind](), text, kind, strict);
    },
    period: (p: ReportPeriod): Period => resolveReportPeriod(p, today, prefs.fyStartMonth),
    readAmount(text: string): bigint {
      const parsed = parseAmountInput(text, { currency });
      if (!parsed.ok || parsed.minor <= 0n) throw new Problem(`"${text}" is not an amount. Send a positive number such as "1250.50" (${currency}).`);
      return parsed.minor;
    },
    link: (path: string) => `${siteUrl()}${path}`,
    /** A transaction as an assistant reads it: names, not ids, and where to open it in the app. */
    async describe(rows: readonly TransactionView[]) {
      const [a, p, c, t] = await Promise.all([lists.account(), lists.payee(), lists.category(), tags()]);
      const nameIn = (list: readonly Named[]) => {
        const map = new Map(list.map((x) => [x.id, x.name]));
        return (id: string | null) => (id ? (map.get(id) ?? "(deleted)") : undefined);
      };
      const [account, payee, category, tag] = [nameIn(a), nameIn(p), nameIn(c), nameIn(t)];
      return rows.map((x) => ({
        id: x.id,
        date: x.date,
        what: transactionLabel(x, { account: (id) => account(id)!, payee: (id) => payee(id)! }),
        kind: x.kind,
        ...amount(x.amountMinor),
        money: x.kind === "transfer" ? "moved" : x.flow,
        account: account(x.accountId),
        to_account: account(x.toAccountId),
        payee: payee(x.payeeId),
        category: category(x.categoryId),
        split:
          x.lines.length > 0
            ? x.lines.map((l) => ({ ...amount(l.amountMinor), category: category(l.categoryId), person: payee(l.personId), notes: l.notes ?? undefined }))
            : undefined,
        tags: x.tagIds.length > 0 ? x.tagIds.map((id) => tag(id)) : undefined,
        notes: x.notes ?? undefined,
        reference: x.reference ?? undefined,
        status: x.status === "uncleared" ? undefined : x.status,
        counted: x.confirmed && x.status !== "void" ? undefined : false,
        warranty_until: x.warrantyUntil ?? undefined,
        link: `${siteUrl()}/transactions/${x.id}`,
      }));
    },
  };
}

/** What to say for a refusal by the database. */
export function explain(err: AssistantError): string {
  switch (err.code) {
    case "AI_RECORDING_OFF":
      return `Recording is switched off for this connection. The user can switch it on in Finance Tracker: ${siteUrl()}/settings#ai-assistants. Nothing was changed.`;
    case "LIMIT_REACHED":
      return "There are already 200 saved reports. The user can delete some in Reports, Saved. Nothing was saved.";
    case "NOT_FOUND":
      return "That is no longer there.";
    case "AI_NOT_ALLOWED":
      return "Assistants cannot do that in Finance Tracker.";
    case "AI_KEY_INVALID":
    case "USER_INACTIVE":
      return "This connection has ended. The user can connect again.";
    default:
      return "Finance Tracker could not do that just now. Nothing was changed. Try again in a moment.";
  }
}
