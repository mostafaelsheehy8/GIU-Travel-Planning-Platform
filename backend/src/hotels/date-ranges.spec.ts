import {
  findOverlap,
  intersection,
  isCalendarDate,
  overlaps,
  subtract,
} from './date-ranges';

const r = (startDate: string, endDate: string) => ({ startDate, endDate });

describe('date ranges [startDate, endDate) over nights', () => {
  describe('isCalendarDate', () => {
    it.each(['2026-12-01', '2028-02-29', '2026-01-31'])('accepts %s', (d) =>
      expect(isCalendarDate(d)).toBe(true),
    );

    it.each([
      '2026-02-30',
      '2027-02-29',
      '2026-13-01',
      '2026-1-01',
      '2026-12-01T00:00',
      '',
      20261201,
      null,
    ])('rejects %p', (d) => expect(isCalendarDate(d)).toBe(false));
  });

  describe('overlaps', () => {
    it('is true when the ranges share a night', () => {
      expect(
        overlaps(r('2026-12-01', '2026-12-05'), r('2026-12-04', '2026-12-08')),
      ).toBe(true);
    });

    it('is false for adjacent ranges: endDate is not a night of the range', () => {
      expect(
        overlaps(r('2026-12-01', '2026-12-05'), r('2026-12-05', '2026-12-08')),
      ).toBe(false);
    });

    it('is true when one range contains the other', () => {
      expect(
        overlaps(r('2026-12-01', '2026-12-31'), r('2026-12-10', '2026-12-11')),
      ).toBe(true);
    });
  });

  it('intersection returns the shared nights, or null', () => {
    expect(
      intersection(
        r('2026-12-01', '2026-12-10'),
        r('2026-12-05', '2026-12-20'),
      ),
    ).toEqual(r('2026-12-05', '2026-12-10'));
    expect(
      intersection(
        r('2026-12-01', '2026-12-05'),
        r('2026-12-05', '2026-12-06'),
      ),
    ).toBeNull();
  });

  it('findOverlap returns the first clashing range', () => {
    const ranges = [
      r('2026-12-01', '2026-12-05'),
      r('2026-12-10', '2026-12-15'),
    ];
    expect(findOverlap(ranges, r('2026-12-12', '2026-12-13'))).toBe(ranges[1]);
    expect(findOverlap(ranges, r('2026-12-05', '2026-12-10'))).toBeUndefined();
  });

  describe('subtract (HTL-05)', () => {
    const range = r('2026-12-01', '2026-12-10');

    it('splits a range when the middle is removed', () => {
      expect(subtract([range], r('2026-12-04', '2026-12-06'))).toEqual({
        untouched: [],
        remainders: [
          r('2026-12-01', '2026-12-04'),
          r('2026-12-06', '2026-12-10'),
        ],
        removed: [r('2026-12-04', '2026-12-06')],
      });
    });

    it('trims the start or the end', () => {
      expect(
        subtract([range], r('2026-11-20', '2026-12-03')).remainders,
      ).toEqual([r('2026-12-03', '2026-12-10')]);
      expect(
        subtract([range], r('2026-12-08', '2027-01-01')).remainders,
      ).toEqual([r('2026-12-01', '2026-12-08')]);
    });

    it('removes a whole range and records only the nights it had', () => {
      expect(subtract([range], r('2026-11-01', '2027-01-01'))).toEqual({
        untouched: [],
        remainders: [],
        removed: [range],
      });
    });

    it('cuts across several ranges and leaves the others untouched', () => {
      const a = r('2026-12-01', '2026-12-05');
      const b = r('2026-12-05', '2026-12-10');
      const c = r('2027-01-01', '2027-01-05');

      const result = subtract([a, b, c], r('2026-12-03', '2026-12-07'));

      expect(result.untouched).toEqual([c]);
      expect(result.removed).toEqual([
        r('2026-12-03', '2026-12-05'),
        r('2026-12-05', '2026-12-07'),
      ]);
      expect(result.remainders).toEqual([
        r('2026-12-01', '2026-12-03'),
        r('2026-12-07', '2026-12-10'),
      ]);
    });

    it('changes nothing when the cut misses every range', () => {
      expect(subtract([range], r('2026-12-10', '2026-12-20'))).toEqual({
        untouched: [range],
        remainders: [],
        removed: [],
      });
    });
  });
});
