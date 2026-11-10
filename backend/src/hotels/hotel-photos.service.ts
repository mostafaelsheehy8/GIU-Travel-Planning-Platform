import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AuthenticatedUser } from '../auth/decorators';
import { UploadedImageFile } from '../uploads/uploads.constants';
import { UploadsService } from '../uploads/uploads.service';
import { HotelsService } from './hotels.service';
import { Hotel, HotelDocument, MAX_HOTEL_PHOTOS } from './schemas/hotel.schema';

/**
 * HTL-01, GEN-08: the hotel moderator adds and removes photos. Member 6's
 * UploadsService checks and stores the files; the hotel document is the
 * source of truth for which photos a hotel has. Kept apart from HotelsService
 * because Members 1, 5 and 7 build HotelsService in their own tests.
 */
@Injectable()
export class HotelPhotosService {
  private readonly logger = new Logger(HotelPhotosService.name);

  constructor(
    @InjectModel(Hotel.name) private readonly hotels: Model<Hotel>,
    private readonly hotelsService: HotelsService,
    private readonly uploads: UploadsService,
  ) {}

  /**
   * Saves the files, then adds them in one conditional update that only
   * matches while the hotel has room for all of them, so two uploads at the
   * same time can never go past 5 photos. If it does not match, the saved
   * files are deleted again.
   */
  async add(
    user: AuthenticatedUser,
    hotelId: string,
    files: UploadedImageFile[] | undefined,
  ): Promise<HotelDocument> {
    const hotel = await this.hotelsService.findOwnedOrThrow(user, hotelId);
    // 400 (none or too many), 415 (not really JPG/PNG); nothing written then.
    const saved = await this.uploads.saveImages(files, {
      kind: 'hotel',
      existingCount: hotel.photos.length,
    });
    const urls = saved.map((image) => image.url);

    // photos.<k> missing means the hotel has at most k photos.
    const updated = await this.hotels.findOneAndUpdate(
      {
        _id: hotelId,
        [`photos.${MAX_HOTEL_PHOTOS - saved.length}`]: { $exists: false },
      },
      { $push: { photos: { $each: urls.map((url) => ({ url })) } } },
      { new: true },
    );
    if (updated) return updated;

    await this.uploads.remove(urls);
    const current = await this.hotels.findById(hotelId);
    if (!current) throw new NotFoundException('Hotel not found');
    throw new BadRequestException(
      `At most ${MAX_HOTEL_PHOTOS} images are allowed; ${current.photos.length} already attached`,
    );
  }

  /**
   * Removes the photo from the hotel first, then deletes the file. If the
   * file cannot be deleted the photo is still gone from the hotel; the error
   * is logged rather than returned, since only an unused file is left.
   */
  async remove(
    user: AuthenticatedUser,
    hotelId: string,
    photoId: string,
  ): Promise<void> {
    await this.hotelsService.findOwnedOrThrow(user, hotelId);

    const before = await this.hotels.findOneAndUpdate(
      { _id: hotelId, 'photos._id': photoId },
      { $pull: { photos: { _id: photoId } } },
    );
    const photo = before?.photos.find(
      (p) => String((p as typeof p & { _id: unknown })._id) === photoId,
    );
    if (!photo) throw new NotFoundException('Photo not found on this hotel');

    try {
      await this.uploads.remove(photo.url);
    } catch (error) {
      this.logger.error(
        `Photo ${photoId} removed from hotel ${hotelId}, but its file could not be deleted: ${String(error)}`,
      );
    }
  }
}
