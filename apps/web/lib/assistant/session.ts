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
import { fold, matchName, Problem, type Named, type NameKind } from "./names";
import { siteUrl } from "./oauth";
import { once } from "./reports";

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
