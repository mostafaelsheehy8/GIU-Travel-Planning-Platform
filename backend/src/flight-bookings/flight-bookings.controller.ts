import {
  Controller,
  Get,
  HttpCode,
  Param,
  Body,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiExtraModels,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
  RequireVerifiedEmail,
  Roles,
} from '../auth/decorators';
import { Role } from '../users/user.enums';
import { assertOwnerOrThrow } from '../auth/ownership';
import { EticketService } from './eticket.service';
import { FlightBookingsService } from './flight-bookings.service';
import { FlightBookingQueryDto } from './flight-booking-query.dto';
import { BookingConfirmationDto } from './booking-confirmation.dto';
import { CreateFlightBookingDto } from './create-flight-booking.dto';
import {
  FlightBookingCancelledDto,
  FlightBookingCreatedLegDto,
  FlightBookingDetailsResponseDto,
  FlightBookingResponseDto,
  FlightBookingsPageDto,
  FlightCancellationQuoteDto,
} from './flight-booking-response.dto';
import { ApiErrors, NOT_LOGGED_IN } from '../common/api-errors';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';

const NOT_A_USER = 'Not a registered user (USER role required)';

@ApiTags('flight-bookings')
@ApiExtraModels(FlightBookingResponseDto, FlightBookingCreatedLegDto)
@ApiCookieAuth()
@Roles(Role.USER)
@Controller('flight-bookings')
export class FlightBookingsController {
  constructor(
    private readonly bookings: FlightBookingsService,
    private readonly etickets: EticketService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'List my flight bookings (FLT-25)',
    description:
      'Grouped as Upcoming, Past or Cancelled, 10 per page, newest trip ' +
      'first. A round trip is one entry with both legs. Each segment shows ' +
      "the flight number, airports, the flight's current local and UTC " +
      'times and the cabin class. Pending Payment shows in Upcoming while ' +
      'its hold lasts; Expired is never shown. A trip whose outbound flight ' +
      'has departed is Past.',
  })
  @ApiOkResponse({ type: FlightBookingsPageDto })
  @ApiErrors({
    401: NOT_LOGGED_IN,
    403: NOT_A_USER,
    400: 'Invalid booking group or page',
  })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: FlightBookingQueryDto,
  ) {
    return this.bookings.listForUser(user.id, query.group, query.page);
  }

  @Post()
  @RequireVerifiedEmail()
  @ApiOperation({
    summary: 'Book a one-way or round-trip flight (FLT-19, FLT-22, FLT-12)',
    description:
      'This is the FLT-22 hold. It holds the seats for 10 minutes and ' +
      'returns the booking summary (FLT-21): flight number, airports, local ' +
      'times, cabin class, passengers, baggage and total. A round trip (two ' +
      'segments) must fly the reverse route and leave after the outbound ' +
      'flight lands; it returns its two legs, each with tripTotalAmount ' +
      'for both. Pay through the payments API before the hold expires.',
  })
  @ApiCreatedResponse({
    description:
      'One booking for a one-way trip, or an array of two for a round trip',
    schema: {
      oneOf: [
        { $ref: '#/components/schemas/FlightBookingResponseDto' },
        {
          type: 'array',
          items: { $ref: '#/components/schemas/FlightBookingCreatedLegDto' },
        },
      ],
    },
  })
  @ApiErrors({
    400: 'A field failed validation, not 1 or 2 segments, or the return flight is not the reverse route after the outbound lands',
    401: NOT_LOGGED_IN,
    403: 'Not a registered user, or the email is not verified (ACC-02)',
    404: 'The flight, cabin, or airline does not exist',
    409: 'The flight or airline cannot be booked',
  })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateFlightBookingDto,
  ) {
    return this.bookings.createPendingForUser(user.id, dto);
  }

  @Get(':id/cancellation-quote')
  @ApiOperation({
    summary: 'See the refund before cancelling my flight booking (FLT-26)',
    description:
      "The refund from the outbound airline's cancellation tiers for the " +
      "days left before the outbound flight's current departure, on the " +
      'whole amount paid (both legs of a round trip). Nothing is changed.',
  })
  @ApiOkResponse({ type: FlightCancellationQuoteDto })
  @ApiErrors({
    400: 'Invalid id',
    401: NOT_LOGGED_IN,
    403: NOT_A_USER,
    404: 'Flight booking not found',
    409: 'The booking is not Confirmed, or the flight has departed',
  })
  quote(
    @Param('id', ParseObjectIdStringPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.bookings.quoteCancellation(id, user.id);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Get one of my flight bookings (FLT-25)',
    description:
      'The whole trip (both legs of a round trip) with flight details, ' +
      'local times, passengers, baggage, totals and, once cancelled, the ' +
      'refund and its status (PAY-03).',
  })
  @ApiOkResponse({ type: FlightBookingDetailsResponseDto })
  @ApiErrors({
    400: 'Invalid id',
    401: NOT_LOGGED_IN,
    403: NOT_A_USER,
    404: 'Flight booking not found',
  })
  async get(
    @Param('id', ParseObjectIdStringPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const trip = await this.bookings.getOwnedTrip(id, user.id);
    assertOwnerOrThrow(user, trip.userId);
    return trip;
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Cancel my confirmed flight booking (FLT-26)',
    description:
      'Requires { "confirm": true }. Allowed before the outbound flight ' +
      'departs. The seats are released, one refund for the amount shown by ' +
      'GET :id/cancellation-quote is created and the user is notified. Both ' +
      'legs of a round trip are cancelled together. A Pending Payment ' +
      'booking becomes Expired at once and its seats are released. Calling ' +
      'it again on a cancelled booking whose refund failed retries the refund.',
  })
  @ApiOkResponse({ type: FlightBookingCancelledDto })
  @ApiErrors({
    400: 'Confirmation must be true, or an invalid id',
    401: NOT_LOGGED_IN,
    403: NOT_A_USER,
    404: 'Flight booking not found',
    409: 'Already cancelled, not active, or the flight has departed',
  })
  cancel(
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() _body: BookingConfirmationDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.bookings.cancelConfirmed(id, user.id);
  }

  @Get(':id/e-ticket')
  @ApiOperation({
    summary: 'Download the PDF e-ticket of my booking (FLT-23)',
    description: 'Only for Confirmed and Completed bookings.',
  })
  @ApiProduces('application/pdf')
  @ApiOkResponse({
    description: 'PDF e-ticket',
    schema: { type: 'string', format: 'binary' },
  })
  @ApiErrors({
    400: 'Invalid id',
    401: NOT_LOGGED_IN,
    403: NOT_A_USER,
    404: 'Booking, airline, flight, or airport data was not found',
    409: 'The booking is not Confirmed or Completed',
  })
  async downloadEticket(
    @Param('id', ParseObjectIdStringPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<StreamableFile> {
    const bookings = await this.bookings.getOwnedBookingGroup(id, user.id);
    const booking = bookings[0];
    assertOwnerOrThrow(user, booking.userId);
    const pdf = await this.etickets.getOrCreate(booking, bookings);
    const reference = booking.reference ?? id;
    return new StreamableFile(pdf, {
      type: 'application/pdf',
      disposition: `attachment; filename="e-ticket-${reference}.pdf"`,
    });
  }
}
