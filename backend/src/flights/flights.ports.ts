import { Page } from '../common/pagination';

/**
 * What the flights module needs from other members' modules, with the
 * signatures agreed in writing. flights.stubs.ts binds a stub to each token
 * until the owner replaces it in flights.module.ts (one useExisting line).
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
// per-owner limit, so this module does not repeat those rules.
// ---------------------------------------------------------------------------

export const UPLOADS = Symbol('FLIGHTS_UPLOADS');

/** The parts of a multer file this module passes on. */
export interface UploadedImage {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export interface UploadsPort {
  save(
    file: UploadedImage,
    options: { ownerType: 'airline'; ownerId: string; max: 1 },
  ): Promise<{ id: string; url: string }>;
}

// ---------------------------------------------------------------------------
// Member 3 (Ali): flight bookings
// ---------------------------------------------------------------------------

export const BOOKINGS = Symbol('FLIGHTS_BOOKINGS');

export interface PassengerCounts {
  adults: number;
  children?: number;
  infants?: number;
}

export interface BookingsPort {
  /** Any booking in any status: FLT-05 locks the airports once one exists. */
  hasAnyBooking(flightId: string): Promise<boolean>;
  /** Users with Confirmed bookings, for the FLT-05 schedule-change notice. */
  getConfirmedPassengerUserIds(flightId: string): Promise<string[]>;
  /** FLT-06: cancels bookings, refunds, releases holds, notifies. Idempotent. */
  cancelAllForFlight(flightId: string): Promise<{ cancelledCount: number }>;
  /** Seats a search needs. Also owns the passenger rules (FLT-12b). */
  seatsNeeded(passengers: PassengerCounts): number;
}
