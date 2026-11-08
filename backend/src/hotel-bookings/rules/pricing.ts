/**
 * Money is stored as integers in the smallest unit (USD cents), per the team
 * contract. HTL-16: the total is the sum over rooms of nights x that room's
 * price per night at booking time.
 */
export function stayTotal(pricesPerNight: number[], nights: number): number {
  if (!Number.isInteger(nights) || nights < 1) {
    throw new Error('nights must be a whole number of at least 1');
  }
  return pricesPerNight.reduce((total, price) => {
    if (!Number.isInteger(price) || price <= 0) {
      throw new Error('pricePerNight must be a positive whole number of cents');
    }
    return total + price * nights;
  }, 0);
}
