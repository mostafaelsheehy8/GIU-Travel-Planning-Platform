import {
  Controller,
  Get,
  HttpCode,
  Param,
  Body,
  Patch,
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
import { ChangeSeatsDto, SeatChangeResultDto } from './change-seats.dto';
import { FlightBookingSeatsService } from './flight-booking-seats.service';
import {
  ChangeFlightDto,
  ChangeQuoteQueryDto,
  FlightChangeQuoteDto,
  FlightChangeResultDto,
} from './change-flight.dto';
import { FlightBookingChangesService } from './flight-booking-changes.service';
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
    private readonly changes: FlightBookingChangesService,
    private readonly seats: FlightBookingSeatsService,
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
      'for both. Pay through the payments API before the hold expires. ' +
      'FLT-28 (bonus): each segment may list `seats` as { passenger, seat }, ' +
      'by the passenger position (adults and children only); they are held ' +
      'with the booking, or 409 if one is taken.',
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
    400: 'A field failed validation, not 1 or 2 segments, or the return flight is not the reverse route after the outbound lands. A passenger rule (FLT-12b, FLT-19) names its field in `details`, e.g. `passengers.1.baggageBags`, or `passengers` for no adult or more infants than adults',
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

  @Get(':id/change-quote')
  @ApiOperation({
    summary:
      'See the fare difference before changing my flight (FLT-27, bonus)',
    description:
      'For one leg of a Confirmed booking: the new flight must fly the same ' +
      'route, in the same cabin class, with the same airline, and the old ' +
      'flight must not have departed. Returns both flights, the seats moved, ' +
      'the old and new fares and the difference (paid if higher, refunded ' +
      'if lower). Nothing is changed.',
  })
  @ApiOkResponse({ type: FlightChangeQuoteDto })
  @ApiErrors({
    400: 'Invalid id, another route or airline, or the same flight',
    401: NOT_LOGGED_IN,
    403: NOT_A_USER,
    404: 'Flight booking or flight not found',
    409: 'Not Confirmed, already departed, no matching cabin, the new flight cannot be booked, or a change is waiting for payment',
  })
  changeQuote(
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Query() query: ChangeQuoteQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.changes.quote(id, user.id, query.flightId);
  }

  @Patch(':id/change-flight')
  @ApiOperation({
    summary:
      'Change my confirmed flight booking to another flight (FLT-27, bonus)',
    description:
      'Requires { "flightId", "confirm": true }. Moves one leg (the :id) to ' +
      'a flight on the same route, cabin class and airline, holding its ' +
      'seats atomically. Same or lower fare: applied at once, and a lower ' +
      'fare refunds the difference. Higher fare: the change waits 10 minutes ' +
      'for payment of the difference with POST /api/payments { bookingType, ' +
      'bookingId, changeId } (the body is in `payment`); the webhook applies ' +
      'it, and an unpaid change expires and releases its seats. On a round ' +
      'trip the outbound must still land before the return leaves.',
  })
  @ApiOkResponse({ type: FlightChangeResultDto })
  @ApiErrors({
    400: 'Invalid id, confirm not true, another route or airline, the same flight, or a round trip out of order',
    401: NOT_LOGGED_IN,
    403: NOT_A_USER,
    404: 'Flight booking or flight not found',
    409: 'Not Confirmed, already departed, not enough seats, no matching cabin, the new flight cannot be booked, or another change is waiting for payment',
  })
  changeFlight(
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() dto: ChangeFlightDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.changes.request(id, user.id, dto.flightId);
  }

  @Patch(':id/seat')
  @ApiOperation({
    summary: 'Choose or change my seats on a flight (FLT-28, bonus)',
    description:
      'Sets the seats of one leg (the :id) to this list; an empty list ' +
      'removes them. One seat per adult or child, none for infants; labels ' +
      'come from GET /api/flights/:id/seats. Allowed while the hold is live ' +
      'or on a Confirmed booking before departure. The new seats are ' +
      'reserved first, so if one is taken nothing changes; on a Confirmed ' +
      'booking they are booked at once, and seats no longer used are freed.',
  })
  @ApiOkResponse({ type: SeatChangeResultDto })
  @ApiErrors({
    400: 'Invalid id or body, an infant, a passenger or seat twice, or a label outside the cabin',
    401: NOT_LOGGED_IN,
    403: NOT_A_USER,
    404: 'Flight booking, flight or cabin not found',
    409: 'Not held or Confirmed, the flight has departed, or a seat is taken',
  })
  changeSeats(
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() dto: ChangeSeatsDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.seats.change(id, user.id, dto.seats);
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
