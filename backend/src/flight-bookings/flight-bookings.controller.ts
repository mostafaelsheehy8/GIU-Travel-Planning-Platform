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
  FlightBookingResponseDto,
  FlightBookingsPageDto,
} from './flight-booking-response.dto';
import { ApiErrors, NOT_LOGGED_IN } from '../common/api-errors';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';

const NOT_A_USER = 'Not a registered user (USER role required)';

@ApiTags('flight-bookings')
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
      'Grouped as Upcoming, Past or Cancelled, 10 per page. Expired holds ' +
      'are never shown.',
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
      'Holds the seats and creates a Pending Payment booking with the ' +
      'passengers, baggage and total. A round trip (two segments) returns ' +
      'one booking per leg. Pay for it through the payments API before the ' +
      'hold expires.',
  })
  @ApiCreatedResponse({
    description:
      'One booking for a one-way trip, or an array of two for a round trip',
    schema: {
      oneOf: [
        { $ref: '#/components/schemas/FlightBookingResponseDto' },
        {
          type: 'array',
          items: { $ref: '#/components/schemas/FlightBookingResponseDto' },
        },
      ],
    },
  })
  @ApiErrors({
    400: 'A field failed validation',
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

  @Get(':id')
  @ApiOperation({ summary: 'Get one of my flight bookings (FLT-25)' })
  @ApiOkResponse({ type: FlightBookingResponseDto })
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
    const booking = await this.bookings.getOwnedBooking(id, user.id);
    assertOwnerOrThrow(user, booking.userId);
    return booking;
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Cancel my confirmed flight booking (FLT-26)',
    description:
      'Requires { "confirm": true }. The seats are released, the refund ' +
      "follows the airline's cancellation policy and the user is notified. " +
      'Both legs of a round trip are cancelled together.',
  })
  @ApiOkResponse({ type: FlightBookingCancelledDto })
  @ApiErrors({
    400: 'Invalid id, or confirmation is not true',
    401: NOT_LOGGED_IN,
    403: NOT_A_USER,
    404: 'Flight booking not found',
    409: 'The booking cannot be cancelled',
  })
  async cancel(
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() body: BookingConfirmationDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ cancelled: true }> {
    await this.bookings.cancelConfirmed(id, user.id);
    return { cancelled: true };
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
