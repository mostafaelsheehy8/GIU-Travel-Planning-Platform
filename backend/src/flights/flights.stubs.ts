import { BookingsPort } from './flights.ports';

/*
 * The values agreed with Member 3 before his code was on develop:
 * hasAnyBooking false, no passengers, nothing cancelled, and
 * seatsNeeded = adults + children. flights.module.ts now binds BOOKINGS to
 * his FlightBookingsService. Uploads, reference data and notifications are
 * Member 6's real services.
 */

export const bookingsStub: BookingsPort = {
  hasAnyBooking: async () => false,
  listForFlight: async (_flightId, page) => ({
    data: [],
    page,
    pageSize: 10,
    total: 0,
    totalPages: 0,
  }),
  listPassengersForFlight: async () => [],
  getConfirmedPassengerUserIds: async () => [],
  syncFlightSchedule: async () => 0,
  cancelAllForFlight: async () => ({ cancelledCount: 0 }),
  seatsNeeded: ({ adults, children = 0 }) => adults + children,
};
