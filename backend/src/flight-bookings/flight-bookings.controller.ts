import {
  Controller,
  Get,
  Param,
  Body,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOkResponse,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../auth/decorators';
import { assertOwnerOrThrow } from '../auth/ownership';
import { EticketService } from './eticket.service';
import { FlightBookingsService } from './flight-bookings.service';
import { FlightBookingQueryDto } from './flight-booking-query.dto';
import { BookingConfirmationDto } from './booking-confirmation.dto';
import { CreateFlightBookingDto } from './create-flight-booking.dto';
import {
  ApiErrors,
  NOT_LOGGED_IN,
} from '../common/api-errors';

@ApiTags('flight-bookings')
@ApiCookieAuth()
@Controller('flight-bookings')
export class FlightBookingsController {
  constructor(
    private readonly bookings: FlightBookingsService,
    private readonly etickets: EticketService,
  ) {}

  @Get()
  @ApiOkResponse({ description: 'Paginated user flight bookings' })
  @ApiErrors({
    401: NOT_LOGGED_IN,
    400: 'Invalid booking group or page',
  })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: FlightBookingQueryDto,
  ) {
    return this.bookings.listForUser(user.id, query.group, query.page);
  }

  @Post()
  @ApiOkResponse({ description: 'Pending flight booking hold created' })
  @ApiErrors({
    400: 'A field failed validation',
    401: NOT_LOGGED_IN,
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
  @ApiOkResponse({ description: 'Owned flight booking details' })
  @ApiErrors({
    401: NOT_LOGGED_IN,
    404: 'Flight booking not found',
  })
  async get(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const booking = await this.bookings.getOwnedBooking(id, user.id);
    assertOwnerOrThrow(user, booking.userId);
    return booking;
  }

  @Post(':id/cancel')
  @ApiOkResponse({ description: 'Flight booking cancelled' })
  @ApiErrors({
    400: 'Confirmation must be true',
    401: NOT_LOGGED_IN,
    404: 'Flight booking not found',
    409: 'The booking cannot be cancelled',
    501: 'Refund or notification integration is not available',
  })
  async cancel(
    @Param('id') id: string,
    @Body() body: BookingConfirmationDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ cancelled: true }> {
    await this.bookings.cancelConfirmed(id, user.id);
    return { cancelled: true };
  }

  @Get(':id/e-ticket')
  @ApiProduces('application/pdf')
  @ApiOkResponse({
    description: 'PDF e-ticket',
    schema: { type: 'string', format: 'binary' },
  })
  @ApiErrors({
    401: NOT_LOGGED_IN,
    404: 'Booking, airline, flight, or airport data was not found',
    409: 'The booking is not Confirmed or Completed',
  })
  async downloadEticket(
    @Param('id') id: string,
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
