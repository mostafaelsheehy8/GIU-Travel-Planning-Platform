import { Global, Module, NotImplementedException } from '@nestjs/common';
import { AuditLogModule } from '../audit-log/audit-log.module';
import { AuditLogService } from '../audit-log/audit-log.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { NotificationsService } from '../notifications/notifications.service';
import { ReferenceDataModule } from '../reference-data/reference-data.module';
import { ReferenceDataService } from '../reference-data/reference-data.service';
import {
  ADMIN_BOOKINGS,
  AUDIT_LOG,
  BOOKING_ACTIVITY,
  CURRENCY_CATALOG,
  CurrencyCatalog,
  NOTIFICATIONS,
  PROVIDER_DIRECTORY,
  ProviderDirectory,
} from './integration.ports';
import { NOTIFIER, REFUNDS, Refunds } from './payment.ports';
import { ProviderStatusService } from './provider-status.service';
import { FlightBookingsModule } from '../flight-bookings/flight-bookings.module';
import {
  FlightAdminBookingsSource,
  FlightBookingActivitySource,
} from '../flight-bookings/booking-sources';

const notIntegrated = (what: string, owner: string) => () => {
  throw new NotImplementedException(`${what} is not integrated yet (${owner})`);
};

const refunds: Refunds = {
  issueRefund: notIntegrated('Refunds', 'Member 6'),
  findForBooking: notIntegrated('Refund lookup', 'Member 6'),
};

/*
 * Temporary defaults until the owning modules exist. Anything an access or
 * business decision depends on fails with 501 rather than guessing an answer.
 */
const providerDirectory: ProviderDirectory = {
  exists: notIntegrated('Provider lookup', 'Members 2, 4'),
  isActive: notIntegrated('Provider status', 'Members 2, 4'),
  setActive: notIntegrated('Provider activation', 'Members 2, 4'),
};

const providers = [
  // Member 6: GEN-12 currencies, GEN-01 notifications, GEN-07 audit log.
  {
    provide: CURRENCY_CATALOG,
    inject: [ReferenceDataService],
    useFactory: (reference: ReferenceDataService): CurrencyCatalog => ({
      isSupported: (code) => reference.isSupportedCurrency(code),
    }),
  },
  { provide: NOTIFICATIONS, useExisting: NotificationsService },
  { provide: NOTIFIER, useExisting: NotificationsService },
  { provide: REFUNDS, useValue: refunds },
  { provide: AUDIT_LOG, useExisting: AuditLogService },
  { provide: BOOKING_ACTIVITY, useExisting: FlightBookingActivitySource },
  { provide: ADMIN_BOOKINGS, useExisting: FlightAdminBookingsSource },
  { provide: PROVIDER_DIRECTORY, useValue: providerDirectory },
  ProviderStatusService,
];

@Global()
@Module({
  imports: [
    ReferenceDataModule,
    NotificationsModule,
    AuditLogModule,
    FlightBookingsModule,
  ],
  providers,
  exports: providers,
})
export class IntegrationModule {}
