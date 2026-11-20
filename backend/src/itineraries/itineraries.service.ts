import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import {
  FilterQuery,
  isValidObjectId,
  Error as MongooseError,
  Model,
  Types,
} from 'mongoose';
import { AuthenticatedUser } from '../auth/decorators';
import { assertOwnerOrThrow } from '../auth/ownership';
import { Page, pageOffset, PAGE_SIZE, toPage } from '../common/pagination';
import { UploadsService } from '../uploads/uploads.service';
import { toPublicAuthor } from '../users/public-author';
import { User } from '../users/schemas/user.schema';
import { AccountStatus } from '../users/user.enums';
import { deleteImageFiles } from './activity-images';
import { activitiesByDay } from './activity.views';
import {
  byDayInOrderAdded,
  toBudgetEntryView,
  toTransportCostView,
} from './budget.views';
import { CreateDayDto, ReorderDayDto, UpdateDayDto } from './dto/day.dto';
import { CreateItineraryDto, UpdateItineraryDto } from './dto/itinerary.dto';
import { REFERENCE_LOOKUP, ReferenceLookup } from './itineraries.ports';
import {
  CityGroup,
  groupByCity,
  moveItem,
  NumberedDay,
  numberDays,
} from './itinerary-days';
import {
  dateOfDay,
  isAfterLastSupportedDate,
  LAST_SUPPORTED_DATE,
} from './itinerary-dates';
import { fieldError } from './itinerary-errors';
import {
  ItineraryDetail,
  ItineraryListItem,
  PublicItinerarySummary,
} from './itinerary.views';
import { PlaceNames } from './place-names';
import { toPublicSummary } from './public-summary';
import { Activity } from './schemas/activity.schema';
import { BookingLink } from './schemas/booking-link.schema';
import { BudgetEntry } from './schemas/budget-entry.schema';
import { TransportCost } from './schemas/transport-cost.schema';
import {
  ClonedFrom,
  Itinerary,
  ItineraryDocument,
  ItineraryVisibility,
  MAX_ITINERARY_DAYS,
} from './schemas/itinerary.schema';

/** The stored fields toDetail reads, from a lean query or toObject(). */
interface StoredItinerary {
  _id: Types.ObjectId;
  title: string;
  countryCodes: string[];
  startDate: string;
  days: { _id: Types.ObjectId; cityId: string; notes?: string }[];
  visibility: ItineraryVisibility;
  isHidden: boolean;
  clonedFrom?: ClonedFrom;
  createdAt: Date;
  updatedAt: Date;
}

/** What hide and unhide report, the same values as ProviderActiveResult. */
export type HiddenChangeResult = 'changed' | 'unchanged' | 'not_found';

/**
 * ITN-20, ITN-21, GEN-10: what other users may see. Itineraries of
 * DEACTIVATED owners are also left out (ACC-12); callers check the owner.
 */
export const PUBLIC_VISIBLE: FilterQuery<Itinerary> = {
  visibility: ItineraryVisibility.PUBLIC,
  isHidden: false,
};

/** 409 when another request changed the days after this one read them. */
const daysChanged = () =>
  new ConflictException(
    'The days were changed by another request; reload the itinerary and try again',
  );

/**
 * Saves an edit of one day. Mongoose addresses the day by its position and
 * checks the version, so if the days were reordered in the meantime the save
 * fails instead of changing the wrong day; that failure becomes a 409.
 */
async function saveUnlessDaysChanged(
  itinerary: ItineraryDocument,
): Promise<void> {
  try {
    await itinerary.save();
  } catch (error) {
    if (error instanceof MongooseError.VersionError) throw daysChanged();
    throw error;
  }
}

@Injectable()
export class ItinerariesService {
  private readonly logger = new Logger(ItinerariesService.name);

  constructor(
    @InjectModel(Itinerary.name)
    private readonly itineraries: Model<Itinerary>,
    @InjectModel(Activity.name) private readonly activities: Model<Activity>,
    @InjectModel(BudgetEntry.name)
    private readonly budgetEntries: Model<BudgetEntry>,
    @InjectModel(TransportCost.name)
    private readonly transportCosts: Model<TransportCost>,
    @InjectModel(BookingLink.name)
    private readonly bookingLinks: Model<BookingLink>,
    @InjectModel(User.name) private readonly users: Model<User>,
    @Inject(REFERENCE_LOOKUP) private readonly reference: ReferenceLookup,
    private readonly uploads: UploadsService,
  ) {}

  // ---------------------------------------------------------------------------
  // The owner's itineraries (ITN-01, ITN-03, ITN-20).
  // ---------------------------------------------------------------------------

  /** ITN-01: private by default (schema default), with no days yet. */
  async create(
    user: AuthenticatedUser,
    dto: CreateItineraryDto,
  ): Promise<ItineraryDetail> {
    await this.requireCountries(dto.countryCodes);
    const itinerary = await this.itineraries.create({
      ownerId: user.id,
      title: dto.title,
      countryCodes: dto.countryCodes,
      startDate: dto.startDate,
    });
    return this.toDetail(itinerary.toObject());
  }

  /** ITN-03: the user's own itineraries, most recently updated first. */
  async listOwn(
    userId: string,
    page: number,
  ): Promise<Page<ItineraryListItem>> {
    const filter: FilterQuery<Itinerary> = { ownerId: userId };
    const [rows, total] = await Promise.all([
      this.itineraries
        .find(filter)
        .sort({ updatedAt: -1, _id: -1 })
        .skip(pageOffset(page))
        .limit(PAGE_SIZE)
        .lean(),
      this.itineraries.countDocuments(filter),
    ]);
    return toPage(
      rows.map((row) => ({
        id: String(row._id),
        title: row.title,
        countryCodes: row.countryCodes,
        startDate: row.startDate,
        dayCount: row.days.length,
        visibility: row.visibility,
        updatedAt: row.updatedAt,
      })),
      total,
      page,
    );
  }

  /** ITN-03: full details, for the owner only (hidden ones included, GEN-10). */
  async getOwned(
    user: AuthenticatedUser,
    id: string,
  ): Promise<ItineraryDetail> {
    const itinerary = await this.findOwnedOrThrow(user, id);
    return this.toDetail(itinerary.toObject());
  }

  /**
   * ITN-01: edit title, countries and start date. ITN-20: set visibility;
   * PRIVATE leaves public search at once, because search filters on it.
   * Changing the start date moves every day's date with it (ITN-05).
   */
  async update(
    user: AuthenticatedUser,
    id: string,
    dto: UpdateItineraryDto,
  ): Promise<ItineraryDetail> {
    const itinerary = await this.findOwnedOrThrow(user, id);
    if (dto.countryCodes !== undefined) {
      await this.requireCountries(dto.countryCodes);
      itinerary.countryCodes = dto.countryCodes;
    }
    if (dto.title !== undefined) itinerary.title = dto.title;
    if (dto.startDate !== undefined) {
      const lastDay = dateOfDay(dto.startDate, itinerary.days.length);
      if (itinerary.days.length > 0 && isAfterLastSupportedDate(lastDay)) {
        throw fieldError(
          'startDate',
          `With ${itinerary.days.length} days, startDate would put the last day after ${LAST_SUPPORTED_DATE}`,
        );
      }
      itinerary.startDate = dto.startDate;
    }
    if (dto.visibility !== undefined) itinerary.visibility = dto.visibility;
    await itinerary.save();
    return this.toDetail(itinerary.toObject());
  }

  /** ITN-01: the owner deletes after confirming (checked by ConfirmDeleteDto). */
  async remove(user: AuthenticatedUser, id: string): Promise<void> {
    await this.findOwnedOrThrow(user, id);
    await this.delete(id);
  }

  // ---------------------------------------------------------------------------
  // Days (ITN-05, ITN-07, ITN-08, ITN-09). Numbers, dates and city groups are
  // computed in toDetail, so every change below recalculates them.
  // ---------------------------------------------------------------------------

  /**
   * ITN-05: adds a day at the end. The update only matches while the 60th
   * slot is empty, so two requests at once cannot pass the limit.
   */
  async addDay(
    user: AuthenticatedUser,
    id: string,
    dto: CreateDayDto,
  ): Promise<ItineraryDetail> {
    const itinerary = await this.findOwnedOrThrow(user, id);
    await this.requireCity(dto.cityId);
    // The new day is dated after the last one; it cannot pass the last date.
    if (
      isAfterLastSupportedDate(
        dateOfDay(itinerary.startDate, itinerary.days.length + 1),
      )
    ) {
      throw new BadRequestException(
        `A day cannot be added: it would fall after ${LAST_SUPPORTED_DATE}`,
      );
    }

    const updated = await this.itineraries.findOneAndUpdate(
      { _id: id, [`days.${MAX_ITINERARY_DAYS - 1}`]: { $exists: false } },
      {
        $push: {
          days: { cityId: dto.cityId, ...(dto.notes && { notes: dto.notes }) },
        },
      },
      { new: true },
    );
    if (!updated) {
      if (!(await this.exists(id))) {
        throw new NotFoundException('Itinerary not found');
      }
      throw new BadRequestException(
        `An itinerary can have at most ${MAX_ITINERARY_DAYS} days`,
      );
    }
    return this.toDetail(updated.toObject());
  }

  /** ITN-05: edits a day's city or notes; an empty note clears it. */
  async updateDay(
    user: AuthenticatedUser,
    id: string,
    dayId: string,
    dto: UpdateDayDto,
  ): Promise<ItineraryDetail> {
    const itinerary = await this.findOwnedOrThrow(user, id);
    const day = this.findDayOrThrow(itinerary, dayId);
    if (dto.cityId !== undefined) {
      await this.requireCity(dto.cityId);
      day.cityId = dto.cityId;
    }
    if (dto.notes !== undefined) {
      day.notes = dto.notes === '' ? undefined : dto.notes;
    }
    await saveUnlessDaysChanged(itinerary);
    return this.toDetail(itinerary.toObject());
  }

  /**
   * ITN-07: deletes a day after confirmation (checked by ConfirmDeleteDto).
   * The later days move up one number and one date. The day's activities,
   * budget entries and transport costs are deleted with it (team decision),
   * so the budget totals no longer count them.
   */
  async deleteDay(
    user: AuthenticatedUser,
    id: string,
    dayId: string,
  ): Promise<ItineraryDetail> {
    const itinerary = await this.findOwnedOrThrow(user, id);
    this.findDayOrThrow(itinerary, dayId);
    itinerary.days.pull({ _id: dayId });
    await itinerary.save();
    await this.deleteChildren({ itineraryId: id, dayId });
    return this.toDetail(itinerary.toObject());
  }

  /** ITN-08: moves a day to a new position (1-based); the rest shift by one. */
  async reorderDay(
    user: AuthenticatedUser,
    id: string,
    dto: ReorderDayDto,
  ): Promise<ItineraryDetail> {
    const itinerary = await this.findOwnedOrThrow(user, id);
    const from = itinerary.days.findIndex(
      (day) => String(day._id) === dto.dayId,
    );
    if (from === -1) throw new NotFoundException('Day not found');
    const dayCount = itinerary.days.length;
    if (dto.position > dayCount) {
      throw fieldError(
        'position',
        `position must be between 1 and ${dayCount}, the number of days`,
      );
    }

    if (from === dto.position - 1) return this.toDetail(itinerary.toObject());

    // The new order is saved only if the days are still exactly as read, so
    // a day added, deleted or moved by another request in the meantime is
    // never overwritten: that request wins and this one answers 409. The
    // version is bumped so an edit made on the old order fails too.
    const days = itinerary.days.map((day) => day.toObject());
    const unchanged = Object.fromEntries(
      days.map((day, index) => [`days.${index}._id`, day._id]),
    );
    const updated = await this.itineraries.findOneAndUpdate(
      { _id: id, days: { $size: dayCount }, ...unchanged },
      {
        $set: { days: moveItem(days, from, dto.position - 1) },
        $inc: { __v: 1 },
      },
      { new: true },
    );
    if (!updated) throw daysChanged();
    return this.toDetail(updated.toObject());
  }

  // ---------------------------------------------------------------------------
  // For the itinerary's own sub-resources (activities; later budgets and
  // transport costs), which live in their own collections and services.
  // ---------------------------------------------------------------------------

  /** 404 if the itinerary is missing, 403 if it is someone else's. */
  async assertOwned(user: AuthenticatedUser, id: string): Promise<void> {
    await this.findOwnedOrThrow(user, id);
  }

  /** As assertOwned, and 404 if the day is not one of this itinerary's days. */
  async assertOwnedDay(
    user: AuthenticatedUser,
    id: string,
    dayId: string,
  ): Promise<void> {
    const itinerary = await this.findOwnedOrThrow(user, id);
    this.findDayOrThrow(itinerary, dayId);
  }

  /**
   * The owner's numbered, dated days and city groups, for the budget summary
   * (ITN-14, ITN-09). 404 or 403 as assertOwned.
   */
  async getOwnedSchedule(
    user: AuthenticatedUser,
    id: string,
  ): Promise<{ days: NumberedDay[]; groups: CityGroup[] }> {
    return this.scheduleOf(await this.findOwnedOrThrow(user, id));
  }

  /**
   * Marks the itinerary as just updated, so a change to one of its activities,
   * budget entries or transport costs moves it to the top of the owner's list
   * (ITN-03).
   */
  async touch(id: string): Promise<void> {
    await this.itineraries.updateOne(
      { _id: id },
      { $set: { updatedAt: new Date() } },
    );
  }

  // ---------------------------------------------------------------------------
  // Moderation (GEN-09, GEN-10). Member 8 calls these through his adapter.
  // ---------------------------------------------------------------------------

  /** True for any existing itinerary, including hidden and private ones. */
  async exists(id: string): Promise<boolean> {
    if (!isValidObjectId(id)) return false;
    return (await this.itineraries.exists({ _id: id })) !== null;
  }

  /**
   * GEN-09 (Member 8): whether users other than the owner can see it, so it
   * may be reported. True only if it is PUBLIC, not hidden (GEN-10), and its
   * owner exists and is not DEACTIVATED (ACC-12). False for an unknown or
   * malformed id, so a private itinerary's existence is never revealed.
   */
  async isPublic(id: string): Promise<boolean> {
    if (!isValidObjectId(id)) return false;
    const itinerary = await this.itineraries
      .findOne({ _id: id, ...PUBLIC_VISIBLE }, 'ownerId')
      .lean();
    if (!itinerary) return false;
    const owner = await this.users.findById(itinerary.ownerId, 'status').lean();
    return owner !== null && owner.status !== AccountStatus.DEACTIVATED;
  }

  /** GEN-10: hides the itinerary from everyone except its owner and admins. */
  hide(id: string): Promise<HiddenChangeResult> {
    return this.setHidden(id, true);
  }

  /** GEN-10: shows a hidden itinerary again. */
  unhide(id: string): Promise<HiddenChangeResult> {
    return this.setHidden(id, false);
  }

  /**
   * GEN-10, ITN-01: removes the itinerary. Clones are separate documents, so
   * other users' clones are not affected. Returns false if it did not exist.
   * Its activities, budget entries and transport costs are deleted with it;
   * the owner's own delete (ITN-01) goes through here too.
   */
  async delete(id: string): Promise<boolean> {
    if (!isValidObjectId(id)) return false;
    const { deletedCount } = await this.itineraries.deleteOne({ _id: id });
    if (deletedCount === 0) return false;
    await this.deleteChildren({ itineraryId: id });
    return true;
  }

  /**
   * BLG-12 author page (Member 8): the owner's public, non-hidden itineraries,
   * most recently updated first, 10 per page. Empty for a DEACTIVATED or
   * unknown owner (ACC-12).
   */
  async findPublicByOwner(
    userId: string,
    page: number,
  ): Promise<Page<PublicItinerarySummary>> {
    if (!isValidObjectId(userId)) return toPage([], 0, page);

    const owner = await this.users.findById(userId, 'name status').lean();
    if (!owner || owner.status === AccountStatus.DEACTIVATED) {
      return toPage([], 0, page);
    }

    const filter: FilterQuery<Itinerary> = {
      ownerId: userId,
      ...PUBLIC_VISIBLE,
    };
    const [rows, total] = await Promise.all([
      this.itineraries
        .find(filter)
        .sort({ updatedAt: -1, _id: -1 })
        .skip(pageOffset(page))
        .limit(PAGE_SIZE)
        .lean(),
      this.itineraries.countDocuments(filter),
    ]);

    const author = toPublicAuthor(owner);
    const names = await this.placeNames();
    return toPage(
      rows.map((row) => toPublicSummary(row, author, names)),
      total,
      page,
    );
  }

  /**
   * BON-02 favourites (Member 4): the summaries of the given itineraries, the
   * same as findPublicByOwner, for those still visible to the public: PUBLIC,
   * not hidden, and with an owner who is not DEACTIVATED (the isPublic rule).
   * Agreed with Member 4 (2026-11-20):
   * - results come back in the order of `ids`, each once;
   * - any other id (private, hidden, deleted, malformed) is left out, so a
   *   private itinerary's existence is never revealed;
   * - no paging here: the caller passes one page of ids.
   * Two queries in total, however many ids are given.
   */
  async findPublicSummaries(ids: string[]): Promise<PublicItinerarySummary[]> {
    const wanted = [...new Set(ids.filter((id) => isValidObjectId(id)))];
    if (wanted.length === 0) return [];

    const rows = await this.itineraries
      .find({ _id: { $in: wanted }, ...PUBLIC_VISIBLE })
      .lean();
    if (rows.length === 0) return [];
    const owners = await this.users
      .find(
        { _id: { $in: [...new Set(rows.map((row) => String(row.ownerId)))] } },
        'name status',
      )
      .lean();
    const visibleOwners = new Map(
      owners
        .filter((owner) => owner.status !== AccountStatus.DEACTIVATED)
        .map((owner) => [String(owner._id), owner]),
    );

    const names = await this.placeNames();
    const byId = new Map(rows.map((row) => [String(row._id), row]));
    return wanted.flatMap((id) => {
      const row = byId.get(id);
      const owner = row && visibleOwners.get(String(row.ownerId));
      return row && owner
        ? [toPublicSummary(row, toPublicAuthor(owner), names)]
        : [];
    });
  }

  // ---------------------------------------------------------------------------
  // For PublicItinerariesService (ITN-21), which decides who may read what.
  // ---------------------------------------------------------------------------

  /** The names of the reference countries and cities (GEN-12). */
  async placeNames(): Promise<PlaceNames> {
    const [countries, cities] = await Promise.all([
      this.reference.listCountries(),
      this.reference.listCities(),
    ]);
    return new PlaceNames(countries, cities);
  }

  /** The full detail of an itinerary: days, activities, budget entries, groups. */
  describe(itinerary: ItineraryDocument): Promise<ItineraryDetail> {
    return this.toDetail(itinerary.toObject());
  }

  /** The itinerary's numbered, dated days and its city groups. */
  scheduleOf(itinerary: ItineraryDocument): {
    days: NumberedDay[];
    groups: CityGroup[];
  } {
    const days = numberDays(itinerary.startDate, itinerary.toObject().days);
    return { days, groups: groupByCity(days) };
  }

  /**
   * 404 if missing, 403 if someone else's (ACC-11). Admins are not let in:
   * private itineraries are for their owners only (see auth/ownership.ts).
   */
  private async findOwnedOrThrow(user: AuthenticatedUser, id: string) {
    const itinerary = isValidObjectId(id)
      ? await this.itineraries.findById(id)
      : null;
    if (!itinerary) throw new NotFoundException('Itinerary not found');
    assertOwnerOrThrow(user, itinerary.ownerId);
    return itinerary;
  }

  /** ITN-01: every code must be in the reference data (GEN-12). */
  private async requireCountries(codes: string[]): Promise<void> {
    const found = await Promise.all(
      codes.map((code) => this.reference.findCountry(code)),
    );
    const unknown = codes.filter((_, index) => found[index] === null);
    if (unknown.length === 0) return;
    throw fieldError(
      'countryCodes',
      `countryCodes must be countries from the reference data; unknown: ${unknown.join(', ')}`,
    );
  }

  /** ITN-05, ITN-09: each day needs a city from the reference data (GEN-12). */
  private async requireCity(cityId: string): Promise<void> {
    if ((await this.reference.findCity(cityId)) !== null) return;
    throw fieldError(
      'cityId',
      `cityId must be a city from the reference data; unknown: ${cityId}`,
    );
  }

  /**
   * ITN-07 (team decision): removes everything that belongs to a deleted day
   * or itinerary. It runs after the parent is gone, so a failure here can
   * leave rows nobody can reach, but never a parent with missing children.
   * The activities' image files are deleted last, once nothing refers to
   * them (ITN-12).
   */
  private async deleteChildren(filter: {
    itineraryId: string;
    dayId?: string;
  }): Promise<void> {
    const withImages = await this.activities
      .find({ ...filter, 'images.0': { $exists: true } }, 'images.url')
      .lean();
    const imageUrls = withImages.flatMap((activity) =>
      activity.images.map((image) => image.url),
    );

    await Promise.all([
      this.activities.deleteMany(filter),
      this.budgetEntries.deleteMany(filter),
      this.transportCosts.deleteMany(filter),
      // ITN-27: links only; the bookings themselves are never touched.
      this.bookingLinks.deleteMany(filter),
    ]);
    await deleteImageFiles(
      this.uploads,
      this.logger,
      imageUrls,
      filter.dayId
        ? `Day ${filter.dayId} of itinerary ${filter.itineraryId} was deleted`
        : `Itinerary ${filter.itineraryId} was deleted`,
    );
  }

  private findDayOrThrow(itinerary: ItineraryDocument, dayId: string) {
    const day = itinerary.days.id(dayId);
    if (!day) throw new NotFoundException('Day not found');
    return day;
  }

  /**
   * Day numbers, dates and city groups are computed here, never stored
   * (ITN-05, ITN-07, ITN-08, ITN-09). Each day carries its activities in
   * schedule order (ITN-10), and its budget entries and transport costs in
   * the order added (ITN-14, ITN-16), so the owner sees the full details
   * (ITN-03). Totals are in the budget summary.
   */
  private async toDetail(itinerary: StoredItinerary): Promise<ItineraryDetail> {
    const numbered = numberDays(itinerary.startDate, itinerary.days);
    const filter = { itineraryId: itinerary._id };
    const [activityRows, entryRows, transportRows] = await Promise.all([
      this.activities.find(filter).lean(),
      this.budgetEntries.find(filter).lean(),
      this.transportCosts.find(filter).lean(),
    ]);
    const activities = activitiesByDay(activityRows);
    const entries = byDayInOrderAdded(entryRows.map(toBudgetEntryView));
    const transport = byDayInOrderAdded(transportRows.map(toTransportCostView));
    const days = numbered.map((day) => ({
      ...day,
      activities: activities.get(day.id) ?? [],
      budgetEntries: entries.get(day.id) ?? [],
      transportCosts: transport.get(day.id) ?? [],
    }));

    let clonedFrom: ItineraryDetail['clonedFrom'] = null;
    if (itinerary.clonedFrom) {
      const author = await this.users
        .findById(itinerary.clonedFrom.authorId, 'name status')
        .lean();
      clonedFrom = {
        itineraryId: String(itinerary.clonedFrom.itineraryId),
        author: toPublicAuthor(author),
      };
    }

    return {
      id: String(itinerary._id),
      title: itinerary.title,
      countryCodes: itinerary.countryCodes,
      startDate: itinerary.startDate,
      endDate: days.length > 0 ? days[days.length - 1].date : null,
      dayCount: days.length,
      visibility: itinerary.visibility,
      isHidden: itinerary.isHidden,
      clonedFrom,
      days,
      groups: groupByCity(numbered),
      createdAt: itinerary.createdAt,
      updatedAt: itinerary.updatedAt,
    };
  }

  /**
   * matchedCount tells 'changed' apart, the same approach as
   * HotelsService.setActive. Timestamps are left alone: an admin hiding an
   * itinerary is not the owner updating it (ITN-03 sorts by the owner's updates).
   */
  private async setHidden(
    id: string,
    isHidden: boolean,
  ): Promise<HiddenChangeResult> {
    if (!isValidObjectId(id)) return 'not_found';

    const { matchedCount } = await this.itineraries.updateOne(
      { _id: id, isHidden: { $ne: isHidden } },
      { $set: { isHidden } },
      { timestamps: false },
    );
    if (matchedCount > 0) return 'changed';

    return (await this.exists(id)) ? 'unchanged' : 'not_found';
  }
}
