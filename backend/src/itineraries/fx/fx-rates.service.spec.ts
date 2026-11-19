import {
  getConnectionToken,
  getModelToken,
  MongooseModule,
} from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Model } from 'mongoose';
import { REFERENCE_LOOKUP } from '../itineraries.ports';
import {
  ExchangeRate,
  ExchangeRateSchema,
} from '../schemas/exchange-rate.schema';
import { FX_RATES_CLIENT } from './fx-rates.client';
import { FX_RETRY_AFTER_MS, FxRatesService } from './fx-rates.service';

const CURRENCIES = ['EGP', 'EUR', 'USD'];
const RATES = { EGP: 50, EUR: 0.8, USD: 1 };
const OLD_RATES = { EGP: 40, EUR: 0.9, USD: 1 };

/** Midday UTC, so the Cairo date is the same date. */
const DAY_1 = new Date('2026-11-10T10:00:00.000Z');
const DAY_2 = new Date('2026-11-11T10:00:00.000Z');

// A real database, because the cache is the database (ITN-18) and the
// one-row-per-day rule is a unique index.
describe('FxRatesService (ITN-18)', () => {
  let mongo: MongoMemoryServer;
  let moduleRef: TestingModule;
  let service: FxRatesService;
  let stored: Model<ExchangeRate>;
  const client = { fetchLatest: jest.fn() };
  let now: Date;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(mongo.getUri()),
        MongooseModule.forFeature([
          { name: ExchangeRate.name, schema: ExchangeRateSchema },
        ]),
      ],
      providers: [
        FxRatesService,
        { provide: FX_RATES_CLIENT, useValue: client },
        {
          provide: REFERENCE_LOOKUP,
          useValue: { listCurrencies: async () => CURRENCIES },
        },
      ],
    }).compile();
    moduleRef.useLogger(false);
    stored = moduleRef.get(getModelToken(ExchangeRate.name));
    await stored.init();
  }, 120_000);

  afterAll(async () => {
    await moduleRef.get<Connection>(getConnectionToken()).close();
    await moduleRef.close();
    await mongo.stop();
  });

  beforeEach(async () => {
    await stored.deleteMany({});
    client.fetchLatest.mockReset();
    client.fetchLatest.mockResolvedValue({ rates: RATES });
    // A new instance each time, so one test's failed fetch does not make the
    // next test wait to retry.
    service = new FxRatesService(
      stored,
      client,
      moduleRef.get(REFERENCE_LOOKUP),
    );
    now = DAY_1;
    service.clock = () => now;
  });

  const storeRates = (rateDate: string, rates = OLD_RATES) =>
    stored.create({ base: 'USD', rateDate, rates, fetchedAt: new Date() });

  it('fetches the supported currencies against USD on the first request of the day, and stores them', async () => {
    const snapshot = await service.getRates();

    expect(snapshot).toEqual({
      base: 'USD',
      rateDate: '2026-11-10',
      rates: RATES,
    });
    expect(client.fetchLatest).toHaveBeenCalledTimes(1);
    expect(client.fetchLatest).toHaveBeenCalledWith('USD', CURRENCIES);
    const rows = await stored.find().lean();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      base: 'USD',
      rateDate: '2026-11-10',
      rates: RATES,
      fetchedAt: DAY_1,
    });
  });

  it('fetches once per day: later requests that day read the stored rates', async () => {
    await service.getRates();
    now = new Date('2026-11-10T20:00:00.000Z');
    const later = await service.getRates();

    expect(later?.rateDate).toBe('2026-11-10');
    expect(client.fetchLatest).toHaveBeenCalledTimes(1);
  });

  it('fetches again on the next day and keeps both days', async () => {
    await service.getRates();
    now = DAY_2;
    const next = await service.getRates();

    expect(next?.rateDate).toBe('2026-11-11');
    expect(client.fetchLatest).toHaveBeenCalledTimes(2);
    expect(await stored.countDocuments()).toBe(2);
  });

  it('uses the Cairo date, not the UTC date', async () => {
    // 22:30 UTC on the 10th is 00:30 on the 11th in Cairo.
    now = new Date('2026-11-10T22:30:00.000Z');

    const snapshot = await service.getRates();

    expect(snapshot?.rateDate).toBe('2026-11-11');
  });

  it('shares one fetch between requests that arrive at the same moment', async () => {
    const snapshots = await Promise.all([
      service.getRates(),
      service.getRates(),
      service.getRates(),
    ]);

    expect(client.fetchLatest).toHaveBeenCalledTimes(1);
    expect(snapshots.every((s) => s?.rateDate === '2026-11-10')).toBe(true);
    expect(await stored.countDocuments()).toBe(1);
  });

  describe('when the API is unavailable', () => {
    beforeEach(() => {
      client.fetchLatest.mockRejectedValue(
        new Error('FXRatesAPI answered HTTP 500'),
      );
    });

    it('uses the last cached rates, with their own older date', async () => {
      await storeRates('2026-11-07', { EGP: 30, EUR: 1, USD: 1 });
      await storeRates('2026-11-08');

      const snapshot = await service.getRates();

      expect(snapshot).toEqual({
        base: 'USD',
        rateDate: '2026-11-08',
        rates: OLD_RATES,
      });
    });

    it('returns null when nothing is cached, and stores nothing', async () => {
      await expect(service.getRates()).resolves.toBeNull();
      expect(await stored.countDocuments()).toBe(0);
    });

    it('does not call the API again for 10 minutes, then tries again', async () => {
      await storeRates('2026-11-08');

      await service.getRates();
      now = new Date(DAY_1.getTime() + FX_RETRY_AFTER_MS - 1000);
      const waiting = await service.getRates();

      expect(client.fetchLatest).toHaveBeenCalledTimes(1);
      expect(waiting?.rateDate).toBe('2026-11-08');

      client.fetchLatest.mockResolvedValue({ rates: RATES });
      now = new Date(DAY_1.getTime() + FX_RETRY_AFTER_MS);
      const retried = await service.getRates();

      expect(client.fetchLatest).toHaveBeenCalledTimes(2);
      expect(retried).toEqual({
        base: 'USD',
        rateDate: '2026-11-10',
        rates: RATES,
      });
    });

    it('fetches normally again after a later success', async () => {
      await service.getRates(); // fails, starts the wait
      client.fetchLatest.mockResolvedValue({ rates: RATES });
      now = new Date(DAY_1.getTime() + FX_RETRY_AFTER_MS);
      await service.getRates(); // succeeds and clears the wait

      now = DAY_2;
      await service.getRates();

      expect(client.fetchLatest).toHaveBeenCalledTimes(3);
    });
  });
});
