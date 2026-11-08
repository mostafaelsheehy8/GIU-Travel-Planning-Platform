import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { HotelsController } from './hotels.controller';
import { CITY_LOOKUP, cityLookupNotIntegrated } from './hotels.ports';
import { HotelsService } from './hotels.service';
import { Hotel, HotelSchema } from './schemas/hotel.schema';

@Module({
  imports: [
    MongooseModule.forFeature([{ name: Hotel.name, schema: HotelSchema }]),
  ],
  controllers: [HotelsController],
  providers: [
    HotelsService,
    // Replaced by an adapter over ReferenceDataService.findCity (Member 6).
    { provide: CITY_LOOKUP, useValue: cityLookupNotIntegrated },
  ],
  // Member 1 (ProviderDirectory adapter) and Member 5 use HotelsService.
  exports: [HotelsService],
})
export class HotelsModule {}
