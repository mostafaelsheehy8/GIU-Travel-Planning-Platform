import { nightsInside, nightsOutside } from './coverage';
import { listNights } from './dates';

const stay = listNights('2026-12-01', '2026-12-04'); // nights of the 1st, 2nd, 3rd

describe('nightsOutside (HTL-04, HTL-18)', () => {
  it('is empty when one range covers the stay', () => {
    expect(
      nightsOutside([{ startDate: '2026-11-01', endDate: '2027-01-01' }], stay),
    ).toEqual([]);
  });

  it('treats a range end date as free: it covers up to the night before', () => {
    expect(
      nightsOutside([{ startDate: '2026-12-01', endDate: '2026-12-04' }], stay),
    ).toEqual([]);
    expect(
      nightsOutside([{ startDate: '2026-12-01', endDate: '2026-12-03' }], stay),
    ).toEqual(['2026-12-03']);
  });

  it('lets two adjacent ranges cover a stay together', () => {
    expect(
      nightsOutside(
        [
          { startDate: '2026-11-20', endDate: '2026-12-02' },
          { startDate: '2026-12-02', endDate: '2026-12-10' },
        ],
        stay,
      ),
    ).toEqual([]);
  });

  it('finds a gap between two ranges', () => {
    expect(
      nightsOutside(
        [
          { startDate: '2026-11-20', endDate: '2026-12-02' },
          { startDate: '2026-12-03', endDate: '2026-12-10' },
        ],
        stay,
      ),
    ).toEqual(['2026-12-02']);
  });

  it('makes a room with no bookable range unbookable', () => {
    expect(nightsOutside([], stay)).toEqual(stay);
  });
});

describe('nightsInside (HTL-06, HTL-18)', () => {
  it('finds the blocked nights of a stay', () => {
    expect(
      nightsInside([{ startDate: '2026-12-02', endDate: '2026-12-03' }], stay),
    ).toEqual(['2026-12-02']);
  });

  it('does not block the stay when the block ends on check-in day', () => {
    expect(
      nightsInside([{ startDate: '2026-11-25', endDate: '2026-12-01' }], stay),
    ).toEqual([]);
  });

  it('does not block the stay when the block starts on check-out day', () => {
    expect(
      nightsInside([{ startDate: '2026-12-04', endDate: '2026-12-08' }], stay),
    ).toEqual([]);
  });
});
