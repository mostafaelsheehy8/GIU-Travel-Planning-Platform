import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { AuthenticatedUser } from '../auth/decorators';
import { Page, pageOffset, PAGE_SIZE, toPage } from '../common/pagination';
import { toPublicAuthor } from '../users/public-author';
import { User } from '../users/schemas/user.schema';
import { AccountStatus, Role } from '../users/user.enums';
import {
  CreateHotelReviewDto,
  HotelReviewDto,
  HotelReviewsPageDto,
  MyHotelReviewDto,
  UpdateHotelReviewDto,
} from './dto/hotel-review.dto';
import { HOTEL_CATALOG, HotelCatalog } from './hotel-catalog.port';
import { HotelCompletionJob } from './hotel-completion.job';
import { HotelReservationsService } from './hotel-reservations.service';
import { isDuplicateKeyError } from './room-locks.service';
import {
  HotelReview,
  HotelReviewDocument,
} from './schemas/hotel-review.schema';

export type ModerationResult = 'changed' | 'unchanged' | 'not_found';

export interface RatingSummary {
  averageRating: number | null;
  ratingCount: number;
}

interface AuthorRecord {
  _id: Types.ObjectId;
  name: string;
  status: AccountStatus;
}

/** Visible to everyone: not hidden and not deleted by an admin. */
const VISIBLE = { hidden: false, deletedAt: null };

/** HTL-24, Member 5's decision: the average to 1 decimal place. */
function roundToOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * HTL-23 and HTL-24: a user's review of a Completed stay, and a hotel's public
 * reviews and rating. Also Member 8's moderation methods (GEN-09, GEN-10):
 * exists, hide, unhide and delete, which need no user and write no audit log
 * (Member 8 records it).
 */
@Injectable()
export class HotelReviewsService {
  constructor(
    @InjectModel(HotelReview.name)
    private readonly reviews: Model<HotelReview>,
    private readonly reservations: HotelReservationsService,
    @Inject(HOTEL_CATALOG) private readonly catalog: HotelCatalog,
    private readonly completion: HotelCompletionJob,
  ) {}

  // -------------------------------------------------------------------------
  // HTL-23: the author's own review
  // -------------------------------------------------------------------------

  /**
   * One rating and an optional review per Completed reservation, however many
   * rooms it has. A review an admin deleted still counts as the stay's review,
   * so a new one cannot be posted (Member 5's decision).
   */
  async create(
    user: AuthenticatedUser,
    reservationId: string,
    dto: CreateHotelReviewDto,
    now: Date = new Date(),
  ): Promise<MyHotelReviewDto> {
    const reservation = await this.reservations.findOwned(
      user.id,
      reservationId,
      now,
    );
    // HTL-23: a stay is Completed once its check-out date has passed. Member
    // 5's decision: if the daily job hasn't run yet (before 00:05, or the
    // server was down), complete it now so the review isn't delayed.
    if (
      reservation.status === 'Confirmed' &&
      (await this.completion.completeIfEnded(reservation._id, now))
    ) {
      reservation.status = 'Completed';
    }
    if (reservation.status !== 'Completed') {
      throw new ConflictException(
        `Only a Completed stay can be reviewed (this one is ${reservation.status})`,
      );
    }

    try {
      const review = await this.reviews.create({
        reservationId: reservation._id,
        hotelId: reservation.hotelId,
        userId: new Types.ObjectId(user.id),
        rating: dto.rating,
        text: dto.text,
      });
      return this.toMyReview(review, user);
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      const existing = await this.reviews
        .findOne({ reservationId: reservation._id }, { deletedAt: 1 })
        .lean();
      throw new ConflictException(
        existing?.deletedAt
          ? 'This review was removed by an admin and cannot be posted again'
          : 'This stay already has a review; edit it instead',
      );
    }
  }

  /**
   * Edits the rating and/or the text. A review an admin has hidden cannot be
   * edited (Member 5's decision), so editing cannot bring it back.
   */
  async update(
    user: AuthenticatedUser,
    reservationId: string,
    dto: UpdateHotelReviewDto,
  ): Promise<MyHotelReviewDto> {
    if (dto.rating === undefined && dto.text === undefined) {
      throw new BadRequestException({
        statusCode: 400,
        message: 'Validation failed',
        error: 'Bad Request',
        details: [
          { field: 'rating', messages: ['Give a rating, a text, or both'] },
        ],
      });
    }
    const review = await this.findOwnReview(user, reservationId);
    if (review.hidden) {
      throw new ConflictException(
        'This review was hidden by an admin and cannot be edited',
      );
    }
    if (dto.rating !== undefined) review.rating = dto.rating;
    if (dto.text !== undefined) review.text = dto.text;
    await review.save();
    return this.toMyReview(review, user);
  }

  /**
   * The author deletes their own review completely, so the stay can be
   * reviewed again (Member 5's decision). This is allowed while hidden.
   */
  async removeOwn(
    user: AuthenticatedUser,
    reservationId: string,
  ): Promise<void> {
    const review = await this.findOwnReview(user, reservationId);
    await this.reviews.deleteOne({ _id: review._id });
  }

  // -------------------------------------------------------------------------
  // HTL-24: a hotel's public reviews and rating
  // -------------------------------------------------------------------------

  /**
   * The hotel's average rating and number of ratings (visible reviews only),
   * and its reviews, newest first, 10 per page. GEN-10: a hidden review is
   * also shown to its author and to admins, marked hidden.
   */
  async listForHotel(
    hotelId: string,
    page: number,
    viewer?: AuthenticatedUser,
  ): Promise<HotelReviewsPageDto> {
    if (!(await this.catalog.findById(hotelId))) {
      throw new NotFoundException('Hotel not found');
    }

    const hotel = new Types.ObjectId(hotelId);
    const filter: Record<string, unknown> =
      viewer?.role === Role.ADMIN
        ? { hotelId: hotel, deletedAt: null }
        : viewer
          ? {
              hotelId: hotel,
              deletedAt: null,
              $or: [
                { hidden: false },
                { userId: new Types.ObjectId(viewer.id) },
              ],
            }
          : { hotelId: hotel, ...VISIBLE };

    const [rows, total, summary] = await Promise.all([
      this.reviews
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(pageOffset(page))
        .limit(PAGE_SIZE),
      this.reviews.countDocuments(filter),
      this.ratingSummary(hotelId),
    ]);
    const authors = await this.findAuthors(rows.map((row) => row.userId));
    const data = rows.map((row) =>
      this.toReview(row, authors.get(row.userId.toString())),
    );
    const pageOfReviews: Page<HotelReviewDto> = toPage(data, total, page);
    return { ...summary, ...pageOfReviews };
  }

  /** HTL-24: from visible reviews only (hidden and deleted are left out). */
  async ratingSummary(hotelId: string): Promise<RatingSummary> {
    if (!isValidObjectId(hotelId))
      return { averageRating: null, ratingCount: 0 };
    const [result] = await this.reviews.aggregate<{
      average: number;
      count: number;
    }>([
      { $match: { hotelId: new Types.ObjectId(hotelId), ...VISIBLE } },
      {
        $group: { _id: null, average: { $avg: '$rating' }, count: { $sum: 1 } },
      },
    ]);
    return result
      ? {
          averageRating: roundToOneDecimal(result.average),
          ratingCount: result.count,
        }
      : { averageRating: null, ratingCount: 0 };
  }

  /**
   * HTL-11, HTL-12: the rating summary of many hotels in one query (visible
   * reviews only). A hotel with no visible review is absent from the map.
   */
  async ratingSummaries(
    hotelIds: string[],
  ): Promise<Map<string, RatingSummary>> {
    const ids = hotelIds.filter((id) => isValidObjectId(id));
    if (ids.length === 0) return new Map();
    const rows = await this.reviews.aggregate<{
      _id: Types.ObjectId;
      average: number;
      count: number;
    }>([
      {
        $match: {
          hotelId: { $in: ids.map((id) => new Types.ObjectId(id)) },
          ...VISIBLE,
        },
      },
      {
        $group: {
          _id: '$hotelId',
          average: { $avg: '$rating' },
          count: { $sum: 1 },
        },
      },
    ]);
    return new Map(
      rows.map((row) => [
        row._id.toString(),
        {
          averageRating: roundToOneDecimal(row.average),
          ratingCount: row.count,
        },
      ]),
    );
  }

  // -------------------------------------------------------------------------
  // Member 8's moderation (GEN-09, GEN-10), agreed signatures
  // -------------------------------------------------------------------------

  /** True for a review that exists, even when hidden; false once deleted. */
  async exists(id: string): Promise<boolean> {
    if (!isValidObjectId(id)) return false;
    return (await this.reviews.exists({ _id: id, deletedAt: null })) !== null;
  }

  /**
   * GEN-09: true when an ordinary user can see the review, so they may report
   * it: not hidden and not deleted by an admin. The same VISIBLE filter as the
   * public list and the average (HTL-24). False for an unknown or invalid id.
   * Member 8's moderation uses this instead of exists() when it is present.
   */
  async isPublic(id: string): Promise<boolean> {
    if (!isValidObjectId(id)) return false;
    return (await this.reviews.exists({ _id: id, ...VISIBLE })) !== null;
  }

  hide(id: string): Promise<ModerationResult> {
    return this.setHidden(id, true);
  }

  unhide(id: string): Promise<ModerationResult> {
    return this.setHidden(id, false);
  }

  /**
   * An admin's delete. The review is kept with deletedAt set, so the user
   * cannot post a new one for that stay, but it appears nowhere. True only if
   * this call deleted it.
   */
  async delete(id: string): Promise<boolean> {
    if (!isValidObjectId(id)) return false;
    const { modifiedCount } = await this.reviews.updateOne(
      { _id: id, deletedAt: null },
      { $set: { deletedAt: new Date() } },
    );
    return modifiedCount === 1;
  }

  // -------------------------------------------------------------------------

  private async setHidden(
    id: string,
    hidden: boolean,
  ): Promise<ModerationResult> {
    if (!isValidObjectId(id)) return 'not_found';
    const { matchedCount } = await this.reviews.updateOne(
      { _id: id, deletedAt: null, hidden: !hidden },
      { $set: { hidden } },
    );
    if (matchedCount === 1) return 'changed';
    return (await this.exists(id)) ? 'unchanged' : 'not_found';
  }

  /** The author's review for one of their reservations, or 404. */
  private async findOwnReview(
    user: AuthenticatedUser,
    reservationId: string,
  ): Promise<HotelReviewDocument> {
    const review = isValidObjectId(reservationId)
      ? await this.reviews.findOne({
          reservationId: new Types.ObjectId(reservationId),
          userId: new Types.ObjectId(user.id),
          deletedAt: null,
        })
      : null;
    if (!review) throw new NotFoundException('Review not found');
    return review;
  }

  /**
   * Authors' names and statuses in one query, from Member 1's User model.
   * Only these two fields are read; the email never is.
   */
  private async findAuthors(
    userIds: Types.ObjectId[],
  ): Promise<Map<string, AuthorRecord>> {
    if (userIds.length === 0) return new Map();
    const users = await this.reviews.db
      .model<User>(User.name)
      .find({ _id: { $in: userIds } }, { name: 1, status: 1 })
      .lean<AuthorRecord[]>();
    return new Map(users.map((user) => [user._id.toString(), user]));
  }

  private toReview(
    review: HotelReviewDocument,
    author: AuthorRecord | undefined,
  ): HotelReviewDto {
    return {
      id: review.id,
      hotelId: review.hotelId.toString(),
      author: toPublicAuthor(author),
      rating: review.rating,
      text: review.text ?? null,
      hidden: review.hidden,
      createdAt: review.createdAt,
      updatedAt: review.updatedAt,
    };
  }

  private toMyReview(
    review: HotelReviewDocument,
    user: AuthenticatedUser,
  ): MyHotelReviewDto {
    return {
      ...this.toReview(review, {
        _id: new Types.ObjectId(user.id),
        name: user.name,
        status: user.status,
      }),
      reservationId: review.reservationId.toString(),
    };
  }
}
