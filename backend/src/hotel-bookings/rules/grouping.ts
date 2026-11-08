import { BookingStatus } from '../../integration/integration.ports';
import { stayHasEnded } from './dates';

export const HISTORY_GROUPS = ['upcoming', 'past', 'cancelled'] as const;
export type HistoryGroup = (typeof HISTORY_GROUPS)[number];

export interface GroupableReservation {
  status: BookingStatus;
  checkOut: string;
  holdExpiresAt?: Date | null;
}

/**
 * HTL-20: which list a reservation appears in, or null when it is hidden.
 * Team decisions (contract section 7): Pending Payment shows in Upcoming while
 * its hold is active; Expired is hidden from all groups.
 * Member 5's decision: a stay in progress (checked in, not yet checked out)
 * stays in Upcoming. A Confirmed stay whose check-out date has passed shows in
 * Past even before the daily job marks it Completed (HTL-23).
 */
export function historyGroup(
  reservation: GroupableReservation,
  today: string,
  now: Date,
): HistoryGroup | null {
  switch (reservation.status) {
    case 'Cancelled':
      return 'cancelled';
    case 'Completed':
      return 'past';
    case 'Confirmed':
      return stayHasEnded(reservation.checkOut, today) ? 'past' : 'upcoming';
    case 'Pending Payment':
      return reservation.holdExpiresAt && reservation.holdExpiresAt > now
        ? 'upcoming'
        : null;
    case 'Expired':
      return null;
  }
}
