import {
  getConnectionToken,
  getModelToken,
  MongooseModule,
} from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
import { AuthenticatedUser } from '../auth/decorators';
import { HotelsService } from '../hotels/hotels.service';
import { Role } from '../users/user.enums';
import { FAVOURITE_ITINERARIES } from './favourites.ports';
import { FavouritesService } from './favourites.service';
import {
  Favourite,
  FavouriteSchema,
  FavouriteType,
} from './schemas/favourite.schema';

// A real database, because "save twice" relies on the unique index.
describe('FavouritesService (BON-02)', () => {
  let mongo: MongoMemoryServer;
  let moduleRef: TestingModule;
  let service: FavouritesService;
  let favourites: Model<Favourite>;
  const hotels = { findById: jest.fn() };
  const user = {
    id: new Types.ObjectId().toString(),
    role: Role.USER,
  } as AuthenticatedUser;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(mongo.getUri()),
        MongooseModule.forFeature([
          { name: Favourite.name, schema: FavouriteSchema },
        ]),
      ],
      providers: [
        FavouritesService,
        { provide: HotelsService, useValue: hotels },
        {
          provide: FAVOURITE_ITINERARIES,
          useValue: { isPublic: jest.fn(), findPublicSummaries: jest.fn() },
        },
      ],
    }).compile();
    service = moduleRef.get(FavouritesService);
    favourites = moduleRef.get(getModelToken(Favourite.name));
    await favourites.init();
  }, 120_000);

  afterAll(async () => {
    await moduleRef.get<Connection>(getConnectionToken()).close();
    await moduleRef.close();
    await mongo.stop();
  });

  beforeEach(async () => {
    await favourites.deleteMany({});
    hotels.findById.mockResolvedValue({ isActive: true });
  });

  it('stores one favourite when the same hotel is saved several times at once', async () => {
    const hotelId = new Types.ObjectId().toString();

    await Promise.all(
      Array.from({ length: 5 }, () =>
        service.save(user, FavouriteType.HOTELS, hotelId),
      ),
    );

    expect(await favourites.countDocuments()).toBe(1);
  });

  it('refuses a second document for the same item at the database', async () => {
    const doc = {
      userId: user.id,
      type: FavouriteType.HOTELS,
      targetId: new Types.ObjectId(),
    };
    await favourites.create(doc);

    await expect(favourites.create(doc)).rejects.toMatchObject({
      code: 11000,
    });
  });

  it('saves nothing for a deactivated hotel', async () => {
    hotels.findById.mockResolvedValue({ isActive: false });

    await expect(
      service.save(user, FavouriteType.HOTELS, new Types.ObjectId().toString()),
    ).rejects.toMatchObject({ status: 404 });
    expect(await favourites.countDocuments()).toBe(0);
  });
});
