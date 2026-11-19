import {
  convertMinorUnits,
  minorUnitDigits,
  RateUnavailableError,
} from './money-conversion';

/** Units per 1 USD: 1 USD = 50 EGP = 0.8 EUR = 150 JPY. */
const RATES = { USD: 1, EGP: 50, EUR: 0.8, JPY: 150 };

describe('money conversion (ITN-18)', () => {
  describe('minorUnitDigits', () => {
    it('is 0 for JPY and 2 for the other supported currencies', () => {
      expect(minorUnitDigits('JPY')).toBe(0);
      for (const currency of ['USD', 'EGP', 'EUR', 'GBP', 'AED', 'SAR']) {
        expect(minorUnitDigits(currency)).toBe(2);
      }
    });
  });

  describe('convertMinorUnits', () => {
    it('returns the same amount for the same currency, without needing rates', () => {
      expect(convertMinorUnits(1234, 'EGP', 'EGP', {})).toBe(1234);
    });

    it('converts from the base currency', () => {
      // 25.00 USD = 20.00 EUR = 1250.00 EGP
      expect(convertMinorUnits(2500, 'USD', 'EUR', RATES)).toBe(2000);
      expect(convertMinorUnits(2500, 'USD', 'EGP', RATES)).toBe(125000);
    });

    it('converts to the base currency', () => {
      // 3.00 EGP = 0.06 USD
      expect(convertMinorUnits(300, 'EGP', 'USD', RATES)).toBe(6);
    });

    it('converts between two other currencies through the base', () => {
      // 100.00 EGP = 2.00 USD = 1.60 EUR
      expect(convertMinorUnits(10000, 'EGP', 'EUR', RATES)).toBe(160);
    });

    it('handles a currency with no smaller unit, in both directions', () => {
      // 3000 JPY = 20.00 USD;  15.00 USD = 2250 JPY
      expect(convertMinorUnits(3000, 'JPY', 'USD', RATES)).toBe(2000);
      expect(convertMinorUnits(1500, 'USD', 'JPY', RATES)).toBe(2250);
      // 100.00 EGP = 2.00 USD = 300 JPY
      expect(convertMinorUnits(10000, 'EGP', 'JPY', RATES)).toBe(300);
    });

    it('rounds to the nearest smallest unit, with halves up', () => {
      // 0.01 EGP = 0.0002 USD = 0.02 cents -> 0
      expect(convertMinorUnits(1, 'EGP', 'USD', RATES)).toBe(0);
      // 1.25 EGP = 0.025 USD = 2.5 cents -> 3
      expect(convertMinorUnits(125, 'EGP', 'USD', RATES)).toBe(3);
      // 1.20 EGP = 0.024 USD = 2.4 cents -> 2
      expect(convertMinorUnits(120, 'EGP', 'USD', RATES)).toBe(2);
    });

    it('keeps zero as zero', () => {
      expect(convertMinorUnits(0, 'EGP', 'EUR', RATES)).toBe(0);
    });

    it.each([
      ['the source currency', 'GBP', 'USD'],
      ['the target currency', 'USD', 'GBP'],
    ])('fails when %s has no rate', (_label, from, to) => {
      expect(() => convertMinorUnits(100, from, to, RATES)).toThrow(
        RateUnavailableError,
      );
    });

    it.each([0, -1, NaN, Infinity])(
      'treats a rate of %p as unavailable',
      (rate) => {
        expect(() =>
          convertMinorUnits(100, 'EGP', 'USD', { USD: 1, EGP: rate }),
        ).toThrow(RateUnavailableError);
      },
    );
  });
});
