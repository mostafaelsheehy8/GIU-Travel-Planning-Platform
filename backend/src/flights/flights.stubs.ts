import { NotImplementedException } from '@nestjs/common';
import { BookingsPort, UploadsPort } from './flights.ports';

/*
 * Temporary bindings until the owners' services are on develop. The values
 * were agreed with each owner:
 * - Member 6: uploads fail with 501 rather than guess. Reference data and
 *   notifications (NOTIFIER) are already Member 6's real services.
 * - Member 3: hasAnyBooking false, no passengers, nothing cancelled, and
 *   seatsNeeded = adults + children. The passenger rules arrive with Ali's code.
 */

const notIntegrated = (what: string, owner: string) => () => {
  throw new NotImplementedException(`${what} is not integrated yet (${owner})`);
};

export const uploadsStub: UploadsPort = {
  save: notIntegrated('Image upload', 'Member 6'),
};

export const bookingsStub: BookingsPort = {
  hasAnyBooking: async () => false,
  getConfirmedPassengerUserIds: async () => [],
  cancelAllForFlight: async () => ({ cancelledCount: 0 }),
  seatsNeeded: ({ adults, children = 0 }) => adults + children,
};
