import { Page } from '../common/pagination';
import type { UploadsService } from '../uploads/uploads.service';

/**
 * What the flights module needs from other members' modules, with the
 * signatures agreed in writing. flights.module.ts binds each token to the
 * owner's service (one useExisting line).
 * Notifications are not here: the module injects Member 6's NOTIFIER from
 * src/integration/payment.ports.ts, which the global IntegrationModule binds.
 */

// ---------------------------------------------------------------------------
// Member 6 (Ahmed): reference data (GEN-12, FLT-02)
// ---------------------------------------------------------------------------

export const REFERENCE_DATA = Symbol('FLIGHTS_REFERENCE_DATA');

/** An airport with its city and country names, as FLT-02 lists them. */
export interface AirportView {
  iataCode: string;
  name: string;
  /** IANA time zone from Airports.csv, e.g. "Africa/Cairo". */
  timeZone: string;
  city: { id: string; name: string };
  country: { code: string; name: string };
}

export interface ReferenceDataPort {
  findByIata(code: string): Promise<AirportView | null>;
  listAirports(query: { q?: string; page: number }): Promise<Page<AirportView>>;
}

// ---------------------------------------------------------------------------
// Member 6 (Ahmed): uploads (GEN-08). His service checks JPG/PNG, 5 MB and the
// one-logo limit, so this module does not repeat those rules. Bound to his
// UploadsService in flights.module.ts.
// ---------------------------------------------------------------------------

export const UPLOADS = Symbol('FLIGHTS_UPLOADS');

/**
 * replaceLogo(files, currentUrl, persist): saves the new file, runs persist,
 * then deletes the old file. If persist throws, the new file is deleted.
 */
export type UploadsPort = Pick<UploadsService, 'replaceLogo'>;

// ---------------------------------------------------------------------------
// Member 3 (Ali): flight bookings
// ---------------------------------------------------------------------------

export const BOOKINGS = Symbol('FLIGHTS_BOOKINGS');

export interface PassengerCounts {
  adults: number;
  children?: number;
  infants?: number;
}

/**
 * FLT-29: the statuses an airline moderator sees. Only bookings that were
 * paid (they have a reference) are shown; Pending Payment and Expired never
 * held booked seats (team decision, 2026-11-18).
 */
export type FlightBookingViewStatus = 'Confirmed' | 'Completed' | 'Cancelled';

/** FLT-29: one booking on a flight, as its airline moderator sees it. */
export interface FlightBookingView {
  id: string;
  reference: string;
  status: FlightBookingViewStatus;
  /** The cabin of this flight's segment (a round trip has one per flight). */
  cabinId: string;
  /** Seats this booking has on this flight. */
  seats: number;
  passengerNames: string[];
}

/** FLT-29: one passenger row of the CSV export. */
export interface FlightPassengerView {
  reference: string;
  status: FlightBookingViewStatus;
  cabinId: string;
  fullName: string;
  type: 'adult' | 'child' | 'infant';
}

export interface BookingsPort {
  /** Any booking in any status: FLT-05 locks the airports once one exists. */
  hasAnyBooking(flightId: string): Promise<boolean>;
  /**
   * FLT-29: Confirmed, Completed and Cancelled bookings on the flight, in the
   * order they were confirmed, with the shared pagination.
   */
  listForFlight(
    flightId: string,
    page: number,
  ): Promise<Page<FlightBookingView>>;
  /**
   * FLT-29: passengers of the Confirmed and Completed bookings on the flight
   * (the people who fly), for the CSV export. Same order as listForFlight.
   */
  listPassengersForFlight(flightId: string): Promise<FlightPassengerView[]>;
  /** Users with Confirmed bookings, for the FLT-05 schedule-change notice. */
  getConfirmedPassengerUserIds(flightId: string): Promise<string[]>;
  /** FLT-05: copies a flight's new times onto its bookings. Safe to repeat. */
  syncFlightSchedule(flightId: string): Promise<number>;
  /** FLT-06: cancels bookings, refunds, releases holds, notifies. Idempotent. */
  cancelAllForFlight(flightId: string): Promise<{ cancelledCount: number }>;
  /** Seats a search needs. Also owns the passenger rules (FLT-12b). */
  seatsNeeded(passengers: PassengerCounts): number;
}
