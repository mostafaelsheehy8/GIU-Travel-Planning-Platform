import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { HotelBookingsController } from './hotel-bookings.controller';
import { HOTEL_CATALOG, notIntegratedHotelCatalog } from './hotel-catalog.port';
import { HotelPaymentTarget } from './hotel-payment-target';
import { HotelReservationsService } from './hotel-reservations.service';
import { HOTEL_PAYMENT_TARGET } from '../integration/payment.ports';
import { RoomLocksService } from './room-locks.service';
import {
  HotelReservation,
  HotelReservationSchema,
} from './schemas/hotel-reservation.schema';
import { HotelReview, HotelReviewSchema } from './schemas/hotel-review.schema';
import {
  RoomNightLock,
  RoomNightLockSchema,
} from './schemas/room-night-lock.schema';

/**
 * Member 5: hotel search, reservations and reviews (HTL-02, HTL-11, HTL-12,
 * HTL-15 to HTL-18, HTL-20 to HTL-24). ProviderStatusService comes from the
 * global IntegrationModule.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: HotelReservation.name, schema: HotelReservationSchema },
      { name: RoomNightLock.name, schema: RoomNightLockSchema },
      { name: HotelReview.name, schema: HotelReviewSchema },
    ]),
  ],
  controllers: [HotelBookingsController],
  providers: [
    HotelReservationsService,
    RoomLocksService,
    HotelPaymentTarget,
    // Member 6's payments module calls this; Member 1 connects it at
    // integration (payment.ports.ts).
    { provide: HOTEL_PAYMENT_TARGET, useExisting: HotelPaymentTarget },
    // Replaced by an adapter over Member 4's HotelsService at integration.
    { provide: HOTEL_CATALOG, useValue: notIntegratedHotelCatalog },
  ],
  exports: [HOTEL_PAYMENT_TARGET],
})
export class HotelBookingsModule {}
