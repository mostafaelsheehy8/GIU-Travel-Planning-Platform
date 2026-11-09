import { ConflictException } from '@nestjs/common';
import { assertTransition, canTransition } from './booking-lifecycle';
import { BOOKING_STATUSES, BookingStatus } from './integration.ports';

describe('Booking lifecycle (GEN-11)', () => {
  const allowed: [BookingStatus, BookingStatus][] = [
    ['Pending Payment', 'Confirmed'],
    ['Pending Payment', 'Expired'],
    ['Confirmed', 'Completed'],
    ['Confirmed', 'Cancelled'],
  ];

  it.each(allowed)('allows %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(true);
    expect(() => assertTransition(from, to)).not.toThrow();
  });

  const others = BOOKING_STATUSES.flatMap((from) =>
    BOOKING_STATUSES.map((to) => [from, to] as [BookingStatus, BookingStatus]),
  ).filter(([from, to]) => !allowed.some(([f, t]) => f === from && t === to));

  it('rejects every other change, including staying the same', () => {
    expect(others).toHaveLength(21);
    for (const [from, to] of others) {
      expect(canTransition(from, to)).toBe(false);
      expect(() => assertTransition(from, to)).toThrow(ConflictException);
    }
  });

  it('explains which change was refused', () => {
    expect(() => assertTransition('Expired', 'Confirmed')).toThrow(
      'A booking cannot change from Expired to Confirmed',
    );
  });
});
