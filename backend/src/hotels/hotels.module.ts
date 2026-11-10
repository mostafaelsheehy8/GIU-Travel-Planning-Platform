import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { HotelBookingsModule } from '../hotel-bookings/hotel-bookings.module';
import { ReservationInventoryService } from '../hotel-bookings/reservation-inventory.service';
import { ReferenceDataModule } from '../reference-data/reference-data.module';
import { ReferenceDataService } from '../reference-data/reference-data.service';
import { HotelsController } from './hotels.controller';
import { CITY_LOOKUP, RESERVATION_INVENTORY } from './hotels.ports';
import { HotelsService } from './hotels.service';
import { RoomInventoryService } from './room-inventory.service';
import { RoomsService } from './rooms.service';
import { Hotel, HotelSchema } from './schemas/hotel.schema';
import { Room, RoomSchema } from './schemas/room.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Hotel.name, schema: HotelSchema },
      { name: Room.name, schema: RoomSchema },
    ]),
    // Member 5's module reads ours too (HOTEL_CATALOG), hence forwardRef.
    forwardRef(() => HotelBookingsModule),
    // Member 6's GEN-12 cities, for CITY_LOOKUP.
    ReferenceDataModule,
  ],
  controllers: [HotelsController],
  providers: [
    HotelsService,
    RoomsService,
    RoomInventoryService,
    // Member 6's findCity returns the CityRef shape, so no adapter is needed.
    { provide: CITY_LOOKUP, useExisting: ReferenceDataService },
    // Member 5's room-night locks and reservations (HOTELS-DESIGN.md section 4).
    {
      provide: RESERVATION_INVENTORY,
      useExisting: ReservationInventoryService,
    },
  ],
  // Member 1 (ProviderDirectory adapter) and Member 5 use these services.
  exports: [HotelsService, RoomsService],
})
export class HotelsModule {}
