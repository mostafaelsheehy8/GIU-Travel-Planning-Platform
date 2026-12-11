import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  getConnectionToken,
  getModelToken,
  MongooseModule,
} from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
import { cabinData, flightData } from '../../test/flights/fixtures';
import { SearchFlightsDto } from './dto/search-flights.dto';
import {
  CabinClass,
  FlightSortBy,
  FlightStatus,
  SortOrder,
} from './flight.enums';
import { FlightsModule } from './flights.module';
import { FlightBookingsService } from '../flight-bookings/flight-bookings.service';
import { FlightsIntegrationTestModule } from '../../test/flights/integration-test.module';
import { AirportView, REFERENCE_DATA } from './flights.ports';
import { FlightsService } from './flights.service';
import { Airline, AirlineDocument } from './schemas/airline.schema';
import { Flight } from './schemas/flight.schema';

const HOUR = 60 * 60 * 1000;
const DATE = '2026-12-01';
const RETURN_DATE = '2026-12-08';

function airport(iataCode: string, timeZone: string): AirportView {
  return {
    iataCode,
    name: `${iataCode} Airport`,
    timeZone,
    city: { id: iataCode.toLowerCase(), name: iataCode },
    country: { code: 'XX', name: 'X' },
  };
}

const AIRPORTS: Record<string, AirportView> = {
  CAI: airport('CAI', 'Africa/Cairo'),
  DXB: airport('DXB', 'Asia/Dubai'),
};

/** A logo as Member 6's UploadsService.replaceLogo returns it (GEN-08). */
const LOGO = {
  id: '3f2c9a7e-1b4d-4c8e-9f60-2a7d5e8b1c03',
  url: '/uploads/airline-logos/3f2c9a7e-1b4d-4c8e-9f60-2a7d5e8b1c03.png',
  contentType: 'image/png' as const,
  size: 8,
};

// A real database, because filtering, sorting and paging run in an aggregation.
describe('FlightsService search and details (FLT-11, FLT-12c, FLT-15, FLT-17)', () => {
  const referenceData = {
    findByIata: jest.fn(async (code: string) => AIRPORTS[code] ?? null),
    listAirports: jest.fn(),
  };

  let mongo: MongoMemoryServer;
  let moduleRef: TestingModule;
  let service: FlightsService;
  let flights: Model<Flight>;
  let airlines: Model<Airline>;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(mongo.getUri()),
        FlightsIntegrationTestModule,
        FlightsModule,
      ],
    })
      .overrideProvider(REFERENCE_DATA)
      .useValue(referenceData)
      .overrideProvider(FlightBookingsService)
      .useValue({})
      .compile();
    service = moduleRef.get(FlightsService);
    flights = moduleRef.get(getModelToken(Flight.name));
    airlines = moduleRef.get(getModelToken(Airline.name));
    await Promise.all([flights.init(), airlines.init()]);
  }, 120_000);

  afterAll(async () => {
    await moduleRef.get<Connection>(getConnectionToken()).close();
    await moduleRef.close();
    await mongo.stop();
  });

  let airline: AirlineDocument;
  let codeCounter = 0;
  let numberCounter = 0;

  beforeEach(async () => {
    jest.clearAllMocks();
    await Promise.all([flights.deleteMany({}), airlines.deleteMany({})]);
    airline = await newAirline();
  });

  async function newAirline(overrides: Record<string, unknown> = {}) {
    const n = codeCounter++;
    return airlines.create({
      name: 'EgyptAir',
      code: `A${String.fromCharCode(65 + (n % 26))}${n % 10}`,
      ...overrides,
    });
  }

  /** A Scheduled CAI -> DXB flight on DATE, departing in 48 h, with one Economy cabin. */
  async function newFlight(overrides: Record<string, unknown> = {}) {
    return flights.create(
      flightData(airline._id, {
        flightNumber: `MS${100 + numberCounter++}`,
        departureLocalDate: DATE,
        ...overrides,
      }),
    );
  }

  /** A cabin with the given free seats (totalSeats 100, the rest booked). */
  const cabinWith = (
    seatsAvailable: number,
    overrides: Record<string, unknown> = {},
  ) =>
    cabinData({
      seatsBooked: 100 - seatsAvailable,
      seatsAvailable,
      ...overrides,
    });

  const dto = (overrides: Partial<SearchFlightsDto> = {}): SearchFlightsDto =>
    ({
      from: 'CAI',
      to: 'DXB',
      date: DATE,
      adults: 1,
      sortBy: FlightSortBy.DEPARTURE,
      order: SortOrder.ASC,
      page: 1,
      ...overrides,
    }) as SearchFlightsDto;

  const ids = (page: { data: { id: string }[] }) =>
    page.data.map((item) => item.id);

  describe('FLT-11: which flights are listed', () => {
    it('lists a matching flight with its airline, zoned times and matching cabins', async () => {
      const flight = await newFlight();

      const { outbound, return: returnLeg } = await service.searchFlights(
        dto(),
        1,
      );

      expect(returnLeg).toBeUndefined();
      expect(outbound).toMatchObject({
        page: 1,
        pageSize: 10,
        total: 1,
        totalPages: 1,
      });
      expect(outbound.data[0]).toMatchObject({
        id: flight.id,
        airline: {
          id: airline.id,
          name: 'EgyptAir',
          code: airline.code,
          logoUrl: null,
        },
        flightNumber: flight.flightNumber,
        departureAirport: 'CAI',
        arrivalAirport: 'DXB',
        departure: { timeZone: 'Africa/Cairo' },
        arrival: { timeZone: 'Asia/Dubai' },
        durationMinutes: 210,
        lowestPrice: 15000,
        currency: 'EGP',
        cabins: [{ class: CabinClass.ECONOMY, seatsAvailable: 100 }],
      });
    });

    it('lists a cabin with exactly seatsNeeded seats and drops one with a seat fewer', async () => {
      const exact = await newFlight({ cabins: [cabinWith(3)] });
      await newFlight({ cabins: [cabinWith(2)] });

      const { outbound } = await service.searchFlights(dto(), 3);

      expect(ids(outbound)).toEqual([exact.id]);
    });

    it('lists only the cabins with enough seats', async () => {
      await newFlight({
        cabins: [
          cabinWith(1, { class: CabinClass.ECONOMY }),
          cabinWith(5, { class: CabinClass.BUSINESS, price: 90000 }),
        ],
      });

      const { outbound } = await service.searchFlights(dto(), 2);

      expect(outbound.data[0].cabins.map((c) => c.class)).toEqual([
        CabinClass.BUSINESS,
      ]);
      expect(outbound.data[0].lowestPrice).toBe(90000);
    });

    it('hides flights of an inactive airline', async () => {
      airline = await newAirline({ isActive: false });
      await newFlight();

      const { outbound } = await service.searchFlights(dto(), 1);

      expect(outbound.data).toEqual([]);
    });

    it.each([FlightStatus.CANCELLED, FlightStatus.DEPARTED])(
      'hides %s flights',
      async (status) => {
        await newFlight({ status });

        const { outbound } = await service.searchFlights(dto(), 1);

        expect(outbound.data).toEqual([]);
      },
    );

    it('hides a Scheduled flight whose departure has passed (before the Departed job runs)', async () => {
      const departure = new Date(Date.now() - HOUR);
      await newFlight({
        departureTimeUtc: departure,
        arrivalTimeUtc: new Date(departure.getTime() + 3 * HOUR),
      });

      const { outbound } = await service.searchFlights(dto(), 1);

      expect(outbound.data).toEqual([]);
    });

    it('hides flights on another local date or route', async () => {
      await newFlight({ departureLocalDate: '2026-12-02' });
      await newFlight({ departureAirport: 'DXB', arrivalAirport: 'CAI' });

      const { outbound } = await service.searchFlights(dto(), 1);

      expect(outbound.data).toEqual([]);
    });

    it('returns an empty page when nothing matches, including a past date', async () => {
      const { outbound } = await service.searchFlights(
        dto({ date: '2020-01-01' }),
        1,
      );

      expect(outbound).toEqual({
        data: [],
        page: 1,
        pageSize: 10,
        total: 0,
        totalPages: 0,
      });
    });

    it('returns an empty page when from equals to (Kareem decision)', async () => {
      await newFlight();

      const { outbound } = await service.searchFlights(
        dto({ from: 'CAI', to: 'CAI' }),
        1,
      );

      expect(outbound.data).toEqual([]);
    });

    it.each([
      ['from', { from: 'XXX' }],
      ['to', { to: 'XXX' }],
    ])('rejects an unknown %s airport with 400', async (_field, override) => {
      await expect(
        service.searchFlights(dto(override), 1),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('FLT-12(c): cabin class filter', () => {
    it('lists only the requested class and drops flights without it', async () => {
      const both = await newFlight({
        cabins: [
          cabinData({ class: CabinClass.ECONOMY }),
          cabinData({ class: CabinClass.BUSINESS, price: 80000 }),
        ],
      });
      await newFlight({ cabins: [cabinData({ class: CabinClass.ECONOMY })] });

      const { outbound } = await service.searchFlights(
        dto({ cabinClass: CabinClass.BUSINESS }),
        1,
      );

      expect(ids(outbound)).toEqual([both.id]);
      expect(outbound.data[0].cabins.map((c) => c.class)).toEqual([
        CabinClass.BUSINESS,
      ]);
    });
  });

  describe('FLT-15: price range', () => {
    beforeEach(async () => {
      await newFlight({
        flightNumber: 'P100',
        cabins: [cabinData({ price: 100 })],
      });
      await newFlight({
        flightNumber: 'P200',
        cabins: [cabinData({ price: 200 })],
      });
      await newFlight({
        flightNumber: 'P300',
        cabins: [cabinData({ price: 300 })],
      });
    });

    const numbers = (page: { data: { flightNumber: string }[] }) =>
      page.data.map((item) => item.flightNumber).sort();

    it('includes cabins priced exactly at minPrice and maxPrice', async () => {
      const { outbound } = await service.searchFlights(
        dto({ minPrice: 100, maxPrice: 200 }),
        1,
      );

      expect(numbers(outbound)).toEqual(['P100', 'P200']);
    });

    it('excludes cabins one cent outside the range', async () => {
      const { outbound } = await service.searchFlights(
        dto({ minPrice: 101, maxPrice: 299 }),
        1,
      );

      expect(numbers(outbound)).toEqual(['P200']);
    });

    it('accepts minPrice equal to maxPrice', async () => {
      const { outbound } = await service.searchFlights(
        dto({ minPrice: 300, maxPrice: 300 }),
        1,
      );

      expect(numbers(outbound)).toEqual(['P300']);
    });

    it('works with only one bound', async () => {
      const onlyMin = await service.searchFlights(dto({ minPrice: 200 }), 1);
      const onlyMax = await service.searchFlights(dto({ maxPrice: 200 }), 1);

      expect(numbers(onlyMin.outbound)).toEqual(['P200', 'P300']);
      expect(numbers(onlyMax.outbound)).toEqual(['P100', 'P200']);
    });

    it('rejects minPrice greater than maxPrice with 400', async () => {
      await expect(
        service.searchFlights(dto({ minPrice: 201, maxPrice: 200 }), 1),
      ).rejects.toThrow('minPrice cannot be greater than maxPrice');
    });
  });

  describe('FLT-15: sorting', () => {
    let early: string, middle: string, late: string;

    beforeEach(async () => {
      const at = (hours: number) => new Date(Date.now() + hours * HOUR);
      // departure: early < middle < late
      // duration:  middle (60) < late (120) < early (300)
      // price:     late (100) < early (200) < middle (300)
      early = (
        await newFlight({
          departureTimeUtc: at(24),
          arrivalTimeUtc: at(29),
          durationMinutes: 300,
          cabins: [cabinData({ price: 200 })],
        })
      ).id;
      middle = (
        await newFlight({
          departureTimeUtc: at(30),
          arrivalTimeUtc: at(31),
          durationMinutes: 60,
          cabins: [cabinData({ price: 300 })],
        })
      ).id;
      late = (
        await newFlight({
          departureTimeUtc: at(40),
          arrivalTimeUtc: at(42),
          durationMinutes: 120,
          cabins: [cabinData({ price: 100 })],
        })
      ).id;
    });

    it.each([
      [FlightSortBy.DEPARTURE, SortOrder.ASC, () => [early, middle, late]],
      [FlightSortBy.DEPARTURE, SortOrder.DESC, () => [late, middle, early]],
      [FlightSortBy.DURATION, SortOrder.ASC, () => [middle, late, early]],
      [FlightSortBy.DURATION, SortOrder.DESC, () => [early, late, middle]],
      [FlightSortBy.PRICE, SortOrder.ASC, () => [late, early, middle]],
      [FlightSortBy.PRICE, SortOrder.DESC, () => [middle, early, late]],
    ])('sorts by %s %s', async (sortBy, order, expected) => {
      const { outbound } = await service.searchFlights(
        dto({ sortBy, order }),
        1,
      );

      expect(ids(outbound)).toEqual(expected());
    });
  });

  describe('FLT-15: price sort uses the cheapest matching cabin', () => {
    it('ignores a cheaper cabin that the filters exclude', async () => {
      // A has a cheap Economy with too few seats, so its matching price is 500.
      const a = await newFlight({
        cabins: [
          cabinWith(1, { class: CabinClass.ECONOMY, price: 50 }),
          cabinWith(10, { class: CabinClass.BUSINESS, price: 500 }),
        ],
      });
      const b = await newFlight({ cabins: [cabinWith(10, { price: 300 })] });

      const { outbound } = await service.searchFlights(
        dto({ sortBy: FlightSortBy.PRICE }),
        2,
      );

      expect(ids(outbound)).toEqual([b.id, a.id]);
      expect(outbound.data.map((item) => item.lowestPrice)).toEqual([300, 500]);
    });

    it('breaks ties by id, ascending, in both directions', async () => {
      const first = await newFlight({ cabins: [cabinData({ price: 100 })] });
      const second = await newFlight({ cabins: [cabinData({ price: 100 })] });
      const expected = [first.id, second.id].sort();

      for (const order of [SortOrder.ASC, SortOrder.DESC]) {
        const { outbound } = await service.searchFlights(
          dto({ sortBy: FlightSortBy.PRICE, order }),
          1,
        );
        expect(ids(outbound)).toEqual(expected);
      }
    });
  });

  describe('GEN-05: paging', () => {
    it('returns 10 per page with the agreed shape', async () => {
      const created: string[] = [];
      for (let i = 0; i < 11; i++) {
        const departure = new Date(Date.now() + (24 + i) * HOUR);
        created.push(
          (
            await newFlight({
              departureTimeUtc: departure,
              arrivalTimeUtc: new Date(departure.getTime() + 2 * HOUR),
            })
          ).id,
        );
      }

      const first = await service.searchFlights(dto({ page: 1 }), 1);
      const second = await service.searchFlights(dto({ page: 2 }), 1);
      const third = await service.searchFlights(dto({ page: 3 }), 1);

      expect(first.outbound).toMatchObject({
        page: 1,
        pageSize: 10,
        total: 11,
        totalPages: 2,
      });
      expect(ids(first.outbound)).toEqual(created.slice(0, 10));
      expect(ids(second.outbound)).toEqual(created.slice(10));
      expect(third.outbound).toMatchObject({ data: [], page: 3, total: 11 });
    });
  });

  describe('FLT-12(a): return leg', () => {
    it('searches to -> from on returnDate with the same filters and seats', async () => {
      const out = await newFlight();
      const back = await newFlight({
        departureAirport: 'DXB',
        arrivalAirport: 'CAI',
        departureTimeZone: 'Asia/Dubai',
        arrivalTimeZone: 'Africa/Cairo',
        departureLocalDate: RETURN_DATE,
        cabins: [cabinWith(2, { class: CabinClass.BUSINESS })],
      });
      await newFlight({
        departureAirport: 'DXB',
        arrivalAirport: 'CAI',
        departureLocalDate: RETURN_DATE,
        cabins: [cabinWith(1, { class: CabinClass.BUSINESS })],
      });

      const result = await service.searchFlights(
        dto({ returnDate: RETURN_DATE }),
        2,
      );

      expect(ids(result.outbound)).toEqual([out.id]);
      expect(ids(result.return!)).toEqual([back.id]);
      expect(result.return).toMatchObject({ page: 1, total: 1 });
    });

    it('returns an empty return page when no flight comes back', async () => {
      await newFlight();

      const result = await service.searchFlights(
        dto({ returnDate: RETURN_DATE }),
        1,
      );

      expect(result.return).toEqual({
        data: [],
        page: 1,
        pageSize: 10,
        total: 0,
        totalPages: 0,
      });
    });
  });

  // Member 7 (Baraa): itineraries search to every airport of a city.
  describe('ITN-26 support: options.toAirports', () => {
    /** Dubai has two airports: DXB and DWC. JFK is outside the city. */
    const DUBAI = ['DXB', 'DWC'];
    const toAirport = (arrivalAirport: string, extra = {}) =>
      newFlight({ arrivalAirport, ...extra });
    const numbers = (page: { data: { flightNumber: string }[] }) =>
      page.data.map((item) => item.flightNumber);

    it("lists flights to any of the city's airports and ignores dto.to", async () => {
      const dxb = await toAirport('DXB');
      const dwc = await toAirport('DWC');
      await toAirport('JFK');

      // dto.to is not looked up either: JFK2 is not a known airport.
      const result = await service.searchFlights(dto({ to: 'JFK2' }), 1, {
        toAirports: DUBAI,
      });

      expect(ids(result.outbound).sort()).toEqual([dxb.id, dwc.id].sort());
      expect(result.outbound.total).toBe(2);
      expect(referenceData.findByIata).toHaveBeenCalledTimes(1);
      expect(referenceData.findByIata).toHaveBeenCalledWith('CAI');
    });

    it('sorts and pages across both airports as one list', async () => {
      // 12 flights, alternating DXB and DWC, priced 1200, 1100, ..., 100.
      for (let i = 0; i < 12; i++) {
        await toAirport(DUBAI[i % 2], {
          flightNumber: `CT${i}`,
          cabins: [cabinData({ price: (12 - i) * 100 })],
        });
      }
      const search = (page: number) =>
        service.searchFlights(
          dto({ sortBy: FlightSortBy.PRICE, order: SortOrder.ASC, page }),
          1,
          { toAirports: DUBAI },
        );

      const [first, second] = [await search(1), await search(2)];

      const expected = Array.from({ length: 12 }, (_, i) => `CT${11 - i}`);
      expect(numbers(first.outbound)).toEqual(expected.slice(0, 10));
      expect(numbers(second.outbound)).toEqual(expected.slice(10));
      expect(first.outbound).toMatchObject({ total: 12, totalPages: 2 });
      expect(second.outbound).toMatchObject({ page: 2, total: 12 });
    });

    it('searches the return leg from any of the airports back to dto.from', async () => {
      const out = await toAirport('DWC');
      const backFromDxb = await newFlight({
        departureAirport: 'DXB',
        arrivalAirport: 'CAI',
        departureLocalDate: RETURN_DATE,
      });
      const backFromDwc = await newFlight({
        departureAirport: 'DWC',
        arrivalAirport: 'CAI',
        departureLocalDate: RETURN_DATE,
      });
      await newFlight({
        departureAirport: 'JFK',
        arrivalAirport: 'CAI',
        departureLocalDate: RETURN_DATE,
      });

      const result = await service.searchFlights(
        dto({ returnDate: RETURN_DATE }),
        1,
        { toAirports: DUBAI },
      );

      expect(ids(result.outbound)).toEqual([out.id]);
      expect(ids(result.return!).sort()).toEqual(
        [backFromDxb.id, backFromDwc.id].sort(),
      );
    });

    it('still 400s for an unknown dto.from', async () => {
      await expect(
        service.searchFlights(dto({ from: 'XXX' }), 1, { toAirports: DUBAI }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('finds nothing for an empty toAirports', async () => {
      await toAirport('DXB');
      const result = await service.searchFlights(dto(), 1, { toAirports: [] });
      expect(result.outbound).toMatchObject({ data: [], total: 0 });
    });

    it('without options, searches dto.to only (unchanged)', async () => {
      const dxb = await toAirport('DXB');
      await toAirport('DWC');
      const result = await service.searchFlights(dto(), 1);
      expect(ids(result.outbound)).toEqual([dxb.id]);
    });
  });

  describe('airline logo (GEN-08)', () => {
    it('search shows the stored logo URL as logoUrl', async () => {
      await airlines.updateOne({ _id: airline._id }, { logo: LOGO });
      await newFlight();

      const { outbound } = await service.searchFlights(dto(), 1);

      expect(outbound.data[0].airline).toEqual({
        id: airline.id,
        name: 'EgyptAir',
        code: airline.code,
        logoUrl: LOGO.url,
      });
    });

    it('ignores an old string logoUrl saved before the logo object', async () => {
      // Written past the schema, as an older document would be.
      await airlines.collection.updateOne(
        { _id: airline._id },
        { $set: { logoUrl: '/uploads/old-logo.png' } },
      );
      const flight = await newFlight();

      const details = await service.findDetails(flight.id);
      const { outbound } = await service.searchFlights(dto(), 1);

      expect(details.airline.logoUrl).toBeNull();
      expect(outbound.data[0].airline.logoUrl).toBeNull();
    });
  });

  describe('FLT-17: findDetails', () => {
    it('returns the flight with every cabin and the airline policies', async () => {
      await airlines.updateOne(
        { _id: airline._id },
        {
          logo: LOGO,
          baggagePolicy: { extraBagPrice: 5000, maxExtraBagsPerPassenger: 2 },
          cancellationTiers: [{ daysBeforeDeparture: 7, refundPercent: 80 }],
        },
      );
      const flight = await newFlight({
        cabins: [
          cabinWith(0, { class: CabinClass.ECONOMY }),
          cabinWith(4, { class: CabinClass.FIRST, price: 250000 }),
        ],
      });

      const details = await service.findDetails(flight.id);

      expect(details).toMatchObject({
        id: flight.id,
        flightNumber: flight.flightNumber,
        status: FlightStatus.SCHEDULED,
        durationMinutes: 210,
        departure: { timeZone: 'Africa/Cairo' },
        arrival: { timeZone: 'Asia/Dubai' },
        airline: {
          id: airline.id,
          isActive: true,
          logoUrl: LOGO.url,
          baggagePolicy: {
            extraBagPrice: 5000,
            maxExtraBagsPerPassenger: 2,
            currency: 'EGP',
          },
          cancellationTiers: [{ daysBeforeDeparture: 7, refundPercent: 80 }],
        },
      });
      expect(details.cabins).toEqual([
        expect.objectContaining({
          class: CabinClass.ECONOMY,
          seatsAvailable: 0,
        }),
        expect.objectContaining({
          class: CabinClass.FIRST,
          seatsAvailable: 4,
          price: 250000,
          freeBagsPerPassenger: 1,
          maxBagWeightKg: 23,
        }),
      ]);
    });

    it('returns a deactivated airline flight with isActive false and its real cabins', async () => {
      airline = await newAirline({ isActive: false });
      const flight = await newFlight();

      const details = await service.findDetails(flight.id);

      expect(details.airline.isActive).toBe(false);
      expect(details.cabins[0].seatsAvailable).toBe(100);
    });

    it.each([FlightStatus.CANCELLED, FlightStatus.DEPARTED])(
      'returns a %s flight with its status',
      async (status) => {
        const flight = await newFlight({ status });

        await expect(service.findDetails(flight.id)).resolves.toMatchObject({
          status,
        });
      },
    );

    it('throws 404 for an unknown or malformed id', async () => {
      await expect(
        service.findDetails(new Types.ObjectId().toString()),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.findDetails('nope')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });
});
