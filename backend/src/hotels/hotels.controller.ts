import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser, Roles } from '../auth/decorators';
import {
  ApiErrors,
  NOT_ADMIN,
  NOT_INTEGRATED,
  NOT_LOGGED_IN,
} from '../common/api-errors';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';
import { Role } from '../users/user.enums';
import {
  CreateHotelDto,
  HotelPolicyDto,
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
import { HotelsService } from './hotels.service';
import { RoomsService } from './rooms.service';

const NOT_OWN_HOTEL =
  'Not a hotel moderator, not the moderator of this hotel, or a password change is required';

/**
 * The single controller for /api/hotels. Member 5's GET routes (search, :id,
 * rooms/available, reservations, reviews) are added here too, calling his
 * service; static routes go before :id. See docs/api/HOTELS-DESIGN.md section 5.
 */
@ApiTags('Hotels')
@Controller('hotels')
export class HotelsController {
  constructor(
    private readonly hotels: HotelsService,
    private readonly rooms: RoomsService,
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
    501: NOT_INTEGRATED,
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
    501: NOT_INTEGRATED,
  })
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() dto: UpdateHotelDto,
  ): Promise<HotelResponseDto> {
    return toHotelResponse(await this.hotels.update(user, id, dto));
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
    @Body() dto: HotelPolicyDto,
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

  // Member 5's GET :id/rooms/available must be declared before any
  // GET :id/rooms/:roomId route, if one is added later.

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

  @Patch(':id/rooms/:roomId')
  @Roles(Role.HOTEL_MODERATOR)
  @ApiCookieAuth()
  @ApiOperation({
    summary: "Edit a room's beds, occupancy or price (HTL-05)",
    description:
      'Fields left out are unchanged; null is rejected. Existing reservations keep the values they were made with.',
  })
  @ApiParam({ name: 'id', description: 'Hotel id' })
  @ApiParam({ name: 'roomId', description: 'Room id' })
  @ApiOkResponse({ type: RoomResponseDto })
  @ApiErrors({
    400: 'Invalid id, or a field failed validation',
    401: NOT_LOGGED_IN,
    403: NOT_OWN_HOTEL,
    404: 'Hotel not found, or the room is not in this hotel',
  })
  async updateRoom(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Param('roomId', ParseObjectIdStringPipe) roomId: string,
    @Body() dto: UpdateRoomDto,
  ): Promise<RoomResponseDto> {
    return toRoomResponse(await this.rooms.update(user, id, roomId, dto));
  }
}
