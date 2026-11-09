import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { AuthenticatedUser } from '../auth/decorators';
import { ValidationErrorDetail } from '../common/error-response.dto';
import { PAGE_SIZE, pageOffset, toPage } from '../common/pagination';
import { todayInPlatformZone } from '../common/time';
import {
  FreeRoomDto,
  FreeRoomsPageDto,
  FreeRoomsQueryDto,
  HotelDetailsDto,
  HotelDetailsQueryDto,
} from './dto/hotel-details.dto';
import { PLATFORM_CURRENCY } from './dto/hotel-reservation.dto';
import { CatalogRoom, HOTEL_CATALOG, HotelCatalog } from './hotel-catalog.port';
import { HotelReviewsService } from './hotel-reviews.service';
import { RoomLocksService } from './room-locks.service';
import { nightsInside, nightsOutside } from './rules/coverage';
import { listNights, stayDateErrors } from './rules/dates';

function validationFailed(details: ValidationErrorDetail[]) {
  return new BadRequestException({
    statusCode: 400,
    message: 'Validation failed',
    error: 'Bad Request',
    details,
  });
}

/**
 * HTL-02 and HTL-15, for Member 4's HotelsController (`GET /api/hotels/:id`
 * and `GET /api/hotels/:id/rooms/available`, open to guests). A room is free
 * for a stay when it is active, every night is inside a bookable range and
 * outside every block, and no night is taken by a Confirmed reservation, an
 * unexpired hold, a block or a maintenance lock.
 */
@Injectable()
export class HotelDetailsService {
  constructor(
    @Inject(HOTEL_CATALOG) private readonly catalog: HotelCatalog,
    private readonly locks: RoomLocksService,
    private readonly reviews: HotelReviewsService,
  ) {}

  /**
   * HTL-02. A deactivated hotel is still shown, with isActive false and no
   * available rooms (team decision). GEN-10: the viewer decides whether
   * hidden reviews appear.
   */
  async details(
    hotelId: string,
    query: HotelDetailsQueryDto,
    viewer?: AuthenticatedUser,
    now: Date = new Date(),
  ): Promise<HotelDetailsDto> {
    if ((query.checkIn === undefined) !== (query.checkOut === undefined)) {
      const missing = query.checkIn === undefined ? 'checkIn' : 'checkOut';
      throw validationFailed([
        {
          field: missing,
          messages: ['Give both checkIn and checkOut to see available rooms'],
        },
      ]);
    }
    const profile = await this.catalog.getProfile(hotelId);
    if (!profile) throw new NotFoundException('Hotel not found');

    const [reviews, availableRooms] = await Promise.all([
      this.reviews.listForHotel(hotelId, 1, viewer),
      query.checkIn !== undefined && query.checkOut !== undefined
        ? this.freeRoomsPage(
            hotelId,
            { checkIn: query.checkIn, checkOut: query.checkOut, page: 1 },
            profile.isActive,
            now,
          )
        : Promise.resolve(null),
    ]);

    return {
      id: profile.id,
      name: profile.name,
      isActive: profile.isActive,
      address: profile.address,
      cityId: profile.cityId,
      countryCode: profile.countryCode,
      description: profile.description,
      starClass: profile.starClass,
      amenities: profile.amenities,
      photos: profile.photos,
      policy: profile.policy,
      reviews,
      availableRooms,
    };
  }

  /** HTL-15: the hotel's free rooms for the stay, cheapest first, 10 per page. */
  async listFreeRooms(
    hotelId: string,
    query: FreeRoomsQueryDto,
    now: Date = new Date(),
  ): Promise<FreeRoomsPageDto> {
    const hotel = await this.catalog.findById(hotelId);
    if (!hotel) throw new NotFoundException('Hotel not found');
    return this.freeRoomsPage(hotelId, query, hotel.isActive, now);
  }

  /**
   * The free rooms of one hotel for [checkIn, checkOut), cheapest first, then
   * by name. Also used by search (HTL-11, HTL-12).
   */
  async freeRooms(
    hotelId: string,
    checkIn: string,
    checkOut: string,
    now: Date = new Date(),
  ): Promise<CatalogRoom[]> {
    const nights = listNights(checkIn, checkOut);
    const bookable = (await this.catalog.findRooms(hotelId)).filter(
      (room) =>
        nightsOutside(room.availability, nights).length === 0 &&
        nightsInside(room.blocks, nights).length === 0,
    );
    const taken = await this.locks.findTakenRoomIds(
      bookable.map((room) => new Types.ObjectId(room.id)),
      nights,
      now,
    );
    return bookable
      .filter((room) => !taken.has(room.id))
      .sort(
        (a, b) =>
          a.pricePerNight - b.pricePerNight || a.name.localeCompare(b.name),
      );
  }

  private async freeRoomsPage(
    hotelId: string,
    query: FreeRoomsQueryDto,
    hotelIsActive: boolean,
    now: Date,
  ): Promise<FreeRoomsPageDto> {
    const errors = stayDateErrors(
      query.checkIn,
      query.checkOut,
      todayInPlatformZone(now),
    );
    if (errors.length > 0) throw validationFailed(errors);

    const nights = listNights(query.checkIn, query.checkOut).length;
    // A deactivated hotel cannot be booked, so it has no available rooms.
    const rooms = hotelIsActive
      ? await this.freeRooms(hotelId, query.checkIn, query.checkOut, now)
      : [];
    const page = query.page ?? 1;
    const data: FreeRoomDto[] = rooms
      .slice(pageOffset(page), pageOffset(page) + PAGE_SIZE)
      .map((room) => ({
        id: room.id,
        name: room.name,
        type: room.type,
        beds: room.beds,
        maxOccupancy: room.maxOccupancy,
        pricePerNight: room.pricePerNight,
        totalStayPrice: room.pricePerNight * nights,
        currency: PLATFORM_CURRENCY,
      }));
    return {
      checkIn: query.checkIn,
      checkOut: query.checkOut,
      nights,
      ...toPage(data, rooms.length, page),
    };
  }
}
