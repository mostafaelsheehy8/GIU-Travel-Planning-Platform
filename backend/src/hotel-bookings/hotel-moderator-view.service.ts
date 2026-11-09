import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AuthenticatedUser } from '../auth/decorators';
import { assertProviderModeratorOrThrow } from '../auth/ownership';
import { Page, pageOffset, PAGE_SIZE, toPage } from '../common/pagination';
import { BookingStatus } from '../integration/integration.ports';
import { User } from '../users/schemas/user.schema';
import { ProviderType } from '../users/user.enums';
import {
  ModeratorReservationDto,
  ModeratorReservationsQueryDto,
} from './dto/hotel-reservations-for-moderator.dto';
import { HOTEL_CATALOG, HotelCatalog } from './hotel-catalog.port';
import { nightsBetween } from './rules/dates';
import { HotelReservation } from './schemas/hotel-reservation.schema';

interface Guest {
  _id: Types.ObjectId;
  name: string;
  email: string;
}

/**
 * HTL-22 for Member 4's HotelsController (`GET /api/hotels/:id/reservations`,
 * HOTELS-DESIGN.md section 5): a hotel moderator sees the reservations of
 * their own hotel. Member 4 adds the route and calls `listForHotel`.
 */
@Injectable()
export class HotelModeratorViewService {
  constructor(
    @InjectModel(HotelReservation.name)
    private readonly reservations: Model<HotelReservation>,
    @Inject(HOTEL_CATALOG) private readonly catalog: HotelCatalog,
  ) {}

  /**
   * Every status unless `query.status` is given (Member 5's decision), newest
   * stay first, 10 per page.
   * - 404 for an unknown hotel, checked first like Member 4's other moderator
   *   routes in HotelsController (hotel ids are public, so this reveals nothing).
   * - Then 403 unless `moderator` manages this hotel. An admin is refused too,
   *   as HTL-22 is for the hotel's moderator (admins have the ACC-17 list).
   */
  async listForHotel(
    moderator: AuthenticatedUser,
    hotelId: string,
    query: ModeratorReservationsQueryDto,
  ): Promise<Page<ModeratorReservationDto>> {
    if (!(await this.catalog.findById(hotelId))) {
      throw new NotFoundException('Hotel not found');
    }
    assertProviderModeratorOrThrow(moderator, ProviderType.HOTEL, hotelId);

    const filter: { hotelId: Types.ObjectId; status?: BookingStatus } = {
      hotelId: new Types.ObjectId(hotelId),
    };
    if (query.status) filter.status = query.status;

    const page = query.page ?? 1;
    const [rows, total] = await Promise.all([
      this.reservations
        .find(filter)
        .sort({ checkIn: -1, _id: 1 })
        .skip(pageOffset(page))
        .limit(PAGE_SIZE)
        .lean(),
      this.reservations.countDocuments(filter),
    ]);
    const guests = await this.findGuests(rows.map((row) => row.userId));

    return toPage(
      rows.map((row) => toModeratorReservation(row, guests)),
      total,
      page,
    );
  }

  /**
   * The guests' names and emails in one query, from Member 1's User model
   * (registered by UsersModule on the same connection). Only these two fields
   * are read, never the password or other private data.
   */
  private async findGuests(
    userIds: Types.ObjectId[],
  ): Promise<Map<string, Guest>> {
    if (userIds.length === 0) return new Map();
    const users = await this.reservations.db
      .model<User>(User.name)
      .find({ _id: { $in: userIds } }, { name: 1, email: 1 })
      .lean<Guest[]>();
    return new Map(users.map((user) => [user._id.toString(), user]));
  }
}

function toModeratorReservation(
  row: HotelReservation & { _id: Types.ObjectId },
  guests: Map<string, Guest>,
): ModeratorReservationDto {
  const userId = row.userId.toString();
  // A user that no longer exists keeps its id, with no name or email.
  const found = guests.get(userId);
  const guest = {
    id: userId,
    name: found?.name ?? null,
    email: found?.email ?? null,
  };

  return {
    id: row._id.toString(),
    reference: row.reference,
    status: row.status,
    guest,
    checkIn: row.checkIn,
    checkOut: row.checkOut,
    nights: nightsBetween(row.checkIn, row.checkOut),
    rooms: row.rooms.map((room) => ({
      name: room.name,
      type: room.type,
      adults: room.adults,
      childAges: [...room.childAges],
    })),
    guestCount: row.rooms.reduce(
      (sum, room) => sum + room.adults + room.childAges.length,
      0,
    ),
  };
}
