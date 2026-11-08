import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { HotelsController } from './hotels.controller';
import {
  CITY_LOOKUP,
  cityLookupNotIntegrated,
  RESERVATION_INVENTORY,
  reservationInventoryNotIntegrated,
} from './hotels.ports';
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
  ],
  controllers: [HotelsController],
  providers: [
    HotelsService,
    RoomsService,
    RoomInventoryService,
    // Replaced by an adapter over ReferenceDataService.findCity (Member 6).
    { provide: CITY_LOOKUP, useValue: cityLookupNotIntegrated },
    // Replaced by Member 5's service through forwardRef once it is on develop.
    {
      provide: RESERVATION_INVENTORY,
      useValue: reservationInventoryNotIntegrated,
    },
  ],
  // Member 1 (ProviderDirectory adapter) and Member 5 use these services.
  exports: [HotelsService, RoomsService],
})
export class HotelsModule {}
