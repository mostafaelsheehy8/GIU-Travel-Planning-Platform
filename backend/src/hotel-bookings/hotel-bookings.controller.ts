import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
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
  RequireVerifiedEmail,
  Roles,
} from '../auth/decorators';
import { ApiErrors, NOT_LOGGED_IN } from '../common/api-errors';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';
import { Role } from '../users/user.enums';
import {
  CancelReservationDto,
  CancellationQuoteDto,
} from './dto/cancel-reservation.dto';
import { CreateHotelReservationDto } from './dto/create-hotel-reservation.dto';
import {
  CreateHotelReviewDto,
  MyHotelReviewDto,
  UpdateHotelReviewDto,
} from './dto/hotel-review.dto';
import { HotelCancellationsService } from './hotel-cancellations.service';
import { HotelReviewsService } from './hotel-reviews.service';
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
  constructor(
    private readonly reservations: HotelReservationsService,
    private readonly cancellations: HotelCancellationsService,
    private readonly reviews: HotelReviewsService,
  ) {}

  @Post()
  @Roles(Role.USER)
  @RequireVerifiedEmail()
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
    403: 'Only registered users can book, after verifying their email (ACC-02)',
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

  @Get(':id/review')
  @Roles(Role.USER)
  @ApiOperation({
    summary: 'Read my review of this reservation (HTL-23)',
    description:
      'For the reservation page: shows the review and whether to offer ' +
      '"write" or "edit". A review hidden by an admin is returned with ' +
      'hidden true. 404 when the stay has no review yet.',
  })
  @ApiParam({ name: 'id', description: 'Reservation id' })
  @ApiOkResponse({ type: MyHotelReviewDto })
  @ApiErrors({
    400: 'Invalid id',
    401: NOT_LOGGED_IN,
    403: 'Only registered users have reservations',
    404: 'No review for this reservation',
  })
  getReview(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<MyHotelReviewDto> {
    return this.reviews.findOwn(user, id);
  }

  @Post(':id/review')
  @Roles(Role.USER)
  @ApiOperation({
    summary: 'Review my Completed stay (HTL-23)',
    description:
      'One rating (1-5) and an optional review (at most 1000 characters) ' +
      'per Completed reservation, however many rooms it has. Blank text ' +
      'counts as no text. A review an admin deleted cannot be posted again.',
  })
  @ApiParam({ name: 'id', description: 'Reservation id' })
  @ApiCreatedResponse({ type: MyHotelReviewDto })
  @ApiErrors({
    400: 'Invalid id, rating or text',
    401: NOT_LOGGED_IN,
    403: 'Only registered users have reservations',
    404: "Not found, another user's, or an expired hold",
    409: 'Not Completed, already reviewed, or removed by an admin',
  })
  createReview(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() dto: CreateHotelReviewDto,
  ): Promise<MyHotelReviewDto> {
    return this.reviews.create(user, id, dto);
  }

  @Patch(':id/review')
  @Roles(Role.USER)
  @ApiOperation({
    summary: 'Edit my review (HTL-23)',
    description:
      'Change the rating and/or the text; fields left out are unchanged and ' +
      'blank text removes it. A review an admin has hidden cannot be edited.',
  })
  @ApiParam({ name: 'id', description: 'Reservation id' })
  @ApiOkResponse({ type: MyHotelReviewDto })
  @ApiErrors({
    400: 'Invalid id, rating or text, or nothing to change',
    401: NOT_LOGGED_IN,
    403: 'Only registered users have reservations',
    404: 'No review for this reservation',
    409: 'Hidden by an admin',
  })
  updateReview(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() dto: UpdateHotelReviewDto,
  ): Promise<MyHotelReviewDto> {
    return this.reviews.update(user, id, dto);
  }

  @Delete(':id/review')
  @HttpCode(204)
  @Roles(Role.USER)
  @ApiOperation({
    summary: 'Delete my review (HTL-23)',
    description:
      'Removes it completely, so the stay can be reviewed again. The ' +
      "hotel's average no longer includes it.",
  })
  @ApiParam({ name: 'id', description: 'Reservation id' })
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiErrors({
    400: 'Invalid id',
    401: NOT_LOGGED_IN,
    403: 'Only registered users have reservations',
    404: 'No review for this reservation',
  })
  deleteReview(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<void> {
    return this.reviews.removeOwn(user, id);
  }

  @Get(':id/cancellation-quote')
  @Roles(Role.USER)
  @ApiOperation({
    summary: 'See the refund before cancelling (HTL-21)',
    description:
      'The refund if the reservation were cancelled today: the tier with the ' +
      'highest threshold not above the days left before check-in (HTL-10), ' +
      'applied to the full total and rounded down to a whole cent. The tiers ' +
      'are the ones copied when the reservation was made.',
  })
  @ApiParam({ name: 'id', description: 'Reservation id' })
  @ApiOkResponse({ type: CancellationQuoteDto })
  @ApiErrors({
    400: 'Invalid id',
    401: NOT_LOGGED_IN,
    403: 'Only registered users have reservations',
    404: "Not found, another user's, or an expired hold",
    409: 'Not Confirmed, or the check-in date has been reached',
  })
  cancellationQuote(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<CancellationQuoteDto> {
    return this.cancellations.quote(user.id, id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @Roles(Role.USER)
  @ApiOperation({
    summary: 'Cancel my reservation as a whole (HTL-21)',
    description:
      'Requires { "confirm": true }. Only a Confirmed reservation, before its ' +
      'check-in date. It becomes Cancelled, all its rooms are released for ' +
      'those dates, the user is notified and the refund shown by ' +
      'cancellation-quote is created (PAY-03). Partial cancellation is not ' +
      'supported. If creating the refund fails, the reservation stays ' +
      'Cancelled and calling this again retries the refund.',
  })
  @ApiParam({ name: 'id', description: 'Reservation id' })
  @ApiOkResponse({ type: HotelReservationDto })
  @ApiErrors({
    400: 'Invalid id, or confirm is not true',
    401: NOT_LOGGED_IN,
    403: 'Only registered users have reservations',
    404: "Not found, another user's, or an expired hold",
    409: 'Not Confirmed, or the check-in date has been reached',
  })
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() _dto: CancelReservationDto,
  ): Promise<HotelReservationDto> {
    return this.cancellations.cancel(user.id, id);
  }
}
