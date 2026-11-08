import { ConflictException } from '@nestjs/common';
import { BookingStatus } from './integration.ports';

/**
 * GEN-11: the only allowed booking status changes, for flight bookings and
 * hotel reservations alike. Everything else is rejected.
 */
const ALLOWED: Record<BookingStatus, readonly BookingStatus[]> = {
  'Pending Payment': ['Confirmed', 'Expired'],
  Confirmed: ['Completed', 'Cancelled'],
  Completed: [],
  Expired: [],
  Cancelled: [],
};

export function canTransition(from: BookingStatus, to: BookingStatus): boolean {
  return ALLOWED[from].includes(to);
}

/** Throws 409 Conflict unless `from` may change to `to`. */
export function assertTransition(from: BookingStatus, to: BookingStatus): void {
  if (!canTransition(from, to)) {
    throw new ConflictException(
      `A booking cannot change from ${from} to ${to}`,
    );
  }
}
