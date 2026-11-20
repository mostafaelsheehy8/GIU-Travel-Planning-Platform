import {
  getConnectionToken,
  getModelToken,
  MongooseModule,
} from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
import { PLATFORM_CURRENCY } from '../common/currency';
import { ItineraryBookingsService } from './itinerary-bookings.service';
import { newReservationReference } from './rules/reference';
import {
  HotelReservation,
  HotelReservationSchema,
} from './schemas/hotel-reservation.schema';

describe('ItineraryBookingsService (HOTEL_BOOKINGS_FOR_ITINERARY, ITN-27)', () => {
  let mongo: MongoMemoryServer;
  let moduleRef: TestingModule;
  let service: ItineraryBookingsService;
  let reservations: Model<HotelReservation>;

  const userId = new Types.ObjectId().toHexString();
  const otherUserId = new Types.ObjectId().toHexString();
  const hotelId = new Types.ObjectId();

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(mongo.getUri()),
        MongooseModule.forFeature([
          { name: HotelReservation.name, schema: HotelReservationSchema },
        ]),
      ],
      providers: [ItineraryBookingsService],
    }).compile();
    service = moduleRef.get(ItineraryBookingsService);
    reservations = moduleRef.get(getModelToken(HotelReservation.name));
  }, 120_000);

  afterAll(async () => {
    await moduleRef.get<Connection>(getConnectionToken()).close();
    await moduleRef.close();
    await mongo.stop();
  });

  beforeEach(() => reservations.deleteMany({}));

  const reserve = async (overrides: Record<string, unknown> = {}) =>
    (
      await reservations.create({
        userId: new Types.ObjectId(userId),
        hotelId,
        hotelName: 'Nile View',
        checkIn: '2026-12-10',
        checkOut: '2026-12-13',
        status: 'Confirmed',
        reference: newReservationReference(),
        holdExpiresAt: new Date('2026-11-20T10:00:00Z'),
        rooms: [
          {
            roomId: new Types.ObjectId(),
            name: '101',
            type: 'Double',
            beds: 2,
            pricePerNight: 10000,
            adults: 2,
            childAges: [],
          },
        ],
        totalAmount: 30000,
        policy: {
          checkInTime: null,
          checkOutTime: null,
          cancellationTiers: [],
        },
        ...overrides,
      })
    ).toObject();

  it("returns the agreed fields of the user's own stay", async () => {
    const stay = await reserve();

    expect(await service.findLinkable(userId, stay._id.toString())).toEqual({
      id: stay._id.toString(),
      reference: stay.reference,
      hotelId: hotelId.toString(),
      hotelName: 'Nile View',
      checkIn: '2026-12-10',
      checkOut: '2026-12-13',
      totalAmount: 30000,
      currency: PLATFORM_CURRENCY,
      status: 'Confirmed',
    });
  });

  it.each(['Completed', 'Cancelled', 'Expired', 'Pending Payment'])(
    'returns a %s stay too, with its status (Member 7 checks it)',
    async (status) => {
      const stay = await reserve({
        status,
        reference:
          status === 'Pending Payment' || status === 'Expired'
            ? null
            : newReservationReference(),
      });

      expect(
        await service.findLinkable(userId, stay._id.toString()),
      ).toMatchObject({ status });
    },
  );

  it('shows a linked stay as Cancelled once it is cancelled', async () => {
    const stay = await reserve();
    await reservations.updateOne({ _id: stay._id }, { status: 'Cancelled' });

    expect(
      (await service.findLinkable(userId, stay._id.toString()))?.status,
    ).toBe('Cancelled');
  });

  it("is null for another user's, an unknown or an invalid id", async () => {
    const stay = await reserve();

    expect(
      await service.findLinkable(otherUserId, stay._id.toString()),
    ).toBeNull();
    expect(
      await service.findLinkable(userId, new Types.ObjectId().toHexString()),
    ).toBeNull();
    expect(await service.findLinkable(userId, 'not-an-id')).toBeNull();
    expect(
      await service.findLinkable('not-a-user', stay._id.toString()),
    ).toBeNull();
  });

  it("findLinkableMany: only the user's own, each once, in one query", async () => {
    const a = await reserve();
    const b = await reserve({ status: 'Completed' });
    const theirs = await reserve({ userId: new Types.ObjectId(otherUserId) });
    const find = jest.spyOn(reservations, 'find');

    const stays = await service.findLinkableMany(userId, [
      a._id.toString(),
      b._id.toString(),
      a._id.toString(),
      theirs._id.toString(),
      new Types.ObjectId().toHexString(),
      'not-an-id',
    ]);

    expect(stays.map((s) => s.id).sort()).toEqual(
      [a._id.toString(), b._id.toString()].sort(),
    );
    expect(find).toHaveBeenCalledTimes(1);
    find.mockRestore();
  });

  it('findLinkableMany: an empty list without a query', async () => {
    const find = jest.spyOn(reservations, 'find');

    expect(await service.findLinkableMany(userId, [])).toEqual([]);
    expect(await service.findLinkableMany(userId, ['bad'])).toEqual([]);
    expect(find).not.toHaveBeenCalled();
    find.mockRestore();
  });
});
