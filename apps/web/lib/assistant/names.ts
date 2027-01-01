/** Something the assistant can put right or should tell the user: its message is the tool's answer. */
export class Problem extends Error {}

export type NameKind = "account" | "payee" | "person" | "category" | "tag";
export interface Named {
  id: string;
  name: string;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const fold = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s*[›>/]\s*/g, " › ").replace(/\s+/g, " ").trim();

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
