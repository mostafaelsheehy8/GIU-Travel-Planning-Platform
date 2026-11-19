import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import { AuthenticatedUser } from '../auth/decorators';
import {
  CURRENCY_CATALOG,
  CurrencyCatalog,
} from '../integration/integration.ports';
import { UploadedImageFile } from '../uploads/uploads.constants';
import { UploadsService } from '../uploads/uploads.service';
import { deleteImageFiles } from './activity-images';
import { ActivityView, toActivityView } from './activity.views';
import { CreateActivityDto, UpdateActivityDto } from './dto/activity.dto';
import { MoneyDto } from './dto/money.dto';
import { ItinerariesService } from './itineraries.service';
import { fieldError } from './itinerary-errors';
import { Activity, MAX_ACTIVITY_IMAGES } from './schemas/activity.schema';

/**
 * ITN-10 activities of an itinerary day, and their images (ITN-12). Only the
 * itinerary's owner may add, edit or delete them; ItinerariesService makes
 * that check. Every change also counts as an update of the itinerary (ITN-03
 * lists most recently updated first).
 */
@Injectable()
export class ActivitiesService {
  private readonly logger = new Logger(ActivitiesService.name);

  constructor(
    @InjectModel(Activity.name) private readonly activities: Model<Activity>,
    private readonly itineraries: ItinerariesService,
    @Inject(CURRENCY_CATALOG) private readonly currencies: CurrencyCatalog,
    private readonly uploads: UploadsService,
  ) {}

  async create(
    user: AuthenticatedUser,
    itineraryId: string,
    dayId: string,
    dto: CreateActivityDto,
  ): Promise<ActivityView> {
    await this.itineraries.assertOwnedDay(user, itineraryId, dayId);
    await this.requireSupportedCurrency(dto.cost);

    const activity = await this.activities.create({
      itineraryId,
      dayId,
      name: dto.name,
      description: dto.description,
      ...(dto.time && { time: dto.time }),
      ...(dto.cost && { cost: dto.cost }),
    });
    await this.itineraries.touch(itineraryId);
    return toActivityView(activity.toObject());
  }

  /** Changes only the fields sent; a null time or cost removes it. */
  async update(
    user: AuthenticatedUser,
    id: string,
    dto: UpdateActivityDto,
  ): Promise<ActivityView> {
    const activity = await this.findOwnedOrThrow(user, id);
    await this.requireSupportedCurrency(dto.cost);

    if (dto.name !== undefined) activity.name = dto.name;
    if (dto.description !== undefined) activity.description = dto.description;
    if (dto.time !== undefined) activity.time = dto.time ?? undefined;
    if (dto.cost !== undefined) activity.cost = dto.cost ?? undefined;
    await activity.save();
    await this.itineraries.touch(String(activity.itineraryId));
    return toActivityView(activity.toObject());
  }

  /** Deletes the activity, then its image files (ITN-12, team decision). */
  async remove(user: AuthenticatedUser, id: string): Promise<void> {
    const activity = await this.findOwnedOrThrow(user, id);
    await activity.deleteOne();
    await deleteImageFiles(
      this.uploads,
      this.logger,
      activity.images.map((image) => image.url),
      `Activity ${id} was deleted`,
    );
    await this.itineraries.touch(String(activity.itineraryId));
  }

  // ---------------------------------------------------------------------------
  // Images (ITN-12, GEN-08). Member 6's UploadsService checks and stores the
  // files; the activity document is the source of truth for which images an
  // activity has.
  // ---------------------------------------------------------------------------

  /**
   * Saves the files, then adds them in one conditional update that only
   * matches while the activity has room for all of them, so two uploads at
   * the same moment can never go past 5 images. If it does not match, the
   * saved files are deleted again. Nothing is kept if any file is rejected.
   */
  async addImages(
    user: AuthenticatedUser,
    id: string,
    files: UploadedImageFile[] | undefined,
  ): Promise<ActivityView> {
    const activity = await this.findOwnedOrThrow(user, id);
    // 400 (none, or too many), 413 (over 5 MB), 415 (not really JPG or PNG).
    const saved = await this.uploads.saveImages(files, {
      kind: 'activity',
      existingCount: activity.images.length,
    });

    // images.<k> missing means the activity has at most k images.
    const updated = await this.activities.findOneAndUpdate(
      {
        _id: id,
        [`images.${MAX_ACTIVITY_IMAGES - saved.length}`]: { $exists: false },
      },
      { $push: { images: { $each: saved } } },
      { new: true },
    );
    if (!updated) {
      await deleteImageFiles(
        this.uploads,
        this.logger,
        saved.map((image) => image.url),
        `An upload to activity ${id} was rejected`,
      );
      const current = await this.activities.findById(id);
      if (!current) throw new NotFoundException('Activity not found');
      throw new BadRequestException(
        `At most ${MAX_ACTIVITY_IMAGES} images are allowed; ${current.images.length} already attached`,
      );
    }
    await this.itineraries.touch(String(updated.itineraryId));
    return toActivityView(updated.toObject());
  }

  /**
   * Removes the image from the activity first, then deletes its file. If the
   * file cannot be deleted the request still succeeds and the error is logged
   * (team decision): only an unused file is left.
   */
  async removeImage(
    user: AuthenticatedUser,
    id: string,
    imageId: string,
  ): Promise<void> {
    await this.findOwnedOrThrow(user, id);

    // Returns the activity as it was before the image was pulled out.
    const before = await this.activities.findOneAndUpdate(
      { _id: id, 'images.id': imageId },
      { $pull: { images: { id: imageId } } },
    );
    const image = before?.images.find((item) => item.id === imageId);
    if (!before || !image) {
      throw new NotFoundException('Image not found on this activity');
    }

    await deleteImageFiles(
      this.uploads,
      this.logger,
      [image.url],
      `Image ${imageId} was removed from activity ${id}`,
    );
    await this.itineraries.touch(String(before.itineraryId));
  }

  /** 404 if the activity is missing, 403 if its itinerary is someone else's. */
  private async findOwnedOrThrow(user: AuthenticatedUser, id: string) {
    const activity = isValidObjectId(id)
      ? await this.activities.findById(id)
      : null;
    if (!activity) throw new NotFoundException('Activity not found');
    await this.itineraries.assertOwned(user, String(activity.itineraryId));
    return activity;
  }

  /** Team decision: a cost's currency must be in the supported list (GEN-12). */
  private async requireSupportedCurrency(
    cost: MoneyDto | null | undefined,
  ): Promise<void> {
    if (!cost || (await this.currencies.isSupported(cost.currency))) return;
    throw fieldError(
      'cost.currency',
      `cost.currency must be a supported currency; unsupported: ${cost.currency}`,
    );
  }
}
