import { Global, Module, NotImplementedException } from '@nestjs/common';
import { AuditLogModule } from '../audit-log/audit-log.module';
import { AuditLogService } from '../audit-log/audit-log.service';
import { FlightsModule } from '../flights/flights.module';
import { HotelsModule } from '../hotels/hotels.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { NotificationsService } from '../notifications/notifications.service';
import { ReferenceDataModule } from '../reference-data/reference-data.module';
import { ReferenceDataService } from '../reference-data/reference-data.service';
import { RefundsModule } from '../refunds/refunds.module';
import { RefundsService } from '../refunds/refunds.service';
import { UploadsModule } from '../uploads/uploads.module';
import {
  ADMIN_BOOKINGS,
  AUDIT_LOG,
  AdminBookingsSource,
  BOOKING_ACTIVITY,
  BookingActivity,
  CURRENCY_CATALOG,
  CurrencyCatalog,
  NOTIFICATIONS,
  PROVIDER_DIRECTORY,
} from './integration.ports';
import { NOTIFIER, REFUNDS } from './payment.ports';
import { ProviderDirectoryAdapter } from './provider-directory.adapter';
import { ProviderStatusService } from './provider-status.service';

const notIntegrated = (what: string, owner: string) => () => {
  throw new NotImplementedException(`${what} is not integrated yet (${owner})`);
};

/*
 * Temporary defaults until the owning modules exist. Anything an access or
 * business decision depends on fails with 501 rather than guessing an answer.
 */
const bookingActivity: BookingActivity = {
  hasUpcomingConfirmedBookings: notIntegrated('Booking check', 'Members 3, 5'),
};
const adminBookings: AdminBookingsSource = {
  list: notIntegrated('Admin booking list', 'Members 3, 5'),
};

const providers = [
  // Member 6: GEN-12 currencies, GEN-01 notifications, GEN-07 audit log,
  // PAY-03 refunds.
  {
    provide: CURRENCY_CATALOG,
    inject: [ReferenceDataService],
    useFactory: (reference: ReferenceDataService): CurrencyCatalog => ({
      isSupported: (code) => reference.isSupportedCurrency(code),
    }),
  },
  { provide: NOTIFICATIONS, useExisting: NotificationsService },
  { provide: NOTIFIER, useExisting: NotificationsService },
  { provide: AUDIT_LOG, useExisting: AuditLogService },
  { provide: REFUNDS, useExisting: RefundsService },
  { provide: BOOKING_ACTIVITY, useValue: bookingActivity },
  { provide: ADMIN_BOOKINGS, useValue: adminBookings },
  // Members 2 and 4: airlines and hotels (ACC-13, ACC-15).
  { provide: PROVIDER_DIRECTORY, useClass: ProviderDirectoryAdapter },
  ProviderStatusService,
];

@Global()
@Module({
  imports: [
    ReferenceDataModule,
    NotificationsModule,
    AuditLogModule,
    RefundsModule,
    UploadsModule,
    FlightsModule,
    HotelsModule,
  ],
  providers,
  // UploadsModule is re-exported so every module can inject UploadsService
  // (GEN-08) without importing it.
  exports: [...providers, UploadsModule],
})
export class IntegrationModule {}
