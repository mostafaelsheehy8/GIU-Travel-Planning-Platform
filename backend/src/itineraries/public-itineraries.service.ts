import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import { AuthenticatedUser } from '../auth/decorators';
import { Page, pageOffset, PAGE_SIZE, toPage } from '../common/pagination';
import { UploadsService } from '../uploads/uploads.service';
import { toPublicAuthor } from '../users/public-author';
import { User } from '../users/schemas/user.schema';
import { AccountStatus, Role } from '../users/user.enums';
import { deleteImageFiles } from './activity-images';
import { BudgetsService } from './budgets.service';
import { SearchPublicItinerariesDto } from './dto/public.dto';
import { ItinerariesService, PUBLIC_VISIBLE } from './itineraries.service';
import { fieldError } from './itinerary-errors';
import {
  ItineraryDetail,
  PublicItineraryDetail,
  PublicItinerarySummary,
} from './itinerary.views';
import { escapeRegExp } from './place-names';
import { toPublicSummary } from './public-summary';
import { Activity, ActivityImage } from './schemas/activity.schema';
import { BudgetEntry } from './schemas/budget-entry.schema';
import {
  Itinerary,
  ItineraryDocument,
  ItineraryVisibility,
} from './schemas/itinerary.schema';
import { TransportCost } from './schemas/transport-cost.schema';

/** The owner fields that decide whether an itinerary can be shown. */
type OwnerStatus = { status: AccountStatus } | null;

/**
 * ITN-20, ITN-21, GEN-10, ACC-12: an itinerary anyone may see is PUBLIC, not
 * hidden by an admin, and owned by an account that exists and is not
 * DEACTIVATED. Suspended owners' itineraries stay visible (API-CONTRACTS.md).
 */
function isVisibleToPublic(
  itinerary: Pick<Itinerary, 'visibility' | 'isHidden'>,
  owner: OwnerStatus,
): boolean {
  return (
    itinerary.visibility === ItineraryVisibility.PUBLIC &&
    !itinerary.isHidden &&
    owner !== null &&
    owner.status !== AccountStatus.DEACTIVATED
  );
}

/**
 * ITN-21: what guests and other users can do with public itineraries: search
 * them, read one, and (registered users) clone one. Nothing here lets anyone
 * change an itinerary they do not own; every edit route is owner-only.
 */
@Injectable()
export class PublicItinerariesService {
  private readonly logger = new Logger(PublicItinerariesService.name);

  constructor(
    @InjectModel(Itinerary.name)
    private readonly itineraries: Model<Itinerary>,
    @InjectModel(Activity.name) private readonly activities: Model<Activity>,
    @InjectModel(BudgetEntry.name)
    private readonly budgetEntries: Model<BudgetEntry>,
    @InjectModel(TransportCost.name)
    private readonly transportCosts: Model<TransportCost>,
    @InjectModel(User.name) private readonly users: Model<User>,
    private readonly itinerariesService: ItinerariesService,
    private readonly budgets: BudgetsService,
    private readonly uploads: UploadsService,
  ) {}

  // ---------------------------------------------------------------------------
  // Search
  // ---------------------------------------------------------------------------

  /**
   * Public itineraries, most recently updated first, 10 per page. Every input
   * given must match (team decision):
   * - `q`: found in the title, or in the name of one of the itinerary's
   *   selected countries, or in the name of the city of one of its days;
   * - `minDays` / `maxDays`: the number of days;
   * - `countryCode`: one of the selected countries; `cityId`: a day's city.
   * Setting an itinerary PRIVATE removes it at once, because this always
   * reads the current visibility.
   */
  async search(
    query: SearchPublicItinerariesDto,
  ): Promise<Page<PublicItinerarySummary>> {
    const { minDays, maxDays } = query;
    if (minDays !== undefined && maxDays !== undefined && minDays > maxDays) {
      throw fieldError('minDays', 'minDays cannot be greater than maxDays');
    }

    const names = await this.itinerariesService.placeNames();
    const conditions: FilterQuery<Itinerary>[] = [];
    if (query.countryCode !== undefined) {
      conditions.push({ countryCodes: query.countryCode });
    }
    if (query.cityId !== undefined) {
      conditions.push({ 'days.cityId': query.cityId });
    }
    // days.<k> exists means the itinerary has more than k days.
    if (minDays !== undefined && minDays > 0) {
      conditions.push({ [`days.${minDays - 1}`]: { $exists: true } });
    }
    if (maxDays !== undefined) {
      conditions.push({ [`days.${maxDays}`]: { $exists: false } });
    }
    if (query.q) {
      conditions.push({
        $or: [
          { title: new RegExp(escapeRegExp(query.q), 'i') },
          { countryCodes: { $in: names.countryCodesMatching(query.q) } },
          { 'days.cityId': { $in: names.cityIdsMatching(query.q) } },
        ],
      });
    }

    // ACC-12: a deactivated user's public itineraries are hidden.
    const deactivated = await this.users
      .find({ status: AccountStatus.DEACTIVATED })
      .distinct('_id');
    const filter: FilterQuery<Itinerary> = {
      ...PUBLIC_VISIBLE,
      ownerId: { $nin: deactivated },
      ...(conditions.length > 0 && { $and: conditions }),
    };

    const [rows, total] = await Promise.all([
      this.itineraries
        .find(filter)
        .sort({ updatedAt: -1, _id: -1 })
        .skip(pageOffset(query.page))
        .limit(PAGE_SIZE)
        .lean(),
      this.itineraries.countDocuments(filter),
    ]);

    const owners = await this.users
      .find({ _id: { $in: rows.map((row) => row.ownerId) } }, 'name status')
      .lean();
    const ownerById = new Map(owners.map((o) => [String(o._id), o]));
    return toPage(
      rows.map((row) =>
        toPublicSummary(
          row,
          toPublicAuthor(ownerById.get(String(row.ownerId))),
          names,
        ),
      ),
      total,
      query.page,
    );
  }

  // ---------------------------------------------------------------------------
  // Read one
  // ---------------------------------------------------------------------------

  /**
   * A public itinerary, read-only, with its author, days, activities and
   * budget. 404 for anything the reader may not see, exactly as for an
   * itinerary that does not exist, so a private one is never revealed.
   */
  async view(
    reader: AuthenticatedUser | undefined,
    id: string,
    requestedCurrency?: string,
  ): Promise<PublicItineraryDetail> {
    const itinerary = await this.itineraries.findById(id);
    const owner = itinerary
      ? await this.users.findById(itinerary.ownerId, 'name status').lean()
      : null;
    if (!itinerary || !this.mayRead(reader, itinerary, owner)) {
      throw new NotFoundException('Itinerary not found');
    }

    const [detail, names, budget] = await Promise.all([
      this.itinerariesService.describe(itinerary),
      this.itinerariesService.placeNames(),
      this.budgets.summaryForReader(
        id,
        this.itinerariesService.scheduleOf(itinerary),
        reader,
        requestedCurrency,
      ),
    ]);
    return {
      ...detail,
      author: toPublicAuthor(owner),
      countries: names.countriesOf(detail.countryCodes),
      cities: names.citiesOfDays(detail.days),
      budget,
    };
  }

  /**
   * Anyone may read an itinerary that is visible to the public. One hidden by
   * an admin is still readable by its author and by admins (GEN-10). A private
   * one is not readable here by anyone; its owner uses GET /itineraries/:id.
   */
  private mayRead(
    reader: AuthenticatedUser | undefined,
    itinerary: ItineraryDocument,
    owner: OwnerStatus,
  ): boolean {
    if (isVisibleToPublic(itinerary, owner)) return true;
    const hiddenOnly = isVisibleToPublic(
      { visibility: itinerary.visibility, isHidden: false },
      owner,
    );
    return (
      hiddenOnly &&
      reader !== undefined &&
      (reader.id === String(itinerary.ownerId) || reader.role === Role.ADMIN)
    );
  }

  // ---------------------------------------------------------------------------
  // Clone
  // ---------------------------------------------------------------------------

  /**
   * Copies a public itinerary for the user: its title, countries, start date,
   * days, activities (with their images), budget entries and transport costs.
   * The copy is private, belongs to the user, credits the owner of the
   * itinerary that was cloned, and shares nothing with the original: every
   * row is new and every image is a new file (UploadsService.copy), so
   * changing or deleting either one never affects the other.
   *
   * Only an itinerary visible to the public can be cloned (team decision);
   * anything else is 404. If copying fails part-way, what was copied is
   * removed again, so no half-made itinerary is left.
   */
  async clone(user: AuthenticatedUser, id: string): Promise<ItineraryDetail> {
    const source = await this.itineraries.findById(id);
    const owner = source
      ? await this.users.findById(source.ownerId, 'status').lean()
      : null;
    if (!source || !isVisibleToPublic(source, owner)) {
      throw new NotFoundException('Itinerary not found');
    }

    // Each day gets a new id; its activities and budget follow it by this map.
    const sourceDays = source.toObject().days;
    const days = sourceDays.map((day) => ({
      _id: new Types.ObjectId(),
      cityId: day.cityId,
      ...(day.notes !== undefined && { notes: day.notes }),
    }));
    const newDayId = new Map(
      sourceDays.map((day, index) => [String(day._id), days[index]._id]),
    );

    const clone = await this.itineraries.create({
      ownerId: user.id,
      title: source.title,
      countryCodes: source.countryCodes,
      startDate: source.startDate,
      days,
      // Private and not hidden by the schema defaults.
      clonedFrom: { itineraryId: source._id, authorId: source.ownerId },
    });

    const copiedImageUrls: string[] = [];
    try {
      await this.copyChildren(source.id, clone.id, newDayId, copiedImageUrls);
    } catch (error) {
      // Files copied for activities that were never stored, then the rest.
      await deleteImageFiles(
        this.uploads,
        this.logger,
        copiedImageUrls,
        `Cloning itinerary ${source.id} failed`,
      );
      await this.itinerariesService.delete(clone.id);
      throw error;
    }
    return this.itinerariesService.describe(clone);
  }

  private async copyChildren(
    sourceId: string,
    cloneId: string,
    newDayId: Map<string, Types.ObjectId>,
    copiedImageUrls: string[],
  ): Promise<void> {
    // Oldest first, so the copies keep the order the originals were added in.
    const filter = { itineraryId: sourceId };
    const [activities, entries, transport] = await Promise.all([
      this.activities.find(filter).sort({ _id: 1 }).lean(),
      this.budgetEntries.find(filter).sort({ _id: 1 }).lean(),
      this.transportCosts.find(filter).sort({ _id: 1 }).lean(),
    ]);

    const activityCopies = [];
    for (const activity of activities) {
      const dayId = newDayId.get(String(activity.dayId));
      if (!dayId) continue; // its day no longer exists
      activityCopies.push({
        itineraryId: cloneId,
        dayId,
        name: activity.name,
        description: activity.description,
        ...(activity.time && { time: activity.time }),
        ...(activity.cost && {
          cost: {
            amount: activity.cost.amount,
            currency: activity.cost.currency,
          },
        }),
        images: await this.copyImages(
          activity.images ?? [],
          String(activity._id),
          copiedImageUrls,
        ),
      });
    }
    if (activityCopies.length > 0) {
      await this.activities.insertMany(activityCopies);
    }

    const entryCopies = entries.flatMap((entry) => {
      const dayId = newDayId.get(String(entry.dayId));
      return dayId
        ? [
            {
              itineraryId: cloneId,
              dayId,
              category: entry.category,
              amount: entry.amount,
              currency: entry.currency,
            },
          ]
        : [];
    });
    if (entryCopies.length > 0) {
      await this.budgetEntries.insertMany(entryCopies);
    }

    const transportCopies = transport.flatMap((cost) => {
      const dayId = newDayId.get(String(cost.dayId));
      return dayId
        ? [
            {
              itineraryId: cloneId,
              dayId,
              mode: cost.mode,
              fromCityId: cost.fromCityId,
              toCityId: cost.toCityId,
              amount: cost.amount,
              currency: cost.currency,
            },
          ]
        : [];
    });
    if (transportCopies.length > 0) {
      await this.transportCosts.insertMany(transportCopies);
    }
  }

  /**
   * A new file for each image, so the clone never shares a file with the
   * original. An image whose file is missing is left out of the clone and
   * logged (team decision); any other failure fails the clone.
   */
  private async copyImages(
    images: ActivityImage[],
    activityId: string,
    copiedImageUrls: string[],
  ): Promise<ActivityImage[]> {
    const copies: ActivityImage[] = [];
    for (const image of images) {
      try {
        const copy = await this.uploads.copy(image.url);
        copiedImageUrls.push(copy.url);
        copies.push({
          id: copy.id,
          url: copy.url,
          contentType: copy.contentType,
          size: copy.size,
        });
      } catch (error) {
        if (!(error instanceof NotFoundException)) throw error;
        this.logger.warn(
          `Image ${image.url} of activity ${activityId} has no file; the clone was made without it`,
        );
      }
    }
    return copies;
  }
}
