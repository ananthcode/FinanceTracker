import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  countedAccounts,
  monthOf,
  movementsFromTotals,
  peopleTotals,
  periodOf,
  personBalanceOf,
  planUnpaidForSafeToSpend,
  safeToSpend,
  summarise,
  todayInZone,
  type Month,
  type Preferences,
} from "@ft/core";
import { balanceMovements, listAccounts, listGroups, listPayees, searchTransactions } from "@ft/db";
import { loadPlan } from "./plan-data";

/**
 * Where the user stands today: accounts summary, safe to spend, and what people owe. The Dashboard and
 * connected assistants (R11) both read it here, so they always agree. Read with the caller's client (RLS).
 */
export async function loadPosition(supabase: SupabaseClient, prefs: Preferences, planMonths?: readonly Month[]) {
  const today = todayInZone(prefs.timezone);
  const month = periodOf("this_month", today, prefs.fyStartMonth);
  const currentMonth = monthOf(today);
  const [accounts, groups, people, totals, upcoming, plan] = await Promise.all([
    listAccounts(supabase),
    listGroups(supabase),
    listPayees(supabase, "person"),
    balanceMovements(supabase),
    searchTransactions(supabase, { upcoming: true, to: month.to }, null, 200),
    // R7: this month's unpaid plan items lower safe to spend.
    loadPlan(supabase, prefs, planMonths ?? "current"),
  ]);
  const movements = movementsFromTotals(accounts, totals.accounts);
  const summary = summarise(accounts, { view: prefs.accountsView, groups, people, movements, personMovements: totals.people });
  // Safe to spend counts accounts as net worth does, without people (money they owe is not in hand).
  const counted = countedAccounts([...summary.sections.flatMap((s) => s.rows), ...summary.archived]);
  const safe = safeToSpend({
    heldMinor: counted.heldMinor,
    cardOwedMinor: counted.cardOwedMinor,
    countedAccountIds: counted.ids,
    upcoming: upcoming.rows,
    monthEnd: month.to,
    bufferMinor: BigInt(prefs.bufferMinor),
    // Unpaid plan items not already counted as card owed or as an upcoming transaction (R7 FR-018).
    planUnpaidMinor: planUnpaidForSafeToSpend(plan.views.get(currentMonth)!, new Map(plan.items.map((i) => [i.id, i])), counted.ids, month.to),
  });
  const owing = peopleTotals(people, (p) => personBalanceOf(p, totals.people));
  return { today, month, currentMonth, accounts, groups, people, peopleMovements: totals.people, summary, counted, safe, owing, plan };
}
export type Position = Awaited<ReturnType<typeof loadPosition>>;
