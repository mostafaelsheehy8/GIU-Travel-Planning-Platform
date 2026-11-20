import {
  addDays,
  dateOfDay,
  isAfterLastSupportedDate,
  isCalendarDate,
} from './itinerary-dates';

describe('itinerary dates', () => {
  describe('isCalendarDate', () => {
    it.each(['2026-12-20', '2028-02-29', '2026-01-01'])(
      'accepts %s',
      (value) => {
        expect(isCalendarDate(value)).toBe(true);
      },
    );

    it.each([
      '2026-02-29', // not a leap year
      '2026-02-30',
      '2026-13-01',
      '2026-00-10',
      '2026-1-5',
      '20/12/2026',
      '2026-12-20T00:00:00Z',
      '',
      20261220,
      null,
    ])('rejects %p', (value) => {
      expect(isCalendarDate(value)).toBe(false);
    });
  });

  describe('addDays', () => {
    it('rolls over months, years and leap days', () => {
      expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
      expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
      expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
      expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
      expect(addDays('2026-12-20', 0)).toBe('2026-12-20');
    });

    it('is not shifted by daylight-saving changes', () => {
      // Egypt and Europe change clocks in late March and October.
      expect(addDays('2026-03-28', 2)).toBe('2026-03-30');
      expect(addDays('2026-10-24', 2)).toBe('2026-10-26');
    });
  });

  describe('isAfterLastSupportedDate', () => {
    it.each([
      ['9999-12-30', false],
      ['9999-12-31', false],
      ['2026-12-20', false],
      [addDays('9999-12-31', 1), true], // "+010000-01-01": "+" sorts before digits
      [addDays('9999-12-31', 400), true],
    ])('%s is after the last date: %p', (date, expected) => {
      expect(isAfterLastSupportedDate(date)).toBe(expected);
    });
  });

  describe('dateOfDay (ITN-05)', () => {
    it('puts day 1 on the start date and each next day one day later', () => {
      expect(dateOfDay('2026-12-30', 1)).toBe('2026-12-30');
      expect(dateOfDay('2026-12-30', 2)).toBe('2026-12-31');
      expect(dateOfDay('2026-12-30', 3)).toBe('2027-01-01');
      expect(dateOfDay('2026-12-30', 60)).toBe('2027-02-27');
    });
  });
});
