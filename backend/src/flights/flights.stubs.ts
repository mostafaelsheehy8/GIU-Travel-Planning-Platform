import { Logger, NotImplementedException } from '@nestjs/common';
import { BookingsPort, NotifierPort, UploadsPort } from './flights.ports';

/*
 * Temporary bindings until the owners' services are on develop. The values
 * were agreed with each owner:
 * - Member 6: uploads fail with 501 rather than guess. notify logs a warning.
 *   Reference data is already Member 6's real ReferenceDataService.
 * - Member 3: hasAnyBooking false, no passengers, nothing cancelled, and
 *   seatsNeeded = adults + children. The passenger rules arrive with Ali's code.
 */

const notIntegrated = (what: string, owner: string) => () => {
  throw new NotImplementedException(`${what} is not integrated yet (${owner})`);
};

export const uploadsStub: UploadsPort = {
  save: notIntegrated('Image upload', 'Member 6'),
};

const logger = new Logger('FlightsIntegration');

export const notifierStub: NotifierPort = {
  notify: async (userIds, type, payload) =>
    logger.warn(
      `Notification not sent (Member 6): ${type} to ${userIds.length} user(s) ${JSON.stringify(payload)}`,
    ),
};

export const bookingsStub: BookingsPort = {
  hasAnyBooking: async () => false,
  getConfirmedPassengerUserIds: async () => [],
  cancelAllForFlight: async () => ({ cancelledCount: 0 }),
  seatsNeeded: ({ adults, children = 0 }) => adults + children,
};
