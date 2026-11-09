import { connect, Connection, Model, Types } from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Room, RoomSchema } from './room.schema';

// A real database, because the room-name rule depends on a unique index with a
// case-insensitive collation.
describe('Room schema', () => {
  let mongo: MongoMemoryServer;
  let connection: Connection;
  let rooms: Model<Room>;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    connection = (await connect(mongo.getUri())).connection;
    rooms = connection.model(Room.name, RoomSchema);
    await rooms.init();
  }, 120_000);

  afterAll(async () => {
    await connection.close();
    await mongo.stop();
  });

  beforeEach(() => rooms.deleteMany({}));

  const hotelA = new Types.ObjectId();
  const hotelB = new Types.ObjectId();
  const createRoom = (fields: Partial<Room> = {}) =>
    rooms.create({
      hotelId: hotelA,
      name: '101',
      type: 'Double',
      beds: 2,
      maxOccupancy: 2,
      pricePerNight: 12000,
      ...fields,
    });

  it('defaults to active with no bookable ranges and no blocks', async () => {
    const room = await createRoom();

    expect(room.isActive).toBe(true);
    expect(room.availability).toHaveLength(0);
    expect(room.blocks).toHaveLength(0);
  });

  describe('HTL-03 room name', () => {
    it('rejects the same name twice in one hotel', async () => {
      await createRoom({ name: 'Sea Suite' });

      await expect(createRoom({ name: 'Sea Suite' })).rejects.toMatchObject({
        code: 11000,
      });
    });

    it('ignores case when comparing names', async () => {
      await createRoom({ name: 'Sea Suite' });

      await expect(createRoom({ name: 'SEA suite' })).rejects.toMatchObject({
        code: 11000,
      });
    });

    it('trims the name before comparing', async () => {
      await createRoom({ name: '101' });

      await expect(createRoom({ name: '  101 ' })).rejects.toMatchObject({
        code: 11000,
      });
    });

    it('allows the same name in another hotel', async () => {
      await createRoom({ name: '101', hotelId: hotelA });

      await expect(
        createRoom({ name: '101', hotelId: hotelB }),
      ).resolves.toBeDefined();
    });
  });

  describe('HTL-03 numbers', () => {
    it.each([
      ['beds', 0],
      ['beds', 1.5],
      ['maxOccupancy', 0],
      ['maxOccupancy', 2.5],
      ['pricePerNight', 0],
      ['pricePerNight', -100],
      ['pricePerNight', 99.5],
    ])('rejects %s = %s', async (field, value) => {
      await expect(createRoom({ [field]: value })).rejects.toThrow(
        new RegExp(field),
      );
    });

    it('accepts the smallest valid values', async () => {
      await expect(
        createRoom({ beds: 1, maxOccupancy: 1, pricePerNight: 1 }),
      ).resolves.toBeDefined();
    });
  });

  describe('date ranges', () => {
    it('stores ranges as YYYY-MM-DD with their own ids', async () => {
      const room = await createRoom({
        availability: [{ startDate: '2026-12-01', endDate: '2026-12-10' }],
      });

      expect(room.availability[0]).toMatchObject({
        startDate: '2026-12-01',
        endDate: '2026-12-10',
      });
      expect(
        (room.availability[0] as unknown as { id: string }).id,
      ).toBeDefined();
    });

    it.each([
      ['2026-12-10', '2026-12-01'],
      ['2026-12-01', '2026-12-01'],
    ])('rejects a range from %s to %s', async (startDate, endDate) => {
      await expect(
        createRoom({ blocks: [{ startDate, endDate }] }),
      ).rejects.toThrow(/endDate must be after startDate/);
    });

    it.each(['2026-1-01', '2026-13-01', '01-12-2026', '2026-12-01T00:00'])(
      'rejects the date %s',
      async (startDate) => {
        await expect(
          createRoom({
            availability: [{ startDate, endDate: '2027-01-01' }],
          }),
        ).rejects.toThrow(/startDate/);
      },
    );
  });
});
