import { Global, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ModuleRef } from '@nestjs/core';
import { AuditLogModule } from '../audit-log/audit-log.module';
import { AuditLogService } from '../audit-log/audit-log.service';
import {
  FlightAdminBookingsSource,
  FlightBookingActivitySource,
} from '../flight-bookings/booking-sources';
import { FlightBookingsModule } from '../flight-bookings/flight-bookings.module';
import { FlightBookingsService } from '../flight-bookings/flight-bookings.service';
import { FlightsModule } from '../flights/flights.module';
import {
  HotelAdminBookingsSource,
  HotelBookingActivitySource,
} from '../hotel-bookings/booking-sources';
import { HotelBookingsModule } from '../hotel-bookings/hotel-bookings.module';
import { HotelPaymentTarget } from '../hotel-bookings/hotel-payment-target';
import { HotelsModule } from '../hotels/hotels.module';
import { Hotel, HotelSchema } from '../hotels/schemas/hotel.schema';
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
  PROVIDER_CATALOG,
  PROVIDER_DIRECTORY,
  PROVIDER_NAMES,
} from './integration.ports';
import {
  CombinedAdminBookings,
  CombinedBookingActivity,
} from './booking-sources.adapter';
import {
  FLIGHT_PAYMENT_TARGET,
  HOTEL_PAYMENT_TARGET,
  NOTIFIER,
  PaymentTarget,
  REFUNDS,
} from './payment.ports';
import { LazyPaymentTarget } from './payment-targets.adapter';
import { ProviderCatalogAdapter } from './provider-catalog.adapter';
import { ProviderDirectoryAdapter } from './provider-directory.adapter';
import { ProviderStatusService } from './provider-status.service';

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
  // Members 3 and 5 for Member 6: PAY-01, PAY-02, GEN-11 and ACC-15 notices.
  // Looked up lazily: the booking services need NOTIFIER, and
  // NotificationsService needs these targets (payment-targets.adapter.ts).
  {
    provide: FLIGHT_PAYMENT_TARGET,
    inject: [ModuleRef],
    useFactory: (moduleRef: ModuleRef): PaymentTarget =>
      new LazyPaymentTarget(moduleRef, FlightBookingsService),
  },
  {
    provide: HOTEL_PAYMENT_TARGET,
    inject: [ModuleRef],
    useFactory: (moduleRef: ModuleRef): PaymentTarget =>
      new LazyPaymentTarget(moduleRef, HotelPaymentTarget),
  },
  // Members 3 and 5: bookings for ACC-12 and ACC-17, combined by Member 1.
  {
    provide: BOOKING_ACTIVITY,
    inject: [FlightBookingActivitySource, HotelBookingActivitySource],
    useFactory: (
      flights: FlightBookingActivitySource,
      hotels: HotelBookingActivitySource,
    ): BookingActivity => new CombinedBookingActivity([flights, hotels]),
  },
  {
    provide: ADMIN_BOOKINGS,
    inject: [FlightAdminBookingsSource, HotelAdminBookingsSource],
    useFactory: (
      flights: FlightAdminBookingsSource,
      hotels: HotelAdminBookingsSource,
    ): AdminBookingsSource =>
      new CombinedAdminBookings({ flight: flights, hotel: hotels }),
  },
  // Members 2 and 4: airlines and hotels (ACC-13, ACC-15).
  ProviderDirectoryAdapter,
  { provide: PROVIDER_DIRECTORY, useExisting: ProviderDirectoryAdapter },
  ProviderCatalogAdapter,
  { provide: PROVIDER_CATALOG, useExisting: ProviderCatalogAdapter },
  // Member 1: provider names for ACC-17.
  { provide: PROVIDER_NAMES, useExisting: ProviderDirectoryAdapter },
  ProviderStatusService,
];

@Global()
@Module({
  imports: [
    // Read-only list of hotels for the admin (ProviderCatalogAdapter). The
    // airline model comes from FlightsModule, which exports it.
    MongooseModule.forFeature([{ name: Hotel.name, schema: HotelSchema }]),
    ReferenceDataModule,
    NotificationsModule,
    AuditLogModule,
    RefundsModule,
    UploadsModule,
    FlightsModule,
    FlightBookingsModule,
    HotelsModule,
    HotelBookingsModule,
  ],
  providers,
  // UploadsModule is re-exported so every module can inject UploadsService
  // (GEN-08) without importing it.
  exports: [...providers, UploadsModule],
})
export class IntegrationModule {}
