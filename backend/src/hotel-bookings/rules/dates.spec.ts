import {
  daysBetween,
  isValidDate,
  listNights,
  nightsBetween,
  stayDateErrors,
  stayHasEnded,
} from './dates';

describe('isValidDate', () => {
  it.each(['2026-12-01', '2028-02-29', '2026-01-31'])('accepts %s', (date) => {
    expect(isValidDate(date)).toBe(true);
  });

  it.each([
    '2026-02-30',
    '2027-02-29',
    '2026-13-01',
    '2026-1-5',
    '01-12-2026',
    '',
  ])('rejects %p', (date) => {
    expect(isValidDate(date)).toBe(false);
  });
});

describe('nightsBetween and listNights', () => {
  it('counts the nights of a stay, not the check-out day', () => {
    expect(nightsBetween('2026-12-01', '2026-12-04')).toBe(3);
    expect(listNights('2026-12-01', '2026-12-04')).toEqual([
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
    ]);
  });

  it('crosses a year boundary', () => {
    expect(listNights('2026-12-30', '2027-01-02')).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
    ]);
  });

  it('includes a leap day', () => {
    expect(nightsBetween('2028-02-28', '2028-03-01')).toBe(2);
    expect(listNights('2028-02-28', '2028-03-01')).toContain('2028-02-29');
  });

  it('gives a negative day count when the second date is earlier', () => {
    expect(daysBetween('2026-12-05', '2026-12-01')).toBe(-4);
  });
});

describe('stayDateErrors (HTL-11, HTL-18)', () => {
  const today = '2026-12-01';

  it('accepts a check-in today', () => {
    expect(stayDateErrors('2026-12-01', '2026-12-02', today)).toEqual([]);
  });

  it('rejects a check-in in the past', () => {
    expect(stayDateErrors('2026-11-30', '2026-12-02', today)).toEqual([
      { field: 'checkIn', messages: ['checkIn cannot be in the past'] },
    ]);
  });

  it('rejects a check-out on the check-in day', () => {
    expect(stayDateErrors('2026-12-03', '2026-12-03', today)).toEqual([
      { field: 'checkOut', messages: ['checkOut must be after checkIn'] },
    ]);
  });

  it('rejects a check-out before check-in', () => {
    expect(stayDateErrors('2026-12-05', '2026-12-03', today)).toEqual([
      { field: 'checkOut', messages: ['checkOut must be after checkIn'] },
    ]);
  });

  it('does not compare check-out with an invalid check-in', () => {
    expect(stayDateErrors('2026-02-30', '2026-12-05', today)).toEqual([
      {
        field: 'checkIn',
        messages: ['checkIn must be a valid date (YYYY-MM-DD)'],
      },
    ]);
  });

  it('reports both fields when both are invalid', () => {
    expect(stayDateErrors('2026-02-30', 'tomorrow', today)).toEqual([
      {
        field: 'checkIn',
        messages: ['checkIn must be a valid date (YYYY-MM-DD)'],
      },
      {
        field: 'checkOut',
        messages: ['checkOut must be a valid date (YYYY-MM-DD)'],
      },
    ]);
  });
});

describe('stayHasEnded (HTL-23)', () => {
  it('is false on the check-out day and true the day after', () => {
    expect(stayHasEnded('2026-12-04', '2026-12-04')).toBe(false);
    expect(stayHasEnded('2026-12-04', '2026-12-05')).toBe(true);
  });
});
