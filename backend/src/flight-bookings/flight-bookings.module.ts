import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { FlightsModule } from '../flights/flights.module';
import { FLIGHT_PAYMENT_TARGET } from '../integration/payment.ports';
import { FlightBooking, FlightBookingSchema } from './flight-booking.schema';
import { FlightBookingsService } from './flight-bookings.service';
import { FlightBookingsController } from './flight-bookings.controller';
import { EticketService } from './eticket.service';
import {
  FlightAdminBookingsSource,
  FlightBookingActivitySource,
} from './booking-sources';
import { PassengerValidationService } from './passenger-validation.service';
import { SeatInventoryService } from './seat-inventory.service';
import { ReferenceDataModule } from '../reference-data/reference-data.module';

@Module({
  imports: [
    forwardRef(() => FlightsModule),
    ReferenceDataModule,
    MongooseModule.forFeature([
      { name: FlightBooking.name, schema: FlightBookingSchema },
    ]),
  ],
  providers: [
    FlightBookingsService,
    PassengerValidationService,
    SeatInventoryService,
    EticketService,
    FlightBookingActivitySource,
    FlightAdminBookingsSource,
    { provide: FLIGHT_PAYMENT_TARGET, useExisting: FlightBookingsService },
  ],
  controllers: [FlightBookingsController],
  exports: [
    MongooseModule,
    PassengerValidationService,
    SeatInventoryService,
    FlightBookingsService,
    FLIGHT_PAYMENT_TARGET,
    FlightBookingActivitySource,
    FlightAdminBookingsSource,
  ],
})
export class FlightBookingsModule {}
