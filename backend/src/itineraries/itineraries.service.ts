import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, isValidObjectId, Model } from 'mongoose';
import { Page, pageOffset, PAGE_SIZE, toPage } from '../common/pagination';
import { toPublicAuthor } from '../users/public-author';
import { User } from '../users/schemas/user.schema';
import { AccountStatus } from '../users/user.enums';
import { PublicItinerarySummary } from './itinerary.views';
import { Itinerary, ItineraryVisibility } from './schemas/itinerary.schema';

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
  ) {}

  // ---------------------------------------------------------------------------
  // Moderation (GEN-09, GEN-10). Member 8 calls these through his adapter.
  // ---------------------------------------------------------------------------

  /** True for any existing itinerary, including hidden and private ones. */
  async exists(id: string): Promise<boolean> {
    if (!isValidObjectId(id)) return false;
    return (await this.itineraries.exists({ _id: id })) !== null;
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
