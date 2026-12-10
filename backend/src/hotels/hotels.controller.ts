import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UploadedFiles,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
  OptionalAuth,
  Public,
  Roles,
} from '../auth/decorators';
import { ApiErrors, NOT_ADMIN, NOT_LOGGED_IN } from '../common/api-errors';
import { PageQueryDto } from '../common/pagination';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';
import {
  FreeRoomsPageDto,
  FreeRoomsQueryDto,
  HotelDetailsDto,
  HotelDetailsQueryDto,
} from '../hotel-bookings/dto/hotel-details.dto';
import {
  ModeratorReservationsPageDto,
  ModeratorReservationsQueryDto,
} from '../hotel-bookings/dto/hotel-reservations-for-moderator.dto';
import { HotelReviewsPageDto } from '../hotel-bookings/dto/hotel-review.dto';
import { HotelDetailsService } from '../hotel-bookings/hotel-details.service';
import { HotelModeratorViewService } from '../hotel-bookings/hotel-moderator-view.service';
import {
  HotelSearchPageDto,
  SearchHotelsDto,
} from '../hotel-bookings/dto/search-hotels.dto';
import { HotelReviewsService } from '../hotel-bookings/hotel-reviews.service';
import { HotelSearchService } from '../hotel-bookings/hotel-search.service';
import { ImageUpload } from '../uploads/image-upload';
import { UploadedImageFile } from '../uploads/uploads.constants';
import { Role } from '../users/user.enums';
import {
  AddAvailabilityDto,
  RoomStatusPageDto,
  RoomStatusQueryDto,
  UpdateAvailabilityDto,
} from './dto/availability.dto';
import {
  CreateHotelDto,
  HotelPolicyInputDto,
  HotelPolicyResponseDto,
  HotelResponseDto,
  toHotelResponse,
  UpdateHotelDto,
} from './dto/hotel.dto';
import {
  CreateRoomDto,
  ListRoomsQueryDto,
  RoomResponseDto,
  RoomsPageDto,
  toRoomResponse,
  UpdateRoomDto,
} from './dto/room.dto';
import { HotelPhotosService } from './hotel-photos.service';
import { HotelsService } from './hotels.service';
import { RoomInventoryService } from './room-inventory.service';
import { RoomsService } from './rooms.service';

const NOT_OWN_HOTEL =
  'Not a hotel moderator, not the moderator of this hotel, or a password change is required';

/**
 * The single controller for /api/hotels. Member 5's GET routes (search, :id,
 * rooms/available, reservations, reviews) are here too, calling his services;
 * static routes go before :id. See docs/api/HOTELS-DESIGN.md section 5.
 */
@ApiTags('Hotels')
@Controller('hotels')
export class HotelsController {
  constructor(
    private readonly hotels: HotelsService,
    private readonly photos: HotelPhotosService,
    private readonly rooms: RoomsService,
    private readonly inventory: RoomInventoryService,
    // Member 5's services, from HotelBookingsModule (imported with forwardRef).
    private readonly details: HotelDetailsService,
    private readonly moderatorView: HotelModeratorViewService,
    private readonly reviewsService: HotelReviewsService,
    private readonly search: HotelSearchService,
  ) {}

  @Post()
  @Roles(Role.ADMIN)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Create a hotel profile (HTL-01)' })
  @ApiCreatedResponse({ type: HotelResponseDto })
  @ApiErrors({
    400: 'A field failed validation, or cityId is not in the reference data',
    401: NOT_LOGGED_IN,
    403: NOT_ADMIN,
  })
  async create(@Body() dto: CreateHotelDto): Promise<HotelResponseDto> {
    return toHotelResponse(await this.hotels.create(dto));
  }

  @Patch(':id')
  @Roles(Role.HOTEL_MODERATOR)
  @ApiCookieAuth()
  @ApiOperation({
    summary: "Edit your hotel's profile (HTL-01)",
    description:
      'Only the moderator assigned to this hotel. Fields left out are unchanged; null is rejected. Changing cityId also changes countryCode.',
  })
  @ApiParam({ name: 'id', description: 'Hotel id' })
  @ApiOkResponse({ type: HotelResponseDto })
  @ApiErrors({
    400: 'Invalid id, a field failed validation, or cityId is not in the reference data',
    401: NOT_LOGGED_IN,
    403: NOT_OWN_HOTEL,
    404: 'Hotel not found',
  })
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() dto: UpdateHotelDto,
  ): Promise<HotelResponseDto> {
    return toHotelResponse(await this.hotels.update(user, id, dto));
  }

  // Member 5's GET routes (HTL-02, HTL-11, HTL-12, HTL-22, HTL-24). His
  // services check access and that the hotel exists (404 before 403).
  // GET /hotels/search is a static route, so it stays above every :id route.

  @Get('search')
  @Public()
  @ApiOperation({
    summary: 'Search hotels (HTL-11, HTL-12)',
    description:
      'Open to guests. Give cityId or countryCode (exactly one), checkIn, checkOut and guests; rooms defaults to 1. Lists active hotels with at least that many rooms free for the whole stay whose largest maximum occupancies together hold the guests. Price is the cheapest free room per night (USD cents); minPrice and maxPrice are inclusive. minRating leaves unrated hotels out. Sort by price (default) or rating, asc (default) or desc; unrated hotels are always last when sorting by rating. 10 per page.',
  })
  @ApiOkResponse({ type: HotelSearchPageDto })
  @ApiErrors({
    400: 'Invalid search: a field failed validation, neither or both of cityId and countryCode, an unknown city or country, check-in in the past, checkOut not after checkIn, or minPrice above maxPrice',
  })
  searchHotels(@Query() query: SearchHotelsDto): Promise<HotelSearchPageDto> {
    return this.search.search(query);
  }

  @Get(':id')
  @OptionalAuth()
  @ApiOperation({
    summary: 'Hotel details (HTL-02)',
    description:
      'Open to guests. Profile, photos, policy and reviews. With both checkIn and checkOut, also the rooms free for that stay. Hidden reviews are shown only to their author and admins. A deactivated hotel is returned with isActive false and no available rooms.',
  })
  @ApiParam({ name: 'id', description: 'Hotel id' })
  @ApiOkResponse({ type: HotelDetailsDto })
  @ApiErrors({
    400: 'Invalid id, a date not in YYYY-MM-DD, only one of checkIn and checkOut, or checkOut not after checkIn',
    404: 'Hotel not found',
  })
  hotelDetails(
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Query() query: HotelDetailsQueryDto,
    @CurrentUser() user?: AuthenticatedUser,
  ): Promise<HotelDetailsDto> {
    return this.details.details(id, query, user);
  }

  @Get(':id/reservations')
  @Roles(Role.HOTEL_MODERATOR)
  @ApiCookieAuth()
  @ApiOperation({
    summary: "View this hotel's reservations (HTL-22)",
    description:
      'Only the moderator assigned to this hotel. Optional status filter; every status without it. Newest stay first, 10 per page. reference is null until the reservation is Confirmed.',
  })
  @ApiParam({ name: 'id', description: 'Hotel id' })
  @ApiOkResponse({ type: ModeratorReservationsPageDto })
  @ApiErrors({
    400: 'Invalid id, status or page',
    401: NOT_LOGGED_IN,
    403: NOT_OWN_HOTEL,
    404: 'Hotel not found',
  })
  reservations(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Query() query: ModeratorReservationsQueryDto,
  ): Promise<ModeratorReservationsPageDto> {
    return this.moderatorView.listForHotel(user, id, query);
  }

  @Get(':id/reviews')
  @OptionalAuth()
  @ApiOperation({
    summary: "A hotel's reviews (HTL-24)",
    description:
      'Open to guests. Newest first, 10 per page. Hidden reviews are shown only to their author and admins.',
  })
  @ApiParam({ name: 'id', description: 'Hotel id' })
  @ApiOkResponse({ type: HotelReviewsPageDto })
  @ApiErrors({
    400: 'Invalid id or page',
    404: 'Hotel not found',
  })
  reviews(
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Query() query: PageQueryDto,
    @CurrentUser() user?: AuthenticatedUser,
  ): Promise<HotelReviewsPageDto> {
    return this.reviewsService.listForHotel(id, query.page, user);
  }

  @Put(':id/policies')
  @Roles(Role.HOTEL_MODERATOR)
  @ApiCookieAuth()
  @ApiOperation({
    summary: 'Set check-in/out times and cancellation tiers (HTL-09, HTL-10)',
    description:
      'Replaces the whole policy. Thresholds (daysBefore) must be unique. The refund uses the tier with the highest threshold not above the days left before check-in, otherwise 0% (same rule as FLT-09). Existing reservations keep the policy they were made under.',
  })
  @ApiParam({ name: 'id', description: 'Hotel id' })
  @ApiOkResponse({ type: HotelPolicyResponseDto })
  @ApiErrors({
    400: 'Invalid id, a time not in HH:mm, a tier out of range, or a repeated threshold',
    401: NOT_LOGGED_IN,
    403: NOT_OWN_HOTEL,
    404: 'Hotel not found',
  })
  async setPolicy(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() dto: HotelPolicyInputDto,
  ): Promise<HotelPolicyResponseDto> {
    const policy = await this.hotels.setPolicy(user, id, dto);
    return {
      checkInTime: policy.checkInTime,
      checkOutTime: policy.checkOutTime,
      cancellationTiers: policy.cancellationTiers.map((tier) => ({
        daysBefore: tier.daysBefore,
        refundPercent: tier.refundPercent,
      })),
    };
  }

  @Post(':id/photos')
  @Roles(Role.HOTEL_MODERATOR)
  @ApiCookieAuth()
  @ApiOperation({
    summary: 'Add photos to your hotel (HTL-01, GEN-08)',
    description:
      'Multipart, field "images": 1 to 5 JPG or PNG files, up to 5 MB each. A hotel has at most 5 photos in total. Returns the hotel with its photos.',
  })
  @ApiParam({ name: 'id', description: 'Hotel id' })
  @ApiCreatedResponse({ type: HotelResponseDto })
  @ApiErrors({
    400: 'Invalid id, no image sent, or the hotel would have more than 5 photos',
    401: NOT_LOGGED_IN,
    403: NOT_OWN_HOTEL,
    404: 'Hotel not found',
  })
  @ImageUpload('hotel')
  async addPhotos(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @UploadedFiles() files: UploadedImageFile[],
  ): Promise<HotelResponseDto> {
    return toHotelResponse(await this.photos.add(user, id, files));
  }

  @Delete(':id/photos/:photoId')
  @HttpCode(204)
  @Roles(Role.HOTEL_MODERATOR)
  @ApiCookieAuth()
  @ApiOperation({
    summary: 'Remove a photo from your hotel (HTL-01)',
    description: 'Removes the photo from the hotel and deletes its file.',
  })
  @ApiParam({ name: 'id', description: 'Hotel id' })
  @ApiParam({ name: 'photoId', description: 'Photo id, from the hotel photos' })
  @ApiNoContentResponse({ description: 'Photo removed' })
  @ApiErrors({
    400: 'Invalid id',
    401: NOT_LOGGED_IN,
    403: NOT_OWN_HOTEL,
    404: 'Hotel not found, or the photo is not on this hotel',
  })
  removePhoto(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Param('photoId', ParseObjectIdStringPipe) photoId: string,
  ): Promise<void> {
    return this.photos.remove(user, id, photoId);
  }

  @Get(':id/availability')
  @Roles(Role.HOTEL_MODERATOR)
  @ApiCookieAuth()
  @ApiOperation({
    summary: "Each room's status per night (HTL-08)",
    description:
      'Nights [from, to): to is the first night NOT included. At most 92 nights per request (400 above that); past dates are allowed. Each night is Available, Booked (with the reservation reference, or reference null and reservationStatus "Pending Payment" for an unexpired hold), Blocked (with blockId), or Not bookable (outside every bookable range). If several apply, Booked wins, then Blocked, then Not bookable. 10 rooms per page, sorted by name, inactive rooms included (isActive false).',
  })
  @ApiParam({ name: 'id', description: 'Hotel id' })
  @ApiOkResponse({ type: RoomStatusPageDto })
  @ApiErrors({
    400: 'Invalid id or page, a date not in YYYY-MM-DD, to not after from, or more than 92 nights',
    401: NOT_LOGGED_IN,
    403: NOT_OWN_HOTEL,
    404: 'Hotel not found',
  })
  roomStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Query() query: RoomStatusQueryDto,
  ): Promise<RoomStatusPageDto> {
    return this.inventory.statusGrid(
      user,
      id,
      query.from,
      query.to,
      query.page,
    );
  }

  // Member 5 (HTL-15). Declared before every :id/rooms/:roomId route, so
  // "available" is never read as a room id.
  @Get(':id/rooms/available')
  @Public()
  @ApiOperation({
    summary: 'Rooms free for a stay (HTL-15)',
    description:
      'Open to guests. Rooms free for every night of [checkIn, checkOut), with the price for the whole stay. A deactivated hotel has none. 10 per page.',
  })
  @ApiParam({ name: 'id', description: 'Hotel id' })
  @ApiOkResponse({ type: FreeRoomsPageDto })
  @ApiErrors({
    400: 'Invalid id or page, a date not in YYYY-MM-DD, or checkOut not after checkIn',
    404: 'Hotel not found',
  })
  freeRooms(
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Query() query: FreeRoomsQueryDto,
  ): Promise<FreeRoomsPageDto> {
    return this.details.listFreeRooms(id, query);
  }

  @Get(':id/rooms')
  @Roles(Role.HOTEL_MODERATOR)
  @ApiCookieAuth()
  @ApiOperation({
    summary: "List your hotel's rooms (HTL-03)",
    description:
      'Only the moderator assigned to this hotel. Includes inactive rooms. Sorted by name, 10 per page.',
  })
  @ApiParam({ name: 'id', description: 'Hotel id' })
  @ApiOkResponse({ type: RoomsPageDto })
  @ApiErrors({
    400: 'Invalid id or page',
    401: NOT_LOGGED_IN,
    403: NOT_OWN_HOTEL,
    404: 'Hotel not found',
  })
  async listRooms(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Query() query: ListRoomsQueryDto,
  ): Promise<RoomsPageDto> {
    const page = await this.rooms.list(user, id, query.page);
    return { ...page, data: page.data.map(toRoomResponse) };
  }

  @Post(':id/rooms')
  @Roles(Role.HOTEL_MODERATOR)
  @ApiCookieAuth()
  @ApiOperation({
    summary: 'Add a room to your hotel (HTL-03)',
    description:
      'The room name must be unique within the hotel, ignoring case. A new room has no bookable dates until a range is added (HTL-04).',
  })
  @ApiParam({ name: 'id', description: 'Hotel id' })
  @ApiCreatedResponse({ type: RoomResponseDto })
  @ApiErrors({
    400: 'Invalid id, or a field failed validation',
    401: NOT_LOGGED_IN,
    403: NOT_OWN_HOTEL,
    404: 'Hotel not found',
    409: 'The hotel already has a room with this name',
  })
  async createRoom(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() dto: CreateRoomDto,
  ): Promise<RoomResponseDto> {
    return toRoomResponse(await this.rooms.create(user, id, dto));
  }

  @Get(':id/rooms/:roomId')
  @Roles(Role.HOTEL_MODERATOR)
  @ApiCookieAuth()
  @ApiOperation({
    summary: 'One room of your hotel (HTL-03)',
    description:
      'Only the moderator assigned to this hotel. Includes an inactive room, with its bookable ranges and blocks.',
  })
  @ApiParam({ name: 'id', description: 'Hotel id' })
  @ApiParam({ name: 'roomId', description: 'Room id' })
  @ApiOkResponse({ type: RoomResponseDto })
  @ApiErrors({
    400: 'Invalid id',
    401: NOT_LOGGED_IN,
    403: NOT_OWN_HOTEL,
    404: 'Hotel not found, or the room is not in this hotel',
  })
  async getRoom(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Param('roomId', ParseObjectIdStringPipe) roomId: string,
  ): Promise<RoomResponseDto> {
    return toRoomResponse(
      await this.rooms.findOwnedOrThrow(user, id, roomId),
    );
  }

  @Patch(':id/rooms/:roomId')
  @Roles(Role.HOTEL_MODERATOR)
  @ApiCookieAuth()
  @ApiOperation({
    summary:
      "Edit a room's beds, occupancy or price, or deactivate or reactivate it (HTL-05, HTL-06)",
    description:
      'Fields left out are unchanged; null is rejected. Existing reservations keep the values they were made with. isActive: false deactivates the room (excluded from search); it is refused with 409 if a Confirmed reservation or an unexpired hold has a night from today on, and then nothing is changed. isActive: true reactivates it.',
  })
  @ApiParam({ name: 'id', description: 'Hotel id' })
  @ApiParam({ name: 'roomId', description: 'Room id' })
  @ApiOkResponse({ type: RoomResponseDto })
  @ApiErrors({
    400: 'Invalid id, or a field failed validation',
    401: NOT_LOGGED_IN,
    403: NOT_OWN_HOTEL,
    404: 'Hotel not found, or the room is not in this hotel',
    409: 'Deactivation refused: the room has a Confirmed reservation or an unexpired hold from today on',
  })
  async updateRoom(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Param('roomId', ParseObjectIdStringPipe) roomId: string,
    @Body() dto: UpdateRoomDto,
  ): Promise<RoomResponseDto> {
    const { isActive, ...fields } = dto;
    // Deactivate first: if it is refused, the other fields are not saved either.
    if (isActive === false) {
      await this.inventory.deactivate(user, id, roomId);
    } else if (isActive === true) {
      await this.inventory.reactivate(user, id, roomId);
    }
    return toRoomResponse(await this.rooms.update(user, id, roomId, fields));
  }

  @Delete(':id/rooms/:roomId')
  @HttpCode(204)
  @Roles(Role.HOTEL_MODERATOR)
  @ApiCookieAuth()
  @ApiOperation({
    summary: 'Delete a room that has never been reserved (HTL-06)',
    description:
      'Refused with 409 if the room has ever been in a reservation of any status (Pending Payment, Confirmed, Completed, Expired or Cancelled). Deactivate it instead.',
  })
  @ApiParam({ name: 'id', description: 'Hotel id' })
  @ApiParam({ name: 'roomId', description: 'Room id' })
  @ApiNoContentResponse({ description: 'Room deleted' })
  @ApiErrors({
    400: 'Invalid id',
    401: NOT_LOGGED_IN,
    403: NOT_OWN_HOTEL,
    404: 'Hotel not found, or the room is not in this hotel',
    409: 'The room has been reserved before',
  })
  deleteRoom(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Param('roomId', ParseObjectIdStringPipe) roomId: string,
  ): Promise<void> {
    return this.inventory.remove(user, id, roomId);
  }

  @Post(':id/rooms/:roomId/availability')
  @Roles(Role.HOTEL_MODERATOR)
  @ApiCookieAuth()
  @ApiOperation({
    summary: 'Add a bookable date range to a room (HTL-04)',
    description:
      'Nights [startDate, endDate): endDate is the first night NOT included, like a check-out date. The range must not overlap another bookable range of the room; adjacent ranges are fine. It cannot start in the past. A room with no bookable range cannot be booked.',
  })
  @ApiParam({ name: 'id', description: 'Hotel id' })
  @ApiParam({ name: 'roomId', description: 'Room id' })
  @ApiCreatedResponse({ type: RoomResponseDto })
  @ApiErrors({
    400: 'Invalid id, a date not in YYYY-MM-DD, a start in the past, or endDate not after startDate',
    401: NOT_LOGGED_IN,
    403: NOT_OWN_HOTEL,
    404: 'Hotel not found, or the room is not in this hotel',
    409: 'The range overlaps another bookable range, or the room was changed at the same time',
  })
  async addAvailability(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Param('roomId', ParseObjectIdStringPipe) roomId: string,
    @Body() dto: AddAvailabilityDto,
  ): Promise<RoomResponseDto> {
    return toRoomResponse(await this.inventory.addRange(user, id, roomId, dto));
  }

  @Patch(':id/rooms/:roomId/availability')
  @Roles(Role.HOTEL_MODERATOR)
  @ApiCookieAuth()
  @ApiOperation({
    summary:
      'Remove bookable dates, block dates or remove a block (HTL-05, HTL-06)',
    description:
      'action "removeRange" with startDate and endDate: those nights stop being bookable (a range is split if the middle is removed); refused if a Confirmed reservation or an unexpired hold has any of them. action "block" with startDate and endDate: those nights cannot be booked; at most 365 nights per block; refused if a Confirmed reservation, an unexpired hold or another block has any of them. action "unblock" with blockId: removes that block. Dates are nights [startDate, endDate), not starting in the past.',
  })
  @ApiParam({ name: 'id', description: 'Hotel id' })
  @ApiParam({ name: 'roomId', description: 'Room id' })
  @ApiOkResponse({ type: RoomResponseDto })
  @ApiErrors({
    400: 'Invalid id or action, a date not in YYYY-MM-DD, a start in the past, endDate not after startDate, or a block longer than 365 nights',
    401: NOT_LOGGED_IN,
    403: NOT_OWN_HOTEL,
    404: 'Hotel not found, the room is not in this hotel, or the block is not in this room',
    409: 'A reservation, a hold or another block has one of the nights, or the room was changed at the same time',
  })
  async updateAvailability(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Param('roomId', ParseObjectIdStringPipe) roomId: string,
    @Body() dto: UpdateAvailabilityDto,
  ): Promise<RoomResponseDto> {
    if (dto.action === 'unblock') {
      return toRoomResponse(
        await this.inventory.unblock(user, id, roomId, dto.blockId as string),
      );
    }
    // The DTO requires both dates for removeRange and block.
    const range = {
      startDate: dto.startDate as string,
      endDate: dto.endDate as string,
    };
    const room =
      dto.action === 'block'
        ? await this.inventory.block(user, id, roomId, range)
        : await this.inventory.removeRange(user, id, roomId, range);
    return toRoomResponse(room);
  }
}
