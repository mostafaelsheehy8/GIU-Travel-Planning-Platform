/**
 * What the hotels module needs from other members' modules, behind tokens so
 * the defaults can fail with 501 until the owner's code is on develop.
 * See docs/api/HOTELS-DESIGN.md section 8.
 */
import { NotImplementedException } from '@nestjs/common';
import { BookingStatus } from '../integration/integration.ports';

export interface CityRef {
  cityId: string;
  name: string;
  countryCode: string;
}

/**
 * Member 6 (GEN-12): a city from the seeded reference data, or null.
 * Will be backed by ReferenceDataService.findCity once Member 6 adds it.
 */
export const CITY_LOOKUP = Symbol('CITY_LOOKUP');
export interface CityLookup {
  findCity(cityId: string): Promise<CityRef | null>;
}

/** Fails closed: a hotel is never created with a city nobody checked. */
export const cityLookupNotIntegrated: CityLookup = {
  findCity: () => {
    throw new NotImplementedException(
      'City lookup is not integrated yet (Member 6)',
    );
  },
};

/**
 * Who holds a room-night lock in Member 5's lock collection (one document per
 * room per night, unique index). Member 5's own holds use RESERVATION.
 */
export type LockOwner =
  | { kind: 'RESERVATION'; reservationId: string }
  | { kind: 'BLOCK'; blockId: string }
  | { kind: 'MAINTENANCE'; opId: string };

/** The first night that could not be locked, and who already holds it. */
export interface LockConflict {
  night: string;
  owner: LockOwner;
  /** Set when the owner is a reservation. Null until it is Confirmed. */
  reference?: string | null;
  status?: BookingStatus;
}

export type LockResult = { ok: true } | { ok: false; conflict: LockConflict };

/** One row per room per reservation (Confirmed or unexpired Pending Payment). */
export interface ReservationOverlap {
  roomId: string;
  reservationId: string;
  /** Null until the reservation is Confirmed. */
  reference: string | null;
  status: BookingStatus;
  checkIn: string;
  checkOut: string;
}

/**
 * Member 5 (agreed 2026-11-08, HOTELS-DESIGN.md section 4). Dates are
 * "YYYY-MM-DD" and ranges are [from, to) over nights.
 */
export const RESERVATION_INVENTORY = Symbol('RESERVATION_INVENTORY');
export interface ReservationInventory {
  /**
   * Locks every night in [from, to) for `owner`, or none of them. Locks of an
   * expired hold count as free and are released.
   */
  lockNights(
    roomId: string,
    from: string,
    to: string,
    owner: LockOwner,
  ): Promise<LockResult>;

  /** Releases every lock held by `owner`. Safe to call more than once. */
  unlockNights(owner: LockOwner): Promise<void>;

  /**
   * Confirmed reservations and unexpired Pending Payment holds that share a
   * night with [from, to). Without `to`, there is no end date. Never returns
   * block or maintenance locks.
   */
  findOverlapping(
    roomIds: string[],
    from: string,
    to?: string,
  ): Promise<ReservationOverlap[]>;

  /** True if the room has ever been in a reservation, of any status (HTL-06). */
  hasEverBeenReserved(roomId: string): Promise<boolean>;
}

const reservationsNotIntegrated = () => {
  throw new NotImplementedException(
    'Reservation checks are not integrated yet (Member 5)',
  );
};

/**
 * Fails closed until Member 5's module is on develop: a change that needs a
 * reservation check is refused (501), never treated as "no conflict".
 */
export const reservationInventoryNotIntegrated: ReservationInventory = {
  lockNights: reservationsNotIntegrated,
  unlockNights: reservationsNotIntegrated,
  findOverlapping: reservationsNotIntegrated,
  hasEverBeenReserved: reservationsNotIntegrated,
};
