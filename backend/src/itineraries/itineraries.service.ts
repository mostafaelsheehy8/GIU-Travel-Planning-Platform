import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, isValidObjectId, Model, Types } from 'mongoose';
import { AuthenticatedUser } from '../auth/decorators';
import { assertOwnerOrThrow } from '../auth/ownership';
import { Page, pageOffset, PAGE_SIZE, toPage } from '../common/pagination';
import { toPublicAuthor } from '../users/public-author';
import { User } from '../users/schemas/user.schema';
import { AccountStatus } from '../users/user.enums';
import { CreateItineraryDto, UpdateItineraryDto } from './dto/itinerary.dto';
import { REFERENCE_LOOKUP, ReferenceLookup } from './itineraries.ports';
import { dateOfDay } from './itinerary-dates';
import {
  ItineraryDetail,
  ItineraryListItem,
  PublicItinerarySummary,
} from './itinerary.views';
import {
  ClonedFrom,
  Itinerary,
  ItineraryVisibility,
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
const PUBLIC_VISIBLE: FilterQuery<Itinerary> = {
  visibility: ItineraryVisibility.PUBLIC,
  isHidden: false,
};

@Injectable()
export class ItinerariesService {
  constructor(
    @InjectModel(Itinerary.name)
    private readonly itineraries: Model<Itinerary>,
    @InjectModel(User.name) private readonly users: Model<User>,
    @Inject(REFERENCE_LOOKUP) private readonly reference: ReferenceLookup,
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
    if (dto.startDate !== undefined) itinerary.startDate = dto.startDate;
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
   * Activities, budget entries and transport costs will be removed here too
   * once those collections exist (ITN-10, ITN-14, ITN-16).
   */
  async delete(id: string): Promise<boolean> {
    if (!isValidObjectId(id)) return false;
    const { deletedCount } = await this.itineraries.deleteOne({ _id: id });
    return deletedCount > 0;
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
    return toPage(
      rows.map((row) => ({
        id: String(row._id),
        title: row.title,
        countryCodes: row.countryCodes,
        startDate: row.startDate,
        dayCount: row.days.length,
        updatedAt: row.updatedAt,
        author,
      })),
      total,
      page,
    );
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
    throw new BadRequestException({
      statusCode: 400,
      message: 'Validation failed',
      error: 'Bad Request',
      details: [
        {
          field: 'countryCodes',
          messages: [
            `countryCodes must be countries from the reference data; unknown: ${unknown.join(', ')}`,
          ],
        },
      ],
    });
  }

  /** Day numbers and dates are computed here, never stored (ITN-05, ITN-07, ITN-08). */
  private async toDetail(itinerary: StoredItinerary): Promise<ItineraryDetail> {
    const days = itinerary.days.map((day, index) => ({
      id: String(day._id),
      dayNumber: index + 1,
      date: dateOfDay(itinerary.startDate, index + 1),
      cityId: day.cityId,
      ...(day.notes !== undefined && { notes: day.notes }),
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
