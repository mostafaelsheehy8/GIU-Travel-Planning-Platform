/**
 * Itinerary money (ITN-10, ITN-14, ITN-16, ITN-18). The backend stores an
 * integer in the currency's smallest unit and uses the same rule as here
 * (backend/src/itineraries/fx/money-conversion.ts): JPY has no decimals,
 * every other supported currency has 2. The shared formatMoney in lib/format
 * always divides by 100, which would be wrong for JPY.
 */
export function minorUnitDigits(currency: string): number {
  return currency === "JPY" ? 0 : 2;
}

/** 125000 EGP -> "EGP 1,250.00"; 1500 JPY -> "JPY 1,500". */
export function formatItineraryMoney(amount: number, currency: string): string {
  const digits = minorUnitDigits(currency);
  const major = amount / 10 ** digits;
  const text = major.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${currency} ${text}`;
}

/** The amount as the user typed it, for a form field: 1250 EGP -> "12.50". */
export function toAmountText(amount: number, currency: string): string {
  const digits = minorUnitDigits(currency);
  return (amount / 10 ** digits).toFixed(digits);
}

/** The message when parseAmount refuses what was typed. */
export function amountHint(currency: string): string {
  return minorUnitDigits(currency) === 0 ? "Enter a whole number, for example 1500." : "Enter an amount like 12.50.";
}

/**
 * What the user typed ("12.5", "1,250.00") in the smallest unit, or null when
 * it is not a plain non-negative number with at most the currency's
 * decimals. The backend still validates the result.
 */
export function parseAmount(text: string, currency: string): number | null {
  const digits = minorUnitDigits(currency);
  const clean = text.trim().replace(/,/g, "");
  const pattern = digits === 0 ? /^\d+$/ : new RegExp(`^\\d+(\\.\\d{1,${digits}})?$`);
  if (!pattern.test(clean)) return null;
  const [whole, fraction = ""] = clean.split(".");
  return Number(whole) * 10 ** digits + Number(fraction.padEnd(digits, "0") || 0);
}
