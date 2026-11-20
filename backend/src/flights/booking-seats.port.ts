/**
 * FLT-28: what Member 2 provides to Member 3 (Ali) for seat selection, agreed
 * on 2026-11-20 (FLIGHTS-DESIGN.md §10.6, §10.7). FlightsModule binds the
 * token to FlightSeatsService and exports it.
 *
 * Seats are a layer on top of the cabin counters: no method here changes
 * seatsAvailable, seatsHeld or seatsBooked, and Member 3 checks the counts
 * (one seat per adult or child, none for infants, per segment). All ids are
 * strings, as in BookingsPort.
 */
export const BOOKING_SEATS = Symbol('FLIGHTS_BOOKING_SEATS');

export interface BookingSeatsPort {
  /**
   * Makes sure the booking has every listed seat in the cabin, in one atomic
   * update. Seats the booking already has are kept as they are (a booked seat
   * stays booked); free seats are added as held.
   * - 400: empty list, duplicate labels, malformed id, or a label outside the
   *   cabin's layout.
   * - 404: unknown flight or cabin.
   * - 409: the flight is not Scheduled or has departed, or a seat is held or
   *   booked by another booking (nothing is added then).
   * Does not check the booking's status, owner or counts.
   */
  reserveSeats(
    flightId: string,
    cabinId: string,
    seats: string[],
    bookingId: string,
  ): Promise<void>;

  /**
   * Turns the booking's held seats on this flight into booked, in every cabin.
   * Returns how many changed: 0 for a booking with no seats or a repeat call.
   */
  confirmSeats(flightId: string, bookingId: string): Promise<number>;

  /**
   * Frees the booking's seats on this flight: all of them, or only `seats`.
   * Only this booking's seats are freed; a listed seat that is free or another
   * booking's is ignored. Idempotent, in any flight status, and an unknown
   * flight is a no-op, so retries are always safe.
   */
  releaseSeats(
    flightId: string,
    bookingId: string,
    seats?: string[],
  ): Promise<void>;
}
