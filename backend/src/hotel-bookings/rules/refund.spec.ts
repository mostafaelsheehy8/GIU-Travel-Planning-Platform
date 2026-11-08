import { CancellationTier } from '../../integration/payment.ports';
import {
  cancellationProblem,
  quoteRefund,
  refundAmount,
  tierPercent,
} from './refund';

const tiers: CancellationTier[] = [
  { daysBefore: 14, refundPercent: 100 },
  { daysBefore: 7, refundPercent: 50 },
  { daysBefore: 0, refundPercent: 10 },
];

describe('tierPercent (HTL-10 / FLT-09 rule, via flights refundPercent)', () => {
  it.each([
    [20, 100],
    [14, 100],
    [10, 50],
    [7, 50],
    [3, 10],
    [0, 10],
  ])('with %i days left uses the %i%% tier', (daysLeft, percent) => {
    expect(tierPercent(tiers, daysLeft)).toBe(percent);
  });

  it('works whatever order the tiers are stored in', () => {
    expect(tierPercent([...tiers].reverse(), 10)).toBe(50);
  });

  it('gives 0% when no threshold is reached', () => {
    expect(tierPercent([{ daysBefore: 7, refundPercent: 50 }], 3)).toBe(0);
  });

  it('gives 0% for an empty policy (a hotel with no tiers set)', () => {
    expect(tierPercent([], 30)).toBe(0);
  });

  it('keeps decimal percentages', () => {
    expect(tierPercent([{ daysBefore: 0, refundPercent: 33.5 }], 2)).toBe(
      33.5,
    );
  });
});

describe('refundAmount (HTL-21)', () => {
  it('rounds down to a whole cent', () => {
    expect(refundAmount(1000, 33)).toBe(330);
    expect(refundAmount(999, 50)).toBe(499);
  });

  it('is exact for decimal percentages', () => {
    expect(refundAmount(1000, 33.3)).toBe(333);
    expect(refundAmount(1000, 33.3339)).toBe(333);
  });

  it('never rounds up, even with many decimals', () => {
    // 99.995% of 1 cent is 0.99995 cents, which must round down to 0.
    expect(refundAmount(1, 99.995)).toBe(0);
    expect(refundAmount(100000, 12.345678)).toBe(12345);
  });

  it('reads very small percentages written in exponent form', () => {
    // 1e-7% of 1,000,000,000 cents is exactly 1 cent.
    expect(refundAmount(1_000_000_000, 1e-7)).toBe(1);
  });

  it('handles 0% and 100%', () => {
    expect(refundAmount(12345, 0)).toBe(0);
    expect(refundAmount(12345, 100)).toBe(12345);
  });

  it('rejects a percentage outside 0-100 or a non-integer total', () => {
    expect(() => refundAmount(1000, 101)).toThrow();
    expect(() => refundAmount(1000, -1)).toThrow();
    expect(() => refundAmount(1000, Number.NaN)).toThrow();
    expect(() => refundAmount(10.5, 50)).toThrow();
  });
});

describe('quoteRefund (HTL-21)', () => {
  it('computes the refund on the full total', () => {
    expect(quoteRefund(tiers, 30000, '2026-12-11', '2026-12-01')).toEqual({
      daysBeforeCheckIn: 10,
      refundPercent: 50,
      refundAmount: 15000,
    });
  });

  it('gives 0 when no tier applies', () => {
    expect(
      quoteRefund(
        [{ daysBefore: 7, refundPercent: 50 }],
        30000,
        '2026-12-03',
        '2026-12-01',
      ),
    ).toEqual({
      daysBeforeCheckIn: 2,
      refundPercent: 0,
      refundAmount: 0,
    });
  });
});

describe('cancellationProblem (HTL-21)', () => {
  it('allows a Confirmed reservation the day before check-in', () => {
    expect(
      cancellationProblem('Confirmed', '2026-12-02', '2026-12-01'),
    ).toBeNull();
  });

  it('blocks cancellation on the check-in date', () => {
    expect(cancellationProblem('Confirmed', '2026-12-01', '2026-12-01')).toBe(
      'A reservation can only be cancelled before its check-in date',
    );
  });

  it.each(['Pending Payment', 'Completed', 'Expired', 'Cancelled'] as const)(
    'blocks a %s reservation',
    (status) => {
      expect(cancellationProblem(status, '2026-12-10', '2026-12-01')).toMatch(
        /Only Confirmed reservations can be cancelled/,
      );
    },
  );
});
