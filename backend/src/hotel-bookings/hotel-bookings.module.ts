import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { HotelsModule } from '../hotels/hotels.module';
import { HOTEL_PAYMENT_TARGET } from '../integration/payment.ports';
import {
  HotelAdminBookingsSource,
  HotelBookingActivitySource,
} from './booking-sources';
import { HotelBookingsController } from './hotel-bookings.controller';
import { HotelCancellationsService } from './hotel-cancellations.service';
import { HotelCompletionJob } from './hotel-completion.job';
import { HotelDetailsService } from './hotel-details.service';
import { ReferenceDataModule } from '../reference-data/reference-data.module';
import { HotelReviewRepliesController } from './hotel-review-replies.controller';
import { HotelReviewsService } from './hotel-reviews.service';
import { HotelSearchService } from './hotel-search.service';
import { PLACE_DIRECTORY, PlaceDirectoryAdapter } from './place-directory';
import { HotelModeratorViewService } from './hotel-moderator-view.service';
import { HotelCatalogAdapter } from './hotel-catalog.adapter';
import { HOTEL_CATALOG } from './hotel-catalog.port';
import { HotelPaymentTarget } from './hotel-payment-target';
import { HotelReservationsService } from './hotel-reservations.service';
import { HOTEL_BOOKINGS_FOR_ITINERARY } from './itinerary-bookings.port';
import { ItineraryBookingsService } from './itinerary-bookings.service';
import { ReservationInventoryService } from './reservation-inventory.service';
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
 * HTL-15 to HTL-18, HTL-20 to HTL-24). ProviderStatusService and NOTIFIER come
 * from the global IntegrationModule.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: HotelReservation.name, schema: HotelReservationSchema },
      { name: RoomNightLock.name, schema: RoomNightLockSchema },
      { name: HotelReview.name, schema: HotelReviewSchema },
    ]),
    // Member 4's module reads ours too (RESERVATION_INVENTORY), hence forwardRef.
    forwardRef(() => HotelsModule),
    // Member 6's city and country names for search (GEN-12).
    ReferenceDataModule,
  ],
  // HotelReviewRepliesController: /api/reviews/:id/reply (HTL-26, Bonus).
  controllers: [HotelBookingsController, HotelReviewRepliesController],
  providers: [
    HotelReservationsService,
    HotelCancellationsService,
    HotelModeratorViewService,
    HotelCompletionJob,
    HotelReviewsService,
    HotelDetailsService,
    HotelSearchService,
    HotelBookingActivitySource,
    HotelAdminBookingsSource,
    PlaceDirectoryAdapter,
    { provide: PLACE_DIRECTORY, useExisting: PlaceDirectoryAdapter },
    RoomLocksService,
    HotelPaymentTarget,
    ReservationInventoryService,
    HotelCatalogAdapter,
    { provide: HOTEL_CATALOG, useExisting: HotelCatalogAdapter },
    // Member 6's payments module calls this; Member 1 connects it at
    // integration (payment.ports.ts).
    { provide: HOTEL_PAYMENT_TARGET, useExisting: HotelPaymentTarget },
    ItineraryBookingsService,
    {
      provide: HOTEL_BOOKINGS_FOR_ITINERARY,
      useExisting: ItineraryBookingsService,
    },
  ],
  exports: [
    // Member 7's ITN-27 (Bonus): link a user's stays to itinerary days.
    HOTEL_BOOKINGS_FOR_ITINERARY,
    HOTEL_PAYMENT_TARGET,
    // Member 4 binds RESERVATION_INVENTORY to this (hotels/hotels.ports.ts).
    ReservationInventoryService,
    // Member 4's GET /api/hotels/:id/reservations calls this (HTL-22).
    HotelModeratorViewService,
    // Member 8's moderation (exists/hide/unhide/delete) and Member 4's
    // GET /api/hotels/:id/reviews (HTL-24) call this.
    HotelReviewsService,
    // Member 4's GET /api/hotels/:id and :id/rooms/available (HTL-02, HTL-15).
    HotelDetailsService,
    // GET /api/hotels/search (HTL-11, HTL-12) and Member 7's ITN-25.
    HotelSearchService,
    // Member 1 combines these with the flight sources (ACC-12, ACC-17).
    HotelBookingActivitySource,
    HotelAdminBookingsSource,
  ],
})
export class HotelBookingsModule {}
