import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { FlightBookingsModule } from '../flight-bookings/flight-bookings.module';
import { FlightBookingsService } from '../flight-bookings/flight-bookings.service';
import { FlightsModule } from '../flights/flights.module';
import { FlightsService } from '../flights/flights.service';
import { HotelBookingsModule } from '../hotel-bookings/hotel-bookings.module';
import { ReferenceDataModule } from '../reference-data/reference-data.module';
import { ReferenceDataService } from '../reference-data/reference-data.service';
import { UsersModule } from '../users/users.module';
import { ActivitiesController } from './activities.controller';
import { ActivitiesService } from './activities.service';
import { BudgetsController } from './budgets.controller';
import { BudgetsService } from './budgets.service';
import { createFlightSearch } from './flight-search.adapter';
import { FX_RATES_CLIENT, FxRatesApiClient } from './fx/fx-rates.client';
import { FxRatesService } from './fx/fx-rates.service';
import { ItinerariesController } from './itineraries.controller';
import {
  FLIGHT_SEARCH,
  REFERENCE_LOOKUP,
  ReferenceLookup,
} from './itineraries.ports';
import { ItinerariesService } from './itineraries.service';
import { ItineraryLookupsService } from './itinerary-lookups.service';
import { ItineraryPdfService } from './itinerary-pdf.service';
import { PublicItinerariesService } from './public-itineraries.service';
import { BookingLinksService } from './booking-links.service';
import { Activity, ActivitySchema } from './schemas/activity.schema';
import { BookingLink, BookingLinkSchema } from './schemas/booking-link.schema';
import { BudgetEntry, BudgetEntrySchema } from './schemas/budget-entry.schema';
import {
  ExchangeRate,
  ExchangeRateSchema,
} from './schemas/exchange-rate.schema';
import { Itinerary, ItinerarySchema } from './schemas/itinerary.schema';
import {
  TransportCost,
  TransportCostSchema,
} from './schemas/transport-cost.schema';
import { TransportCostsController } from './transport-costs.controller';

/**
 * ITN (Member 7). UsersModule provides the User model, read only for the
 * author's `name status` (toPublicAuthor), and ReferenceDataModule provides
 * Member 6's ReferenceDataService. FlightsModule (Member 2) and
 * FlightBookingsModule (Member 3) provide the flight search reused by ITN-26,
 * and HotelBookingsModule (Member 5) the hotel search reused by ITN-25.
 * For ITN-27 the two booking modules also provide read-only access to the
 * user's bookings (FLIGHT_ and HOTEL_BOOKINGS_FOR_ITINERARY).
 * This module registers none of their schemas.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Itinerary.name, schema: ItinerarySchema },
      { name: Activity.name, schema: ActivitySchema },
      { name: BudgetEntry.name, schema: BudgetEntrySchema },
      { name: TransportCost.name, schema: TransportCostSchema },
      { name: ExchangeRate.name, schema: ExchangeRateSchema },
      { name: BookingLink.name, schema: BookingLinkSchema },
    ]),
    // FXRATES_API_KEY for the exchange-rate client (ITN-18).
    ConfigModule,
    UsersModule,
    ReferenceDataModule,
    FlightsModule,
    FlightBookingsModule,
    HotelBookingsModule,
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
    PublicItinerariesService,
    ItineraryLookupsService,
    ItineraryPdfService,
    BookingLinksService,
    FxRatesService,
    // ITN-18: exchange rates come from FXRatesAPI; tests replace this client.
    { provide: FX_RATES_CLIENT, useClass: FxRatesApiClient },
    // ITN-26: the real flight search (Members 2 and 3); tests replace it.
    {
      provide: FLIGHT_SEARCH,
      inject: [FlightsService, FlightBookingsService],
      useFactory: createFlightSearch,
    },
    // GEN-12: countries, cities, airports and supported currencies come from
    // Member 6's seeded reference data. The supported currencies are the ones
    // in Countries.csv (specification section 5.1).
    {
      provide: REFERENCE_LOOKUP,
      inject: [ReferenceDataService],
      useFactory: (reference: ReferenceDataService): ReferenceLookup => ({
        findCountry: (code) => reference.findCountry(code),
        findCity: (cityId) => reference.findCity(cityId),
        listCurrencies: async () => {
          const countries = await reference.listCountries();
          return [...new Set(countries.map((c) => c.currency))].sort();
        },
        listCountries: () => reference.listCountries(),
        listCities: () => reference.listCities(),
        findAirportsByCity: async (cityId) =>
          (await reference.findAirportsByCity(cityId)).map((airport) => ({
            iataCode: airport.iataCode,
            name: airport.name,
          })),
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
