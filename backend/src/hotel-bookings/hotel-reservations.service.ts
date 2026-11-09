import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';
import { AuthenticatedUser } from '../auth/decorators';
import { ValidationErrorDetail } from '../common/error-response.dto';
import { Page, pageOffset, PAGE_SIZE, toPage } from '../common/pagination';
import { todayInPlatformZone } from '../common/time';
import { REFUNDS, Refunds } from '../integration/payment.ports';
import { ProviderStatusService } from '../integration/provider-status.service';
import { ProviderType } from '../users/user.enums';
import { CreateHotelReservationDto } from './dto/create-hotel-reservation.dto';
import {
  HotelReservationDto,
  HotelReservationSummaryDto,
  toHotelReservationDto,
  toHotelReservationSummaryDto,
} from './dto/hotel-reservation.dto';
import { CatalogRoom, HOTEL_CATALOG, HotelCatalog } from './hotel-catalog.port';
import { isDuplicateKeyError, RoomLocksService } from './room-locks.service';
import { nightsInside, nightsOutside } from './rules/coverage';
import { listNights, stayDateErrors } from './rules/dates';
import {
  historyGroup,
  HistoryGroup,
  historyGroupFilter,
} from './rules/grouping';
import { roomGuestErrors } from './rules/occupancy';
import { stayTotal } from './rules/pricing';
import {
  HotelReservation,
  HotelReservationDocument,
} from './schemas/hotel-reservation.schema';

/** HTL-18: how long selected rooms are held while the user pays. */
export const HOLD_MINUTES = 10;

const NOT_AVAILABLE = 'One or more rooms are not available for these dates';

/** The shared validation error shape (API-CONTRACTS.md section 2). */
function validationFailed(details: ValidationErrorDetail[]) {
  return new BadRequestException({
    statusCode: 400,
    message: 'Validation failed',
    error: 'Bad Request',
    details,
  });
}

@Injectable()
export class HotelReservationsService {
  constructor(
    @InjectModel(HotelReservation.name)
    private readonly reservations: Model<HotelReservation>,
    @InjectConnection() private readonly connection: Connection,
    private readonly locks: RoomLocksService,
    private readonly providerStatus: ProviderStatusService,
    @Inject(HOTEL_CATALOG) private readonly catalog: HotelCatalog,
    // Member 6 registers REFUNDS; until then details show no refund.
    @Optional() @Inject(REFUNDS) private readonly refunds?: Refunds,
  ) {}

  /**
   * HTL-16, HTL-18: holds every selected room for 10 minutes as one Pending
   * Payment reservation, or holds nothing.
   * 1. Check the dates, the hotel, the rooms and the guests.
   * 2. In one transaction, save the reservation and one lock per room per
   *    night. A night that is already taken fails the whole transaction.
   * 3. After the commit, check the hotel and rooms again (agreed with Member 4
   *    in HOTELS-DESIGN.md section 4), so a deactivation or removal that
   *    happened at the same moment is never missed.
   */
  async hold(
    user: AuthenticatedUser,
    dto: CreateHotelReservationDto,
    now: Date = new Date(),
  ): Promise<HotelReservationDto> {
    const dateErrors = stayDateErrors(
      dto.checkIn,
      dto.checkOut,
      todayInPlatformZone(now),
    );
    if (dateErrors.length > 0) throw validationFailed(dateErrors);

    // ACC-15: 404 for an unknown hotel, 409 for a deactivated one.
    await this.providerStatus.assertBookable(ProviderType.HOTEL, dto.hotelId);
    const hotel = await this.catalog.findById(dto.hotelId);
    if (!hotel) throw new NotFoundException('Hotel not found');

    const selected = this.selectRooms(
      dto,
      await this.catalog.findRooms(dto.hotelId),
    );
    const nights = listNights(dto.checkIn, dto.checkOut);
    this.assertCoversStay(selected, nights);
    const policy = await this.catalog.getPolicy(dto.hotelId);

    const roomIds = selected.map((room) => new Types.ObjectId(room.id));
    const reservation = await this.saveWithLocks(
      {
        userId: new Types.ObjectId(user.id),
        hotelId: new Types.ObjectId(dto.hotelId),
        hotelName: hotel.name,
        checkIn: dto.checkIn,
        checkOut: dto.checkOut,
        status: 'Pending Payment',
        holdExpiresAt: new Date(now.getTime() + HOLD_MINUTES * 60_000),
        rooms: dto.rooms.map((request, index) => ({
          roomId: roomIds[index],
          name: selected[index].name,
          type: selected[index].type,
          beds: selected[index].beds,
          pricePerNight: selected[index].pricePerNight,
          adults: request.adults,
          childAges: request.childAges ?? [],
        })),
        totalAmount: stayTotal(
          selected.map((room) => room.pricePerNight),
          nights.length,
        ),
        policy: {
          checkInTime: policy.checkInTime,
          checkOutTime: policy.checkOutTime,
          cancellationTiers: policy.cancellationTiers,
        },
      },
      roomIds,
      nights,
      now,
    );

    await this.recheckAfterCommit(reservation, dto, nights);
    return toHotelReservationDto(reservation);
  }

  /**
   * HTL-20: the user's reservations in one group, newest stay first (the same
   * order as Member 3's flight bookings), 10 per page.
   */
  async listForUser(
    userId: string,
    group: HistoryGroup,
    page: number,
    now: Date = new Date(),
  ): Promise<Page<HotelReservationSummaryDto>> {
    const filter = {
      userId: new Types.ObjectId(userId),
      ...historyGroupFilter(group, todayInPlatformZone(now), now),
    };
    const [rows, total] = await Promise.all([
      this.reservations
        .find(filter)
        .sort({ checkIn: -1, _id: 1 })
        .skip(pageOffset(page))
        .limit(PAGE_SIZE),
      this.reservations.countDocuments(filter),
    ]);
    return toPage(rows.map(toHotelReservationSummaryDto), total, page);
  }

  /**
   * HTL-20: full details of one of the user's reservations. Another user's
   * reservation, and one in no group (Expired, or a hold that has ended), is a
   * 404, so nobody can learn that it exists (same as Member 3).
   */
  async getOwned(
    userId: string,
    reservationId: string,
    now: Date = new Date(),
  ): Promise<HotelReservationDto> {
    const reservation = await this.findOwned(userId, reservationId, now);
    // PAY-03: a cancelled reservation shows its refund (Member 6's REFUNDS).
    const refund =
      reservation.status === 'Cancelled' && this.refunds
        ? await this.refunds.findForBooking('hotel', reservation.id)
        : null;
    return toHotelReservationDto(reservation, refund);
  }

  /**
   * One of the user's reservations that appears in a history group, or 404.
   * Shared by details (HTL-20) and cancellation (HTL-21).
   */
  async findOwned(
    userId: string,
    reservationId: string,
    now: Date = new Date(),
  ): Promise<HotelReservationDocument> {
    const reservation = await this.reservations.findOne({
      _id: reservationId,
      userId: new Types.ObjectId(userId),
    });
    if (
      !reservation ||
      historyGroup(reservation, todayInPlatformZone(now), now) === null
    ) {
      throw new NotFoundException('Hotel reservation not found');
    }
    return reservation;
  }

  /**
   * Matches each requested room to the hotel's active rooms, in request order,
   * and applies the HTL-16 guest rules. A room that is not an active room of
   * this hotel is a 400, like any other invalid choice in the request.
   */
  private selectRooms(
    dto: CreateHotelReservationDto,
    hotelRooms: CatalogRoom[],
  ): CatalogRoom[] {
    const byId = new Map(hotelRooms.map((room) => [room.id, room]));
    const unknown: ValidationErrorDetail[] = dto.rooms.flatMap(
      (request, index) =>
        byId.has(request.roomId)
          ? []
          : [
              {
                field: `rooms.${index}.roomId`,
                messages: ['This room is not available at this hotel'],
              },
            ],
    );
    if (unknown.length > 0) throw validationFailed(unknown);

    const selected = dto.rooms.map((request) => byId.get(request.roomId)!);
    const guestErrors = roomGuestErrors(
      dto.rooms.map((request, index) => ({
        roomId: request.roomId,
        maxOccupancy: selected[index].maxOccupancy,
        adults: request.adults,
        childAges: request.childAges ?? [],
      })),
    );
    if (guestErrors.length > 0) throw validationFailed(guestErrors);
    return selected;
  }

  /** HTL-04, HTL-06, HTL-18: every night bookable and not blocked, or 409. */
  private assertCoversStay(rooms: CatalogRoom[], nights: string[]): void {
    for (const room of rooms) {
      const outside = nightsOutside(room.availability, nights);
      if (outside.length > 0) {
        throw new ConflictException(
          `Room ${room.name} is not bookable on ${outside[0]}`,
        );
      }
      const blocked = nightsInside(room.blocks, nights);
      if (blocked.length > 0) {
        throw new ConflictException(
          `Room ${room.name} is blocked on ${blocked[0]}`,
        );
      }
    }
  }

  /**
   * Saves the reservation and its locks in one transaction. If a night is
   * taken by a hold that has already expired, that hold's locks are released
   * and the save is tried once more; any other taken night is a 409.
   */
  private async saveWithLocks(
    data: Partial<HotelReservation>,
    roomIds: Types.ObjectId[],
    nights: string[],
    now: Date,
  ): Promise<HotelReservationDocument> {
    await this.locks.releaseExpired(roomIds, nights, now);

    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.saveOnce(data, roomIds, nights);
      } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
        // The same `now` as the rest of the request, so one request never
        // judges a hold expired by two different clocks.
        const released = await this.locks.releaseExpired(roomIds, nights, now);
        if (released === 0 || attempt === 2) {
          throw new ConflictException(NOT_AVAILABLE);
        }
      }
    }
  }

  private async saveOnce(
    data: Partial<HotelReservation>,
    roomIds: Types.ObjectId[],
    nights: string[],
  ): Promise<HotelReservationDocument> {
    const session = await this.connection.startSession();
    try {
      let saved: HotelReservationDocument | undefined;
      await session.withTransaction(async () => {
        const [reservation] = await this.reservations.create([data], {
          session,
        });
        await this.locks.insert(
          roomIds,
          nights,
          { kind: 'RESERVATION', id: reservation.id },
          reservation.holdExpiresAt,
          session,
        );
        saved = reservation;
      });
      return saved!;
    } finally {
      await session.endSession();
    }
  }

  /**
   * Reads the hotel and rooms again after the commit. If the hotel or a room
   * was deactivated, or a night stopped being bookable, while the hold was
   * being saved, the hold is removed and the request fails with 409.
   */
  private async recheckAfterCommit(
    reservation: HotelReservationDocument,
    dto: CreateHotelReservationDto,
    nights: string[],
  ): Promise<void> {
    try {
      const [hotel, rooms] = await Promise.all([
        this.catalog.findById(dto.hotelId),
        this.catalog.findRooms(dto.hotelId),
      ]);
      if (!hotel?.isActive) {
        throw new ConflictException(
          'The hotel is deactivated and cannot be booked',
        );
      }
      const byId = new Map(rooms.map((room) => [room.id, room]));
      const current = dto.rooms.map((request) => byId.get(request.roomId));
      if (current.some((room) => !room)) {
        throw new ConflictException(NOT_AVAILABLE);
      }
      this.assertCoversStay(current as CatalogRoom[], nights);
    } catch (error) {
      await this.locks.releaseOwner('RESERVATION', reservation.id);
      await this.reservations.deleteOne({ _id: reservation._id });
      throw error;
    }
  }
}
