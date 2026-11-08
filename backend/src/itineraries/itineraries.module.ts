import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { UsersModule } from '../users/users.module';
import { ItinerariesService } from './itineraries.service';
import { Itinerary, ItinerarySchema } from './schemas/itinerary.schema';

/**
 * ITN (Member 7). UsersModule provides the User model, read only for the
 * author's `name status` (toPublicAuthor); this module registers no user schema.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Itinerary.name, schema: ItinerarySchema },
    ]),
    UsersModule,
  ],
  providers: [ItinerariesService],
  // Member 8 (GEN-09, GEN-10, BLG-12) uses exists, hide, unhide, delete and findPublicByOwner.
  exports: [ItinerariesService],
})
export class ItinerariesModule {}
