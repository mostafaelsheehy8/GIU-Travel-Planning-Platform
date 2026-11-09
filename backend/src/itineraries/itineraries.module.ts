import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { UsersModule } from '../users/users.module';
import { ActivitiesController } from './activities.controller';
import { ActivitiesService } from './activities.service';
import { ItinerariesController } from './itineraries.controller';
import {
  REFERENCE_LOOKUP,
  referenceLookupNotIntegrated,
} from './itineraries.ports';
import { ItinerariesService } from './itineraries.service';
import { Activity, ActivitySchema } from './schemas/activity.schema';
import { Itinerary, ItinerarySchema } from './schemas/itinerary.schema';

/**
 * ITN (Member 7). UsersModule provides the User model, read only for the
 * author's `name status` (toPublicAuthor); this module registers no user schema.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Itinerary.name, schema: ItinerarySchema },
      { name: Activity.name, schema: ActivitySchema },
    ]),
    UsersModule,
  ],
  controllers: [ItinerariesController, ActivitiesController],
  providers: [
    ItinerariesService,
    ActivitiesService,
    // Replaced by an adapter over ReferenceDataService (Member 6) once
    // findCountry and findCity are on develop. Until then: 501.
    { provide: REFERENCE_LOOKUP, useValue: referenceLookupNotIntegrated },
  ],
  // Member 8 (GEN-09, GEN-10, BLG-12) uses exists, isPublic, hide, delete and
  // findPublicByOwner (unhide too, after Milestone 1). He writes the audit log.
  // Only the service is exported, and this module imports
  // nothing of Member 8's, so there is no circular import (Member 1, 2026-11-08).
  exports: [ItinerariesService],
})
export class ItinerariesModule {}
