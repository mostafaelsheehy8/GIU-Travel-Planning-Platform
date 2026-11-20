import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { HotelsModule } from '../hotels/hotels.module';
import { ItinerariesModule } from '../itineraries/itineraries.module';
import { ItinerariesService } from '../itineraries/itineraries.service';
import { FavouritesController } from './favourites.controller';
import { FAVOURITE_ITINERARIES } from './favourites.ports';
import { FavouritesService } from './favourites.service';
import { Favourite, FavouriteSchema } from './schemas/favourite.schema';

/** BON-02 (Member 4): favourite hotels and public itineraries. */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Favourite.name, schema: FavouriteSchema },
    ]),
    HotelsModule,
    ItinerariesModule,
  ],
  controllers: [FavouritesController],
  providers: [
    FavouritesService,
    // Member 7's isPublic and findPublicSummaries (agreed 2026-11-20).
    { provide: FAVOURITE_ITINERARIES, useExisting: ItinerariesService },
  ],
})
export class FavouritesModule {}
