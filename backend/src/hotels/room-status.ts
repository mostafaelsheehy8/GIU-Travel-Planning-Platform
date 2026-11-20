/**
 * HTL-08: the status of each night of one room. The workbook defines
 * Available, Booked (with the reservation reference) and Blocked. The team
 * added (HOTELS-DESIGN.md section 9): Booked with reservationStatus
 * 'Pending Payment' and no reference for an unexpired hold, and Not bookable
 * for a night outside every bookable range.
 */
import { BookingStatus } from '../integration/integration.ports';
import { intersection, NightRange, nightsIn } from './date-ranges';
import { ReservationOverlap } from './hotels.ports';

export const NIGHT_STATUSES = [
  'Available',
  'Booked',
  'Blocked',
  'Not bookable',
] as const;
export type NightStatus = (typeof NIGHT_STATUSES)[number];

export interface NightStatusView {
  /** The night, "YYYY-MM-DD". */
  date: string;
  status: NightStatus;
  /** Booked only. Null while the reservation is waiting for payment. */
  reference?: string | null;
  /** Booked only: 'Confirmed', 'Completed' (a past stay) or 'Pending Payment'. */
  reservationStatus?: BookingStatus;
  /** Blocked only: the block to remove with action "unblock". */
  blockId?: string;
}

export interface RoomRanges {
  availability: NightRange[];
  blocks: (NightRange & { id: string })[];
}

/**
 * One entry per night in [from, to). If several apply to a night, the first
 * in this order wins: Booked, Blocked, Not bookable, Available. A Confirmed
 * reservation wins over a hold on the same night.
 */
export function roomNightStatuses(
  room: RoomRanges,
  reservations: readonly ReservationOverlap[],
  from: string,
  to: string,
): NightStatusView[] {
  const window = { startDate: from, endDate: to };
  const byNight = new Map<string, NightStatusView>();
  const mark = (
    range: NightRange,
    view: (date: string) => NightStatusView,
    replace: (existing: NightStatusView) => boolean,
  ) => {
    const inWindow = intersection(range, window);
    if (!inWindow) return;
    for (const date of nightsIn(inWindow.startDate, inWindow.endDate)) {
      const existing = byNight.get(date);
      if (!existing || replace(existing)) byNight.set(date, view(date));
    }
  };

  // Lowest priority first; each later step may replace an earlier status.
  for (const range of room.availability) {
    mark(
      range,
      (date) => ({ date, status: 'Available' }),
      () => false,
    );
  }
  for (const block of room.blocks) {
    mark(
      block,
      (date) => ({ date, status: 'Blocked', blockId: block.id }),
      (existing) => existing.status !== 'Blocked',
    );
  }
  const holdsFirst = [...reservations].sort((a, b) =>
    a.status === b.status ? 0 : a.status === 'Confirmed' ? 1 : -1,
  );
  for (const reservation of holdsFirst) {
    mark(
      { startDate: reservation.checkIn, endDate: reservation.checkOut },
      (date) => ({
        date,
        status: 'Booked',
        reference: reservation.reference,
        reservationStatus: reservation.status,
      }),
      (existing) =>
        existing.status !== 'Booked' ||
        (reservation.status === 'Confirmed' &&
          existing.reservationStatus !== 'Confirmed'),
    );
  }

  return nightsIn(from, to).map(
    (date) => byNight.get(date) ?? { date, status: 'Not bookable' },
  );
}
