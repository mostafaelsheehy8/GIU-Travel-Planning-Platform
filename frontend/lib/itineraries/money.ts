import { minorUnitDigits } from "@/lib/format";

/**
 * Typed amounts in itinerary forms (ITN-10, ITN-14, ITN-16). Amounts are
 * integers in the currency's smallest unit; they are shown with the shared
 * formatMoney, and minorUnitDigits is the shared rule (lib/format, the
 * backend's: JPY 0 decimals, the others 2).
 */

/** The amount as the user typed it, for a form field: 1250 EGP -> "12.50". */
export function toAmountText(amount: number, currency: string): string {
  const digits = minorUnitDigits(currency);
  return (amount / 10 ** digits).toFixed(digits);
}

/** The message when parseAmount refuses what was typed. */
export function amountHint(currency: string): string {
  return minorUnitDigits(currency) === 0
    ? "Enter a whole number, for example 1500."
    : "Enter an amount like 12.50.";
}

/**
 * What the user typed ("12.5", "1,250.00") in the smallest unit, or null when
 * it is not a plain non-negative number with at most the currency's
 * decimals. The backend still validates the result.
 */
export function parseAmount(text: string, currency: string): number | null {
  const digits = minorUnitDigits(currency);
  const clean = text.trim().replace(/,/g, "");
  const pattern =
    digits === 0 ? /^\d+$/ : new RegExp(`^\\d+(\\.\\d{1,${digits}})?$`);
  if (!pattern.test(clean)) return null;
  const [whole, fraction = ""] = clean.split(".");
  return (
    Number(whole) * 10 ** digits + Number(fraction.padEnd(digits, "0") || 0)
  );
}
