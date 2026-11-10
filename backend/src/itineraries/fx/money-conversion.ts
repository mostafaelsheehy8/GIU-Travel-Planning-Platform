/** Thrown when the rates in hand have no rate for a currency that is needed. */
export class RateUnavailableError extends Error {
  constructor(readonly currency: string) {
    super(`No exchange rate is available for ${currency}`);
  }
}

/**
 * How many digits a currency's smallest unit has after the decimal point.
 * Team decision (API-CONTRACTS.md section 7): JPY has none, and the other
 * supported currencies have two.
 */
export function minorUnitDigits(currency: string): number {
  return currency === 'JPY' ? 0 : 2;
}

/**
 * ITN-18: converts an amount between two currencies.
 *
 * `amount` is in the smallest unit of `from` and the result is in the smallest
 * unit of `to`, rounded to the nearest whole unit (halves round up). `rates`
 * are units of each currency per 1 unit of one common base, so any pair is
 * converted through that base: EGP -> EUR is EGP -> base -> EUR.
 */
export function convertMinorUnits(
  amount: number,
  from: string,
  to: string,
  rates: Record<string, number>,
): number {
  if (from === to) return amount;
  const fromRate = rates[from];
  const toRate = rates[to];
  if (!isUsableRate(fromRate)) throw new RateUnavailableError(from);
  if (!isUsableRate(toRate)) throw new RateUnavailableError(to);

  const inMajorUnits = amount / 10 ** minorUnitDigits(from);
  const converted = (inMajorUnits / fromRate) * toRate;
  return Math.round(converted * 10 ** minorUnitDigits(to));
}

function isUsableRate(rate: unknown): rate is number {
  return typeof rate === 'number' && Number.isFinite(rate) && rate > 0;
}
