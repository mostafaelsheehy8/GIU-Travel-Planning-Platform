import { Body, Controller, Post } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser, Roles } from '../auth/decorators';
import { ApiErrors, NOT_INTEGRATED, NOT_LOGGED_IN } from '../common/api-errors';
import { Role } from '../users/user.enums';
import { CreateHotelReservationDto } from './dto/create-hotel-reservation.dto';
import { HotelReservationDto } from './dto/hotel-reservation.dto';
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
    501: NOT_INTEGRATED,
  })
  hold(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateHotelReservationDto,
  ): Promise<HotelReservationDto> {
    return this.reservations.hold(user, dto);
  }
}
