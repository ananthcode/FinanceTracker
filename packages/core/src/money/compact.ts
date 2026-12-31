import { currencySymbol, minorUnitsOf, type MoneyFormatPrefs } from "./format";

/**
 * A short amount for chart axes and tight cells: "₹1.2L", "₹45K", "₹3.4Cr" (Indian) or "₹120K", "₹34M"
 * (international). Integer arithmetic only; rounded half away from zero to one decimal. The exact amount
 * is always shown beside or behind it.
 */
export function formatMoneyCompact(minor: bigint, currency: string, prefs: MoneyFormatPrefs): string {
  const unit = 10n ** BigInt(minorUnitsOf(currency));
  const abs = minor < 0n ? -minor : minor;
  const steps: [bigint, string][] =
    prefs.numberFormat === "indian"
      ? [[10_000_000n, "Cr"], [100_000n, "L"], [1_000n, "K"]]
      : [[1_000_000_000n, "B"], [1_000_000n, "M"], [1_000n, "K"]];
  const tenthsOf = (size: bigint) => (abs * 20n + unit * size) / (unit * size * 2n);
  const whole = (abs * 2n + unit) / (unit * 2n);
  let tenths = whole * 10n; // whole units below a thousand
  let suffix = "";
  // Compare after rounding, so 99,999 reads "1L" and not "100K".
  for (const [size, s] of steps) {
    if (whole >= 1_000n && tenthsOf(size) >= 10n) {
      tenths = tenthsOf(size);
      suffix = s;
      break;
    }
  }
  const text = tenths % 10n === 0n ? String(tenths / 10n) : `${tenths / 10n}.${tenths % 10n}`;
  return `${minor < 0n && tenths > 0n ? "-" : ""}${currencySymbol(currency)}${text}${suffix}`;
}
