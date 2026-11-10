import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ReferenceDataModule } from '../reference-data/reference-data.module';
import { ReferenceDataService } from '../reference-data/reference-data.service';
import { UsersModule } from '../users/users.module';
import { ActivitiesController } from './activities.controller';
import { ActivitiesService } from './activities.service';
import { BudgetsController } from './budgets.controller';
import { BudgetsService } from './budgets.service';
import { ItinerariesController } from './itineraries.controller';
import { REFERENCE_LOOKUP, ReferenceLookup } from './itineraries.ports';
import { ItinerariesService } from './itineraries.service';
import { Activity, ActivitySchema } from './schemas/activity.schema';
import { BudgetEntry, BudgetEntrySchema } from './schemas/budget-entry.schema';
import { Itinerary, ItinerarySchema } from './schemas/itinerary.schema';
import {
  TransportCost,
  TransportCostSchema,
} from './schemas/transport-cost.schema';
import { TransportCostsController } from './transport-costs.controller';

/**
 * ITN (Member 7). UsersModule provides the User model, read only for the
 * author's `name status` (toPublicAuthor), and ReferenceDataModule provides
 * Member 6's ReferenceDataService. This module registers none of their schemas.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Itinerary.name, schema: ItinerarySchema },
      { name: Activity.name, schema: ActivitySchema },
      { name: BudgetEntry.name, schema: BudgetEntrySchema },
      { name: TransportCost.name, schema: TransportCostSchema },
    ]),
    UsersModule,
    ReferenceDataModule,
  ],
  controllers: [
    ItinerariesController,
    ActivitiesController,
    BudgetsController,
    TransportCostsController,
  ],
  providers: [
    ItinerariesService,
    ActivitiesService,
    BudgetsService,
    // GEN-12: countries and cities come from Member 6's seeded reference data.
    {
      provide: REFERENCE_LOOKUP,
      inject: [ReferenceDataService],
      useFactory: (reference: ReferenceDataService): ReferenceLookup => ({
        findCountry: (code) => reference.findCountry(code),
        findCity: (cityId) => reference.findCity(cityId),
      }),
    },
  ],
  // Member 8 (GEN-09, GEN-10, BLG-12) uses exists, isPublic, hide, delete and
  // findPublicByOwner (unhide too, after Milestone 1). He writes the audit log.
  // Only the service is exported, and this module imports
  // nothing of Member 8's, so there is no circular import (Member 1, 2026-11-08).
  exports: [ItinerariesService],
})
export class ItinerariesModule {}
