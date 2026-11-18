import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection } from 'mongoose';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import {
  ADMIN_BOOKINGS,
  AUDIT_LOG,
  BOOKING_ACTIVITY,
  CURRENCY_CATALOG,
  NOTIFICATIONS,
  PROVIDER_DIRECTORY,
} from '../../src/integration/integration.ports';
import {
  FX_RATES_CLIENT,
  LatestRates,
} from '../../src/itineraries/fx/fx-rates.client';
import {
  FlightSearchPageDto,
  FlightSearchResponseDto,
} from '../../src/flights/dto/flight-search-response.dto';
import {
  HotelSearchPageDto,
  HotelSearchQuery,
} from '../../src/hotel-bookings/dto/search-hotels.dto';
import { HotelSearchService } from '../../src/hotel-bookings/hotel-search.service';
import {
  AirportRef,
  CityRef,
  CountryRef,
  FLIGHT_SEARCH,
  ItineraryFlightQuery,
  REFERENCE_LOOKUP,
} from '../../src/itineraries/itineraries.ports';
import { UsersService } from '../../src/users/users.service';
import { ADMIN, createFakes, TestContext } from '../helpers';

/**
 * Same setup as createTestContext in ../helpers.ts (Member 1's file), plus a
 * fake for the itineraries module's reference lookup. The rows are taken from
 * the official Countries.csv and Cities.csv.
 */
export const COUNTRIES: Record<string, CountryRef> = {
  EG: { code: 'EG', name: 'Egypt' },
  AE: { code: 'AE', name: 'United Arab Emirates' },
  GB: { code: 'GB', name: 'United Kingdom' },
  FR: { code: 'FR', name: 'France' },
};

export const CITIES: Record<string, CityRef> = {
  cairo: { cityId: 'cairo', name: 'Cairo', countryCode: 'EG' },
  dubai: { cityId: 'dubai', name: 'Dubai', countryCode: 'AE' },
  london: { cityId: 'london', name: 'London', countryCode: 'GB' },
  paris: { cityId: 'paris', name: 'Paris', countryCode: 'FR' },
};

/**
 * Airports per city for tests (ITN-26). Cairo and Dubai have their one
 * official airport. London is given two, to test "any airport in the city";
 * Paris is given none, to test a city with no airport.
 */
export const AIRPORTS: Record<string, AirportRef[]> = {
  cairo: [{ iataCode: 'CAI', name: 'Cairo International Airport' }],
  dubai: [{ iataCode: 'DXB', name: 'Dubai International Airport' }],
  london: [
    { iataCode: 'LGW', name: 'Gatwick Airport' },
    { iataCode: 'LHR', name: 'Heathrow Airport' },
  ],
  paris: [],
};

/** One empty page of flight search results, in Member 2's shape. */
export const emptyFlightPage = (page = 1): FlightSearchPageDto => ({
  data: [],
  page,
  pageSize: 10,
  total: 0,
  totalPages: 0,
});

/**
 * Fixed exchange rates for tests, as units per 1 USD. Round numbers, so the
 * expected results can be worked out by hand: 1 USD = 50 EGP = 0.8 EUR.
 */
export const TEST_RATES: Record<string, number> = {
  USD: 1,
  EGP: 50,
  EUR: 0.8,
  GBP: 0.75,
  JPY: 150,
  AED: 3.6725,
  SAR: 3.75,
};

export function createItineraryFakes() {
  return {
    reference: {
      findCountry: jest.fn(
        async (code: string): Promise<CountryRef | null> =>
          COUNTRIES[code] ?? null,
      ),
      findCity: jest.fn(
        async (id: string): Promise<CityRef | null> => CITIES[id] ?? null,
      ),
      listCurrencies: jest.fn(async () => Object.keys(TEST_RATES).sort()),
      listCountries: jest.fn(async () => Object.values(COUNTRIES)),
      listCities: jest.fn(async () => Object.values(CITIES)),
      findAirportsByCity: jest.fn(
        async (cityId: string): Promise<AirportRef[]> => AIRPORTS[cityId] ?? [],
      ),
    },
    /**
     * Stands in for Member 2's flight search (ITN-26). By default it finds no
     * flights: an empty outbound page, and an empty return page for a round
     * trip. A test that needs flights sets its own result.
     */
    flights: {
      search: jest.fn(
        async (
          query: ItineraryFlightQuery,
        ): Promise<FlightSearchResponseDto> => ({
          outbound: emptyFlightPage(query.page),
          ...(query.returnDate !== undefined && {
            return: emptyFlightPage(query.page),
          }),
        }),
      ),
    },
    /**
     * Stands in for Member 5's hotel search (ITN-25). By default it finds no
     * hotels. A test that needs hotels sets its own result; the real search
     * is tested in itinerary-hotels-real.e2e-spec.ts.
     */
    hotels: {
      search: jest.fn(
        async (
          query: HotelSearchQuery,
          _now?: Date,
        ): Promise<HotelSearchPageDto> => ({
          data: [],
          page: query.page ?? 1,
          pageSize: 10,
          total: 0,
          totalPages: 0,
        }),
      ),
    },
    /** Stands in for FXRatesAPI, so no test calls the network (ITN-18). */
    fx: {
      fetchLatest: jest.fn(
        async (_base: string, _currencies: string[]): Promise<LatestRates> => ({
          rates: { ...TEST_RATES },
        }),
      ),
    },
  };
}

export interface ItinerariesTestContext extends TestContext {
  itineraryFakes: ReturnType<typeof createItineraryFakes>;
}

export async function createItinerariesTestContext(): Promise<ItinerariesTestContext> {
  const mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri();
  process.env.SESSION_SECRET = 'test-only-secret';

  const fakes = createFakes();
  const itineraryFakes = createItineraryFakes();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(CURRENCY_CATALOG)
    .useValue(fakes.currencies)
    .overrideProvider(BOOKING_ACTIVITY)
    .useValue(fakes.bookings)
    .overrideProvider(ADMIN_BOOKINGS)
    .useValue(fakes.adminBookings)
    .overrideProvider(PROVIDER_DIRECTORY)
    .useValue(fakes.providers)
    .overrideProvider(NOTIFICATIONS)
    .useValue(fakes.notifications)
    .overrideProvider(AUDIT_LOG)
    .useValue(fakes.audit)
    .overrideProvider(REFERENCE_LOOKUP)
    .useValue(itineraryFakes.reference)
    .overrideProvider(FX_RATES_CLIENT)
    .useValue(itineraryFakes.fx)
    .overrideProvider(FLIGHT_SEARCH)
    .useValue(itineraryFakes.flights)
    .overrideProvider(HotelSearchService)
    .useValue(itineraryFakes.hotels)
    .compile();

  const app = moduleRef.createNestApplication({ logger: false, rawBody: true });
  configureApp(app);
  await app.init();

  const connection = app.get<Connection>(getConnectionToken());
  await Promise.all(Object.values(connection.models).map((m) => m.init()));
  await app.get(UsersService).seedAdmin({ name: 'Admin', ...ADMIN });

  return {
    app,
    connection,
    fakes,
    itineraryFakes,
    http: () => request(app.getHttpServer()),
    close: async () => {
      await app.close();
      await mongo.stop();
    },
  };
}
