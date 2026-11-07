import {
  Global,
  Logger,
  Module,
  NotImplementedException,
} from '@nestjs/common';
import {
  ADMIN_BOOKINGS,
  AUDIT_LOG,
  AdminBookingsSource,
  AuditLog,
  BOOKING_ACTIVITY,
  BookingActivity,
  CURRENCY_CATALOG,
  CurrencyCatalog,
  NOTIFICATIONS,
  Notifications,
  PROVIDER_DIRECTORY,
  ProviderDirectory,
} from './integration.ports';
import { ProviderStatusService } from './provider-status.service';

const notIntegrated = (what: string, owner: string) => () => {
  throw new NotImplementedException(`${what} is not integrated yet (${owner})`);
};

/*
 * Temporary defaults until the owning modules exist. Anything an access or
 * business decision depends on fails with 501 rather than guessing an answer;
 * write-only events are logged so that they stay visible.
 */
const currencyCatalog: CurrencyCatalog = {
  isSupported: notIntegrated('Supported currency list', 'Member 6'),
};
const bookingActivity: BookingActivity = {
  hasUpcomingConfirmedBookings: notIntegrated('Booking check', 'Members 3, 5'),
};
const adminBookings: AdminBookingsSource = {
  list: notIntegrated('Admin booking list', 'Members 3, 5'),
};
const providerDirectory: ProviderDirectory = {
  exists: notIntegrated('Provider lookup', 'Members 2, 4'),
  isActive: notIntegrated('Provider status', 'Members 2, 4'),
  setActive: notIntegrated('Provider activation', 'Members 2, 4'),
};

const logger = new Logger('Integration');
const notifications: Notifications = {
  publish: async (event) =>
    logger.warn(`Notification: ${JSON.stringify(event)}`),
};
const auditLog: AuditLog = {
  record: async (entry) => logger.warn(`Audit: ${JSON.stringify(entry)}`),
};

const providers = [
  { provide: CURRENCY_CATALOG, useValue: currencyCatalog },
  { provide: BOOKING_ACTIVITY, useValue: bookingActivity },
  { provide: ADMIN_BOOKINGS, useValue: adminBookings },
  { provide: PROVIDER_DIRECTORY, useValue: providerDirectory },
  { provide: NOTIFICATIONS, useValue: notifications },
  { provide: AUDIT_LOG, useValue: auditLog },
  ProviderStatusService,
];

@Global()
@Module({ providers, exports: providers })
export class IntegrationModule {}
