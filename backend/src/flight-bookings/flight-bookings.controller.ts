import {
  ConflictException,
  Controller,
  Get,
  Param,
  Body,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { ApiProduces, ApiTags } from '@nestjs/swagger';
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

@ApiTags('flight-bookings')
@Controller('flight-bookings')
export class FlightBookingsController {
  constructor(
    private readonly bookings: FlightBookingsService,
    private readonly etickets: EticketService,
  ) {}

  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: FlightBookingQueryDto,
  ) {
    return this.bookings.listForUser(user.id, query.group, query.page);
  }

  @Post()
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateFlightBookingDto,
  ) {
    return this.bookings.createPendingForUser(user.id, dto);
  }

  @Get(':id')
  async get(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const booking = await this.bookings.getOwnedBooking(id, user.id);
    assertOwnerOrThrow(user, booking.userId);
    return booking;
  }

  @Post(':id/cancel')
  async cancel(
    @Param('id') id: string,
    @Body() body: BookingConfirmationDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ cancelled: true }> {
    if (!body.confirm) {
      throw new ConflictException('Cancellation must be confirmed');
    }
    await this.bookings.cancelConfirmed(id, user.id);
    return { cancelled: true };
  }

  @Get(':id/eticket')
  @ApiProduces('application/pdf')
  async downloadEticket(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<StreamableFile> {
    const bookings = await this.bookings.getOwnedBookingGroup(id, user.id);
    const booking = bookings[0];
    assertOwnerOrThrow(user, booking.userId);
    const pdf = await this.etickets.getOrCreate(booking, bookings);
    const fileKey = booking.roundTripGroupId ?? id;
    return new StreamableFile(pdf, {
      type: 'application/pdf',
      disposition: `attachment; filename="${fileKey}.pdf"`,
    });
  }
}
