import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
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
 * HTL-15 to HTL-18, HTL-20 to HTL-24). Services, ports and routes are added in
 * later steps.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: HotelReservation.name, schema: HotelReservationSchema },
      { name: RoomNightLock.name, schema: RoomNightLockSchema },
      { name: HotelReview.name, schema: HotelReviewSchema },
    ]),
  ],
})
export class HotelBookingsModule {}
