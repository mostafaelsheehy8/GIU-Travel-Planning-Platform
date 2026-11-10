import { Logger } from '@nestjs/common';
import {
  getConnectionToken,
  getModelToken,
  MongooseModule,
} from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Model, Types } from 'mongoose';
import { AuthenticatedUser } from '../auth/decorators';
import { SavedImage, UploadedImageFile } from '../uploads/uploads.constants';
import { UploadsService } from '../uploads/uploads.service';
import { ProviderType, Role } from '../users/user.enums';
import { HotelPhotosService } from './hotel-photos.service';
import { CITY_LOOKUP } from './hotels.ports';
import { HotelsService } from './hotels.service';
import { Hotel, HotelSchema } from './schemas/hotel.schema';

/** The upload service's result for n files; the files themselves are not used. */
const savedImages = (n: number): SavedImage[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `img-${i}`,
    url: `/uploads/hotels/${new Types.ObjectId().toString()}-${i}.jpg`,
    contentType: 'image/jpeg',
    size: 10,
  }));
const files = (n: number) =>
  Array.from({ length: n }, () => ({}) as UploadedImageFile);

// A real database, because the 5-photo limit relies on one conditional update.
describe('HotelPhotosService (HTL-01, GEN-08)', () => {
  let mongo: MongoMemoryServer;
  let moduleRef: TestingModule;
  let service: HotelPhotosService;
  let hotels: Model<Hotel>;
  const uploads = { saveImages: jest.fn(), remove: jest.fn() };
  let hotelId: string;
  let moderator: AuthenticatedUser;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(mongo.getUri()),
        MongooseModule.forFeature([{ name: Hotel.name, schema: HotelSchema }]),
      ],
      providers: [
        HotelPhotosService,
        HotelsService,
        { provide: CITY_LOOKUP, useValue: { findCity: jest.fn() } },
        { provide: UploadsService, useValue: uploads },
      ],
    }).compile();
    service = moduleRef.get(HotelPhotosService);
    hotels = moduleRef.get(getModelToken(Hotel.name));
    await hotels.init();
  }, 120_000);

  afterAll(async () => {
    await moduleRef.get<Connection>(getConnectionToken()).close();
    await moduleRef.close();
    await mongo.stop();
  });

  beforeEach(async () => {
    await hotels.deleteMany({});
    uploads.saveImages.mockReset();
    uploads.remove.mockReset();
    uploads.saveImages.mockImplementation(async (sent: unknown[]) =>
      savedImages(sent.length),
    );
    const hotel = await hotels.create({
      name: 'Nile View',
      address: '1 Corniche St',
      cityId: 'cairo',
      countryCode: 'EG',
      starClass: 4,
    });
    hotelId = hotel.id;
    moderator = {
      id: new Types.ObjectId().toString(),
      role: Role.HOTEL_MODERATOR,
      assignedProvider: { type: ProviderType.HOTEL, id: hotelId },
    } as AuthenticatedUser;
  });

  const photoCount = async () =>
    (await hotels.findById(hotelId).orFail()).photos.length;

  describe('add', () => {
    it('stores the URLs and passes the current photo count to the upload service', async () => {
      await service.add(moderator, hotelId, files(2));
      const hotel = await service.add(moderator, hotelId, files(3));

      expect(hotel.photos).toHaveLength(5);
      expect(uploads.saveImages).toHaveBeenLastCalledWith(expect.any(Array), {
        kind: 'hotel',
        existingCount: 2,
      });
    });

    it('checks the hotel before saving any file', async () => {
      const other = {
        ...moderator,
        assignedProvider: {
          type: ProviderType.HOTEL,
          id: new Types.ObjectId().toString(),
        },
      } as AuthenticatedUser;

      await expect(service.add(other, hotelId, files(1))).rejects.toMatchObject(
        { status: 403 },
      );
      await expect(
        service.add(moderator, new Types.ObjectId().toString(), files(1)),
      ).rejects.toMatchObject({ status: 404 });
      expect(uploads.saveImages).not.toHaveBeenCalled();
    });

    it('never goes past 5 photos when another upload lands first, and deletes the saved files', async () => {
      await service.add(moderator, hotelId, files(3));
      // Another upload of 2 photos finishes while these 2 files are being saved.
      const ours = savedImages(2);
      uploads.saveImages.mockImplementationOnce(async () => {
        await hotels.updateOne(
          { _id: hotelId },
          { $push: { photos: { $each: [{ url: 'a' }, { url: 'b' }] } } },
        );
        return ours;
      });

      await expect(
        service.add(moderator, hotelId, files(2)),
      ).rejects.toMatchObject({
        status: 400,
        message: 'At most 5 images are allowed; 5 already attached',
      });
      expect(await photoCount()).toBe(5);
      expect(uploads.remove).toHaveBeenCalledWith(ours.map((i) => i.url));
    });
  });

  describe('remove', () => {
    it('removes the photo from the hotel, then deletes its file', async () => {
      const hotel = await service.add(moderator, hotelId, files(2));
      const [first, second] = hotel.photos as unknown as {
        id: string;
        url: string;
      }[];

      await service.remove(moderator, hotelId, first.id);

      const after = await hotels.findById(hotelId).orFail();
      expect(after.photos.map((p) => p.url)).toEqual([second.url]);
      expect(uploads.remove).toHaveBeenCalledWith(first.url);
    });

    it('returns 404 for a photo that is not on this hotel', async () => {
      await service.add(moderator, hotelId, files(1));

      await expect(
        service.remove(moderator, hotelId, new Types.ObjectId().toString()),
      ).rejects.toMatchObject({ status: 404 });
      expect(await photoCount()).toBe(1);
      expect(uploads.remove).not.toHaveBeenCalled();
    });

    it('still removes the photo when its file cannot be deleted', async () => {
      const hotel = await service.add(moderator, hotelId, files(1));
      const photoId = (hotel.photos[0] as unknown as { id: string }).id;
      uploads.remove.mockRejectedValueOnce(new Error('disk error'));
      const log = jest
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);

      await expect(
        service.remove(moderator, hotelId, photoId),
      ).resolves.toBeUndefined();
      expect(await photoCount()).toBe(0);
      expect(log).toHaveBeenCalledWith(expect.stringContaining('disk error'));
      log.mockRestore();
    });

    it('refuses another hotel moderator', async () => {
      const hotel = await service.add(moderator, hotelId, files(1));
      const photoId = (hotel.photos[0] as unknown as { id: string }).id;
      const other = {
        ...moderator,
        assignedProvider: {
          type: ProviderType.HOTEL,
          id: new Types.ObjectId().toString(),
        },
      } as AuthenticatedUser;

      await expect(
        service.remove(other, hotelId, photoId),
      ).rejects.toMatchObject({ status: 403 });
      expect(await photoCount()).toBe(1);
    });
  });
});
