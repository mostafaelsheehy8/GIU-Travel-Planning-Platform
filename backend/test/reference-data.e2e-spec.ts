import { INestApplicationContext } from '@nestjs/common';
import { getConnectionToken, MongooseModule } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection } from 'mongoose';
import { loadReferenceData } from '../src/reference-data/reference-data.loader';
import { ReferenceDataModule } from '../src/reference-data/reference-data.module';
import { ReferenceDataService } from '../src/reference-data/reference-data.service';

/** GEN-12 seed and the airport lookups agreed with Member 2 (FLT-02, FLT-03). */
describe('Reference data (e2e)', () => {
  let mongo: MongoMemoryServer;
  let app: INestApplicationContext;
  let service: ReferenceDataService;
  let connection: Connection;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    const moduleRef = await Test.createTestingModule({
      imports: [MongooseModule.forRoot(mongo.getUri()), ReferenceDataModule],
    }).compile();
    app = await moduleRef.init();
    service = app.get(ReferenceDataService);
    connection = app.get<Connection>(getConnectionToken());
    await Promise.all(Object.values(connection.models).map((m) => m.init()));
  });

  afterAll(async () => {
    await app?.close();
    await mongo?.stop();
  });

  const count = (name: string) => connection.collection(name).countDocuments();

  describe('seed', () => {
    it('adds every record the first time', async () => {
      const summary = await service.seed(loadReferenceData());
      expect(summary).toEqual([
        { collection: 'countries', total: 8, added: 8, updated: 0 },
        { collection: 'currencies', total: 7, added: 7, updated: 0 },
        { collection: 'cities', total: 8, added: 8, updated: 0 },
        { collection: 'airports', total: 8, added: 8, updated: 0 },
        { collection: 'attractions', total: 8, added: 8, updated: 0 },
      ]);
    });

    it('adds and changes nothing when run again', async () => {
      const summary = await service.seed(loadReferenceData());
      expect(summary.every((s) => s.added === 0 && s.updated === 0)).toBe(true);
      expect(await count('airports')).toBe(8);
      expect(await count('currencies')).toBe(7);
    });

    it('updates a changed name in place, keeping the official ID', async () => {
      const data = loadReferenceData();
      data.cities = data.cities.map((c) =>
        c.cityId === 'cairo' ? { ...c, name: 'Cairo City' } : c,
      );
      const cities = (await service.seed(data))[2];
      expect(cities).toEqual({
        collection: 'cities',
        total: 8,
        added: 0,
        updated: 1,
      });
      expect(await count('cities')).toBe(8);
      await service.seed(loadReferenceData());
    });

    it('stores official identifiers as unique fields', async () => {
      await expect(
        connection
          .collection('airports')
          .insertOne({ iataCode: 'CAI', name: 'Duplicate' }),
      ).rejects.toThrow(/duplicate key/);
    });
  });

  describe('findByIata', () => {
    it('returns the airport with its city, country and time zone', async () => {
      expect(await service.findByIata('CAI')).toEqual({
        iataCode: 'CAI',
        name: 'Cairo International Airport',
        timeZone: 'Africa/Cairo',
        city: { id: 'cairo', name: 'Cairo' },
        country: { code: 'EG', name: 'Egypt' },
      });
    });

    it('returns null for a code that is not in the list', async () => {
      expect(await service.findByIata('XXX')).toBeNull();
    });
  });

  describe('findCity', () => {
    it('returns the city with its country code', async () => {
      expect(await service.findCity('cairo')).toEqual({
        cityId: 'cairo',
        name: 'Cairo',
        countryCode: 'EG',
      });
      expect(await service.findCity('new_york')).toEqual({
        cityId: 'new_york',
        name: 'New York',
        countryCode: 'US',
      });
    });

    it('returns null for a city that is not in the list', async () => {
      expect(await service.findCity('alexandria')).toBeNull();
      expect(await service.findCity('Cairo')).toBeNull();
      expect(await service.findCity('')).toBeNull();
    });

    it('ignores a non-string id instead of querying with it', async () => {
      const injected = { $ne: null } as unknown as string;
      expect(await service.findCity(injected)).toBeNull();
    });
  });

  describe('findCountry', () => {
    it('returns the country with its name and currency', async () => {
      expect(await service.findCountry('EG')).toEqual({
        code: 'EG',
        name: 'Egypt',
        currency: 'EGP',
      });
    });

    it('returns null for a code that is not in the list', async () => {
      expect(await service.findCountry('IT')).toBeNull();
      expect(await service.findCountry('eg')).toBeNull();
      expect(
        await service.findCountry({ $ne: null } as unknown as string),
      ).toBeNull();
    });
  });

  describe('findAirportsByCity', () => {
    it("returns the city's airports with their details", async () => {
      expect(await service.findAirportsByCity('london')).toEqual([
        {
          iataCode: 'LHR',
          name: 'Heathrow Airport',
          timeZone: 'Europe/London',
          city: { id: 'london', name: 'London' },
          country: { code: 'GB', name: 'United Kingdom' },
        },
      ]);
    });

    it('returns an empty list for an unknown or invalid city', async () => {
      expect(await service.findAirportsByCity('alexandria')).toEqual([]);
      expect(
        await service.findAirportsByCity({ $ne: null } as unknown as string),
      ).toEqual([]);
    });
  });

  describe('listCities and listCountries', () => {
    it('return every row, sorted by name', async () => {
      const cities = await service.listCities();
      expect(cities).toHaveLength(8);
      expect(cities[0]).toEqual({
        cityId: 'cairo',
        name: 'Cairo',
        countryCode: 'EG',
      });
      expect(cities.map((c) => c.name)).toEqual(
        [...cities.map((c) => c.name)].sort(),
      );

      const countries = await service.listCountries();
      expect(countries).toHaveLength(8);
      expect(countries[0]).toEqual({
        code: 'EG',
        name: 'Egypt',
        currency: 'EGP',
      });
      expect(countries.map((c) => c.name)).toEqual(
        [...countries.map((c) => c.name)].sort(),
      );
    });
  });

  describe('listAirports', () => {
    it('returns the shared page shape, sorted by IATA code', async () => {
      const page = await service.listAirports({ page: 1 });
      expect(page).toMatchObject({
        page: 1,
        pageSize: 10,
        total: 8,
        totalPages: 1,
      });
      expect(page.data.map((a) => a.iataCode)).toEqual([
        'CAI',
        'CDG',
        'DXB',
        'FRA',
        'HND',
        'JFK',
        'LHR',
        'RUH',
      ]);
    });

    it('returns an empty page past the end', async () => {
      const page = await service.listAirports({ page: 2 });
      expect(page).toMatchObject({ data: [], total: 8, totalPages: 1 });
    });

    it.each([
      ['dxb', ['DXB']],
      ['heathrow', ['LHR']],
      ['new york', ['JFK']],
      ['  tokyo  ', ['HND']],
    ])('searches code, name and city: q=%j', async (q, codes) => {
      const page = await service.listAirports({ q, page: 1 });
      expect(page.data.map((a) => a.iataCode)).toEqual(codes);
      expect(page.total).toBe(codes.length);
    });

    it('treats regex characters in q as plain text', async () => {
      const page = await service.listAirports({ q: '.*', page: 1 });
      expect(page.total).toBe(0);
    });
  });

  describe('isSupportedCurrency', () => {
    it('accepts the currencies from Countries.csv only', async () => {
      expect(await service.isSupportedCurrency('EGP')).toBe(true);
      expect(await service.isSupportedCurrency('EUR')).toBe(true);
      expect(await service.isSupportedCurrency('CAD')).toBe(false);
      expect(await service.isSupportedCurrency('egp')).toBe(false);
    });
  });
});
