import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser, Roles } from '../auth/decorators';
import { ApiErrors, NOT_LOGGED_IN } from '../common/api-errors';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';
import { Role } from '../users/user.enums';
import { CreateHotelReservationDto } from './dto/create-hotel-reservation.dto';
import { HotelReservationQueryDto } from './dto/hotel-reservation-query.dto';
import {
  HotelReservationDto,
  HotelReservationsPageDto,
} from './dto/hotel-reservation.dto';
import { HotelReservationsService } from './hotel-reservations.service';

/** A registered user's own hotel reservations (HTL-16 to HTL-21). */
@ApiTags('Hotel bookings')
@ApiCookieAuth()
@Controller('hotel-bookings')
export class HotelBookingsController {
  constructor(private readonly reservations: HotelReservationsService) {}

  @Post()
  @Roles(Role.USER)
  @ApiOperation({
    summary: 'Hold rooms for 10 minutes before payment (HTL-16, HTL-18)',
    description:
      'Holds every selected room of one hotel for the same dates as one ' +
      'Pending Payment reservation, or nothing if any room is unavailable. ' +
      'Each room lists its adults and the ages of its children (0-17); ' +
      'the reservation needs at least one adult, each room at least one ' +
      'guest, and no room more guests than its maximum occupancy. ' +
      "The total is the sum of each room's current price per night times " +
      'the number of nights, in USD cents, and is kept even if prices change.',
  })
  @ApiCreatedResponse({ type: HotelReservationDto })
  @ApiErrors({
    400: 'Invalid dates, rooms or guests',
    401: NOT_LOGGED_IN,
    403: 'Only registered users can book',
    404: 'Hotel not found',
    409: 'A room is taken, blocked or not bookable on a night, or the hotel is deactivated',
  })
  hold(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateHotelReservationDto,
  ): Promise<HotelReservationDto> {
    return this.reservations.hold(user, dto);
  }

  @Get()
  @Roles(Role.USER)
  @ApiOperation({
    summary: 'List my hotel reservations by group (HTL-20)',
    description:
      'Upcoming: Confirmed stays that have not ended (including a stay in ' +
      'progress) and holds still awaiting payment. Past: Completed stays and ' +
      'Confirmed stays whose check-out date has passed. Cancelled: cancelled ' +
      'reservations. Expired holds are not shown. Newest stay first, 10 per ' +
      'page. Dates use the platform time zone (Africa/Cairo).',
  })
  @ApiOkResponse({ type: HotelReservationsPageDto })
  @ApiErrors({
    400: 'Invalid group or page',
    401: NOT_LOGGED_IN,
    403: 'Only registered users have reservations',
  })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: HotelReservationQueryDto,
  ): Promise<HotelReservationsPageDto> {
    return this.reservations.listForUser(user.id, query.group, query.page);
  }

  @Get(':id')
  @Roles(Role.USER)
  @ApiOperation({
    summary: 'Open the full details of one of my hotel reservations (HTL-20)',
  })
  @ApiParam({ name: 'id', description: 'Reservation id' })
  @ApiOkResponse({ type: HotelReservationDto })
  @ApiErrors({
    400: 'Invalid id',
    401: NOT_LOGGED_IN,
    403: 'Only registered users have reservations',
    404: "Not found, another user's, or an expired hold",
  })
  details(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<HotelReservationDto> {
    return this.reservations.getOwned(user.id, id);
  }
}
