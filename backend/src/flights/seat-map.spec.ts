import { CabinClass } from './flight.enums';
import {
  buildSeatRows,
  removedLabels,
  SEAT_LETTERS,
  seatIndex,
  seatLabel,
  seatLabels,
} from './seat-map';

describe('seat map (FLT-28)', () => {
  describe('letters per class', () => {
    it('gives Economy and Premium Economy A-F, Business and First A-D', () => {
      expect(SEAT_LETTERS[CabinClass.ECONOMY].join('')).toBe('ABCDEF');
      expect(SEAT_LETTERS[CabinClass.PREMIUM_ECONOMY].join('')).toBe('ABCDEF');
      expect(SEAT_LETTERS[CabinClass.BUSINESS].join('')).toBe('ABCD');
      expect(SEAT_LETTERS[CabinClass.FIRST].join('')).toBe('ABCD');
    });
  });

  describe('seatLabels', () => {
    it('numbers rows from 1 and fills each row before the next', () => {
      expect(seatLabels(CabinClass.ECONOMY, 8)).toEqual([
        '1A',
        '1B',
        '1C',
        '1D',
        '1E',
        '1F',
        '2A',
        '2B',
      ]);
      expect(seatLabels(CabinClass.BUSINESS, 6)).toEqual([
        '1A',
        '1B',
        '1C',
        '1D',
        '2A',
        '2B',
      ]);
    });

    it('ends with a partial row when totalSeats is not a multiple of the row', () => {
      const labels = seatLabels(CabinClass.ECONOMY, 100);
      expect(labels).toHaveLength(100);
      expect(labels.slice(-4)).toEqual(['17A', '17B', '17C', '17D']);
    });

    it('keeps every existing label when totalSeats goes up', () => {
      const before = seatLabels(CabinClass.FIRST, 10);
      const after = seatLabels(CabinClass.FIRST, 14);
      expect(after.slice(0, 10)).toEqual(before);
      expect(after.slice(10)).toEqual(['3C', '3D', '4A', '4B']);
    });

    it('returns no labels for a cabin with no seats', () => {
      expect(seatLabels(CabinClass.ECONOMY, 0)).toEqual([]);
    });
  });

  describe('seatIndex', () => {
    it('is the inverse of seatLabel for every seat of every class', () => {
      for (const cabinClass of Object.values(CabinClass)) {
        seatLabels(cabinClass, 37).forEach((label, index) => {
          expect(seatIndex(cabinClass, 37, label)).toBe(index);
          expect(seatLabel(cabinClass, index)).toBe(label);
        });
      }
    });

    it.each([
      ['0A', 'row 0'],
      ['01A', 'a leading zero'],
      ['12', 'no letter'],
      ['A1', 'letter first'],
      ['1a', 'a lowercase letter'],
      ['1G', 'a letter outside A-F'],
      [' 1A', 'whitespace'],
      ['', 'an empty label'],
    ])('rejects %s (%s)', (label) => {
      expect(seatIndex(CabinClass.ECONOMY, 100, label)).toBe(-1);
    });

    it('rejects a letter the class does not have (1E in Business)', () => {
      expect(seatIndex(CabinClass.BUSINESS, 40, '1E')).toBe(-1);
      expect(seatIndex(CabinClass.ECONOMY, 40, '1E')).toBe(4);
    });

    it('rejects a seat past totalSeats', () => {
      // 100 Economy seats end at 17D.
      expect(seatIndex(CabinClass.ECONOMY, 100, '17D')).toBe(99);
      expect(seatIndex(CabinClass.ECONOMY, 100, '17E')).toBe(-1);
      expect(seatIndex(CabinClass.ECONOMY, 100, '40A')).toBe(-1);
      expect(seatIndex(CabinClass.ECONOMY, 100, '101A')).toBe(-1);
    });

    it('rejects a row too large to be a safe integer', () => {
      expect(seatIndex(CabinClass.ECONOMY, 100, '99999999999999999999A')).toBe(
        -1,
      );
    });

    it('rejects a value that is not a string', () => {
      expect(seatIndex(CabinClass.ECONOMY, 100, 12 as unknown as string)).toBe(
        -1,
      );
    });
  });

  describe('removedLabels', () => {
    it('lists the labels lost when totalSeats goes down, from the end', () => {
      expect(removedLabels(CabinClass.ECONOMY, 14, 10)).toEqual([
        '2E',
        '2F',
        '3A',
        '3B',
      ]);
    });

    it('is empty when totalSeats stays the same or goes up', () => {
      expect(removedLabels(CabinClass.ECONOMY, 10, 10)).toEqual([]);
      expect(removedLabels(CabinClass.ECONOMY, 10, 20)).toEqual([]);
    });
  });

  describe('buildSeatRows', () => {
    it('groups seats by row and marks taken ones', () => {
      const rows = buildSeatRows(CabinClass.BUSINESS, 6, [
        { seat: '1B', state: 'held' },
        { seat: '2A', state: 'booked' },
      ]);
      expect(rows).toEqual([
        {
          row: 1,
          seats: [
            { seat: '1A', status: 'free' },
            { seat: '1B', status: 'held' },
            { seat: '1C', status: 'free' },
            { seat: '1D', status: 'free' },
          ],
        },
        {
          row: 2,
          seats: [
            { seat: '2A', status: 'booked' },
            { seat: '2B', status: 'free' },
          ],
        },
      ]);
    });

    it('shows every seat free when nothing is assigned', () => {
      const rows = buildSeatRows(CabinClass.ECONOMY, 100, []);
      expect(rows).toHaveLength(17);
      expect(rows[16].seats).toHaveLength(4);
      expect(
        rows.every((row) => row.seats.every((seat) => seat.status === 'free')),
      ).toBe(true);
    });

    it('ignores an assignment outside the layout', () => {
      const rows = buildSeatRows(CabinClass.FIRST, 4, [
        { seat: '9A', state: 'booked' },
      ]);
      expect(rows.flatMap((row) => row.seats).map((s) => s.status)).toEqual([
        'free',
        'free',
        'free',
        'free',
      ]);
    });
  });
});
