import { daysRemaining, refundPercent, RefundTier } from './flight-policy';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

describe('daysRemaining (FLT-09)', () => {
  const now = new Date('2026-12-01T12:00:00.000Z');
  const inMs = (ms: number) => new Date(now.getTime() + ms);

  it.each([
    ['exactly 1 day', DAY, 1],
    ['1 ms short of 1 day', DAY - 1, 0],
    ['10.5 days, rounded down', 10.5 * DAY, 10],
    ['exactly 30 days', 30 * DAY, 30],
    ['the departure moment itself', 0, 0],
    ['1 ms after departure', -1, -1],
    ['exactly 1 day after departure', -DAY, -1],
    ['1 ms more than 1 day after departure', -DAY - 1, -2],
  ])('%s gives %i days', (_label, offset, expected) => {
    expect(daysRemaining(inMs(offset), now)).toBe(expected);
  });

  it('is not clamped at 0 after departure', () => {
    expect(daysRemaining(inMs(-5 * DAY), now)).toBe(-5);
  });

  it('defaults now to the current time', () => {
    expect(daysRemaining(new Date(Date.now() + 2 * DAY + HOUR))).toBe(2);
  });
});

describe('refundPercent (FLT-09)', () => {
  // Out of order on purpose: the result must not depend on how tiers are stored.
  const tiers: RefundTier[] = [
    { daysBeforeDeparture: 7, refundPercent: 50 },
    { daysBeforeDeparture: 30, refundPercent: 100 },
    { daysBeforeDeparture: 0, refundPercent: 10 },
  ];

  it.each([
    [365, 100],
    [30, 100],
    [29, 50],
    [8, 50],
    [7, 50],
    [6, 10],
    [0, 10],
  ])(
    '%i days left uses the highest threshold not above it: %i%%',
    (days, percent) => {
      expect(refundPercent(tiers, days)).toBe(percent);
    },
  );

  it.each([-1, -30])('negative days (%i) give 0%%', (days) => {
    expect(refundPercent(tiers, days)).toBe(0);
  });

  it('gives 0% when no tier applies', () => {
    const noZeroTier = [{ daysBeforeDeparture: 7, refundPercent: 50 }];

    expect(refundPercent(noZeroTier, 6)).toBe(0);
  });

  it('gives 0% for an airline with no tiers', () => {
    expect(refundPercent([], 100)).toBe(0);
  });

  it('allows a 0% tier and a fractional percentage', () => {
    const custom = [
      { daysBeforeDeparture: 0, refundPercent: 0 },
      { daysBeforeDeparture: 14, refundPercent: 37.5 },
    ];

    expect(refundPercent(custom, 3)).toBe(0);
    expect(refundPercent(custom, 14)).toBe(37.5);
  });

  it('does not change the tiers it is given', () => {
    const copy = structuredClone(tiers);

    refundPercent(tiers, 10);

    expect(tiers).toEqual(copy);
  });

  it('works with daysRemaining at the threshold boundary', () => {
    const now = new Date('2026-12-01T12:00:00.000Z');
    const departure = new Date(now.getTime() + 7 * DAY);

    expect(refundPercent(tiers, daysRemaining(departure, now))).toBe(50);
    expect(
      refundPercent(
        tiers,
        daysRemaining(new Date(departure.getTime() - 1), now),
      ),
    ).toBe(10);
  });
});
