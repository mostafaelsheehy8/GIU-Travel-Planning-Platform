import {
  getConnectionToken,
  getModelToken,
  MongooseModule,
} from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
import { AirlinesService } from './airlines.service';
import { FlightsModule } from './flights.module';
import { FlightBookingsService } from '../flight-bookings/flight-bookings.service';
import { FlightsIntegrationTestModule } from '../../test/flights/integration-test.module';
import { Airline } from './schemas/airline.schema';

// A real database, because setActive depends on how MongoDB counts matches and
// the code rule depends on a real unique index.
describe('AirlinesService', () => {
  let mongo: MongoMemoryServer;
  let moduleRef: TestingModule;
  let service: AirlinesService;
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
      .overrideProvider(FlightBookingsService)
      .useValue({})
      .compile();
    service = moduleRef.get(AirlinesService);
    airlines = moduleRef.get(getModelToken(Airline.name));
    await airlines.init();
  }, 120_000);

  afterAll(async () => {
    await moduleRef.get<Connection>(getConnectionToken()).close();
    await moduleRef.close();
    await mongo.stop();
  });

  beforeEach(() => airlines.deleteMany({}));

  const createAirline = (fields: Partial<Airline> = {}) =>
    airlines.create({ name: 'EgyptAir', code: 'MS', ...fields });

  describe('findById', () => {
    it('returns the airline including isActive', async () => {
      const { id } = await createAirline();

      const found = await service.findById(id);

      expect(found?.id).toBe(id);
      expect(found?.name).toBe('EgyptAir');
      expect(found?.isActive).toBe(true);
    });

    it('returns a deactivated airline, so callers can see isActive is false', async () => {
      const { id } = await createAirline({ isActive: false });

      expect((await service.findById(id))?.isActive).toBe(false);
    });

    it('returns null for an unknown id', async () => {
      const unknown = new Types.ObjectId().toString();

      await expect(service.findById(unknown)).resolves.toBeNull();
    });

    it('returns null instead of throwing for a malformed id', async () => {
      await expect(service.findById('not-an-id')).resolves.toBeNull();
    });
  });

  describe('setActive', () => {
    it("returns 'changed' when deactivating an active airline", async () => {
      const { id } = await createAirline();

      await expect(service.setActive(id, false)).resolves.toBe('changed');
      expect((await airlines.findById(id))?.isActive).toBe(false);
    });

    it("returns 'changed' when reactivating a deactivated airline", async () => {
      const { id } = await createAirline({ isActive: false });

      await expect(service.setActive(id, true)).resolves.toBe('changed');
      expect((await airlines.findById(id))?.isActive).toBe(true);
    });

    it.each([true, false])(
      "returns 'unchanged' when isActive is already %s",
      async (isActive) => {
        const { id } = await createAirline({ isActive });

        await expect(service.setActive(id, isActive)).resolves.toBe(
          'unchanged',
        );
        expect((await airlines.findById(id))?.isActive).toBe(isActive);
      },
    );

    it("does not touch updatedAt when the result is 'unchanged'", async () => {
      const created = await createAirline();

      await service.setActive(created.id, true);

      const after = await airlines.findById(created.id);
      expect(after?.updatedAt).toEqual(created.updatedAt);
    });

    it("returns 'not_found' for an unknown id", async () => {
      const unknown = new Types.ObjectId().toString();

      await expect(service.setActive(unknown, false)).resolves.toBe(
        'not_found',
      );
    });

    it("returns 'not_found' instead of throwing for a malformed id", async () => {
      await expect(service.setActive('not-an-id', false)).resolves.toBe(
        'not_found',
      );
    });

    it('changes only the requested airline', async () => {
      const target = await createAirline();
      const other = await createAirline({ name: 'Emirates', code: 'EK' });

      await service.setActive(target.id, false);

      expect((await airlines.findById(other.id))?.isActive).toBe(true);
    });
  });

  describe('Airline schema', () => {
    it('defaults to active, with no baggage policy and no tiers', async () => {
      const airline = await createAirline();

      expect(airline.isActive).toBe(true);
      expect(airline.baggagePolicy).toBeUndefined();
      expect(airline.cancellationTiers).toHaveLength(0);
    });

    it.each(['MS', 'MSR', 'A1', '9W'])('accepts the code %s', async (code) => {
      await expect(createAirline({ code })).resolves.toBeDefined();
    });

    it.each(['M', 'MSRX', 'ms', 'M-'])('rejects the code %s', async (code) => {
      await expect(createAirline({ code })).rejects.toThrow(/code/);
    });

    it('rejects a duplicate code through the unique index', async () => {
      await createAirline();

      await expect(createAirline({ name: 'Other' })).rejects.toMatchObject({
        code: 11000,
      });
    });

    it('requires a name', async () => {
      await expect(createAirline({ name: undefined })).rejects.toThrow(/name/);
    });

    it('stores valid policies', async () => {
      const airline = await createAirline({
        baggagePolicy: { extraBagPrice: 2500, maxExtraBagsPerPassenger: 0 },
        cancellationTiers: [{ daysBeforeDeparture: 0, refundPercent: 100 }],
      });

      expect(airline.baggagePolicy?.maxExtraBagsPerPassenger).toBe(0);
      expect(airline.cancellationTiers[0].refundPercent).toBe(100);
    });

    it.each([0, -1, 10.5])(
      'rejects an extra-bag price of %s',
      async (price) => {
        await expect(
          createAirline({
            baggagePolicy: {
              extraBagPrice: price,
              maxExtraBagsPerPassenger: 1,
            },
          }),
        ).rejects.toThrow(/extraBagPrice/);
      },
    );

    it.each([-1, 1.5])(
      'rejects a maximum of %s extra bags',
      async (maximum) => {
        await expect(
          createAirline({
            baggagePolicy: {
              extraBagPrice: 100,
              maxExtraBagsPerPassenger: maximum,
            },
          }),
        ).rejects.toThrow(/maxExtraBagsPerPassenger/);
      },
    );

    it.each([-1, 101])('rejects a refund of %s percent', async (percent) => {
      await expect(
        createAirline({
          cancellationTiers: [
            { daysBeforeDeparture: 1, refundPercent: percent },
          ],
        }),
      ).rejects.toThrow(/refundPercent/);
    });

    it.each([-1, 1.5])('rejects a threshold of %s days', async (days) => {
      await expect(
        createAirline({
          cancellationTiers: [{ daysBeforeDeparture: days, refundPercent: 50 }],
        }),
      ).rejects.toThrow(/daysBeforeDeparture/);
    });
  });
});
