import {
  LOCAL_DATE_TIME_PATTERN,
  localDateOf,
  localToUtc,
  toZonedTime,
} from './flight-time';

const utcOf = (local: string, zone: string) => {
  const result = localToUtc(local, zone);
  if (!result.ok)
    throw new Error(`Expected ${local} to convert: ${result.reason}`);
  return result.utc.toISOString();
};

describe('flight time helpers (FLT-03, GEN-06)', () => {
  describe('localToUtc', () => {
    it.each([
      ['2026-12-01T10:00', 'Africa/Cairo', '2026-12-01T08:00:00.000Z'],
      ['2026-12-01T10:00', 'Asia/Dubai', '2026-12-01T06:00:00.000Z'],
      ['2026-12-01T10:00', 'Europe/London', '2026-12-01T10:00:00.000Z'],
      ['2026-12-01T10:00', 'America/New_York', '2026-12-01T15:00:00.000Z'],
      ['2027-07-01T10:00', 'Europe/London', '2027-07-01T09:00:00.000Z'],
      ['2027-07-01T10:00', 'Africa/Cairo', '2027-07-01T07:00:00.000Z'],
    ])('converts %s in %s to %s', (local, zone, utc) => {
      expect(utcOf(local, zone)).toBe(utc);
    });

    it('accepts ":00" seconds and gives the same instant', () => {
      expect(utcOf('2026-12-01T10:00:00', 'Africa/Cairo')).toBe(
        utcOf('2026-12-01T10:00', 'Africa/Cairo'),
      );
    });

    describe('daylight-saving gap (the time does not exist)', () => {
      it.each([
        ['2027-03-28T01:00', 'Europe/London'],
        ['2027-03-28T01:30', 'Europe/London'],
        ['2027-03-28T01:59', 'Europe/London'],
        ['2027-03-14T02:30', 'America/New_York'],
        ['2027-04-30T00:30', 'Africa/Cairo'],
      ])('rejects %s in %s', (local, zone) => {
        expect(localToUtc(local, zone)).toEqual({ ok: false, reason: 'gap' });
      });

      it('accepts the minutes on either side of the London gap', () => {
        expect(utcOf('2027-03-28T00:59', 'Europe/London')).toBe(
          '2027-03-28T00:59:00.000Z',
        );
        expect(utcOf('2027-03-28T02:00', 'Europe/London')).toBe(
          '2027-03-28T01:00:00.000Z',
        );
      });

      it('does not treat a zone without DST as having a gap', () => {
        expect(utcOf('2027-03-28T01:30', 'Asia/Dubai')).toBe(
          '2027-03-27T21:30:00.000Z',
        );
      });
    });

    describe('daylight-saving overlap (the time happens twice)', () => {
      it.each([
        // London 01:30 is 00:30Z (BST) and again 01:30Z (GMT).
        ['2026-10-25T01:30', 'Europe/London', '2026-10-25T00:30:00.000Z'],
        // New York 01:30 is 05:30Z (EDT) and again 06:30Z (EST).
        ['2026-11-01T01:30', 'America/New_York', '2026-11-01T05:30:00.000Z'],
        // Cairo 23:30 is 20:30Z (EEST) and again 21:30Z (EET).
        ['2027-10-28T23:30', 'Africa/Cairo', '2027-10-28T20:30:00.000Z'],
      ])('uses the earlier instant for %s in %s', (local, zone, utc) => {
        expect(utcOf(local, zone)).toBe(utc);
      });
    });

    it.each(['2026-02-30T10:00', '2026-13-01T10:00', '2026-12-01T25:00'])(
      'reports %s as invalid',
      (local) => {
        expect(localToUtc(local, 'Africa/Cairo')).toEqual({
          ok: false,
          reason: 'invalid',
        });
      },
    );
  });

  describe('LOCAL_DATE_TIME_PATTERN', () => {
    it.each(['2026-12-01T10:00', '2026-12-01T10:00:00'])('accepts %s', (v) => {
      expect(LOCAL_DATE_TIME_PATTERN.test(v)).toBe(true);
    });

    it.each([
      '2026-12-01T10:00Z',
      '2026-12-01T10:00+02:00',
      '2026-12-01T10:00:30',
      '2026-12-01T10:00:00.000',
      '2026-12-01 10:00',
      '2026-12-01',
      '10:00',
      '',
    ])('rejects %s', (value) => {
      expect(LOCAL_DATE_TIME_PATTERN.test(value)).toBe(false);
    });
  });

  describe('toZonedTime', () => {
    it('returns { utc, local, timeZone } at the airport', () => {
      expect(
        toZonedTime(new Date('2026-12-01T08:00:00Z'), 'Africa/Cairo'),
      ).toEqual({
        utc: '2026-12-01T08:00:00.000Z',
        local: '2026-12-01T10:00:00',
        timeZone: 'Africa/Cairo',
      });
    });

    it('shows a local date after midnight when the zone is ahead of UTC', () => {
      expect(
        toZonedTime(new Date('2026-12-01T21:30:00Z'), 'Asia/Dubai').local,
      ).toBe('2026-12-02T01:30:00');
    });

    it('round-trips the earlier overlap instant to the entered local time', () => {
      expect(
        toZonedTime(new Date('2026-10-25T00:30:00Z'), 'Europe/London').local,
      ).toBe('2026-10-25T01:30:00');
    });
  });

  it('localDateOf takes the date part of a local time', () => {
    expect(localDateOf('2026-12-01T23:59')).toBe('2026-12-01');
  });
});
