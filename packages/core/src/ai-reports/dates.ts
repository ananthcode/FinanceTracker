/** Calendar arithmetic on `yyyy-MM-dd` for reports (no time zones involved). */
const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** `n` months later; a day the month does not have becomes its last day. */
export function addMonthsIso(iso: string, n: number): string {
  const d = utc(iso);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString().slice(0, 10);
}

export function shiftDays(iso: string, n: number): string {
  const d = utc(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export const daysBetween = (from: string, to: string): number => Math.round((utc(to).getTime() - utc(from).getTime()) / 86_400_000);

export const monthsInclusive = (from: string, to: string): number =>
  (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1;

/** 0 = Monday … 6 = Sunday. */
export const weekdayOf = (iso: string): number => (utc(iso).getUTCDay() + 6) % 7;
