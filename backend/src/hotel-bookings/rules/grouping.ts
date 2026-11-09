import { BookingStatus } from '../../integration/integration.ports';
import { stayHasEnded } from './dates';

/** The same group names and values as Member 3's flight bookings (FLT-25). */
export const HISTORY_GROUPS = ['Upcoming', 'Past', 'Cancelled'] as const;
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
      return 'Cancelled';
    case 'Completed':
      return 'Past';
    case 'Confirmed':
      return stayHasEnded(reservation.checkOut, today) ? 'Past' : 'Upcoming';
    case 'Pending Payment':
      return reservation.holdExpiresAt && reservation.holdExpiresAt > now
        ? 'Upcoming'
        : null;
    case 'Expired':
      return null;
  }
}

/**
 * The database filter for one group: exactly the reservations historyGroup
 * puts in it (the tests check the two agree). A stay has ended once today is
 * after its check-out date, so it is still Upcoming on the check-out day.
 */
export function historyGroupFilter(
  group: HistoryGroup,
  today: string,
  now: Date,
): Record<string, unknown> {
  switch (group) {
    case 'Upcoming':
      return {
        $or: [
          { status: 'Confirmed', checkOut: { $gte: today } },
          { status: 'Pending Payment', holdExpiresAt: { $gt: now } },
        ],
      };
    case 'Past':
      return {
        $or: [
          { status: 'Completed' },
          { status: 'Confirmed', checkOut: { $lt: today } },
        ],
      };
    case 'Cancelled':
      return { status: 'Cancelled' };
  }
}
