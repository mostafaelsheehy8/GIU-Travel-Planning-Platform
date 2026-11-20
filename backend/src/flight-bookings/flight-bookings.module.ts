import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { FlightsModule } from '../flights/flights.module';
import { FLIGHT_PAYMENT_TARGET } from '../integration/payment.ports';
import { FlightBooking, FlightBookingSchema } from './flight-booking.schema';
import { FlightBookingsService } from './flight-bookings.service';
import { FlightBookingsController } from './flight-bookings.controller';
import { EticketService } from './eticket.service';
import { FlightBookingChangesService } from './flight-booking-changes.service';
import { FlightBookingSeatsService } from './flight-booking-seats.service';
import { FlightBookingCompletionJob } from './flight-booking-completion.job';
import {
  FlightAdminBookingsSource,
  FlightBookingActivitySource,
} from './booking-sources';
import { PassengerValidationService } from './passenger-validation.service';
import { SeatInventoryService } from './seat-inventory.service';
import { ReferenceDataModule } from '../reference-data/reference-data.module';
import { ItineraryBookingsService } from './itinerary-bookings.service';
import { FLIGHT_BOOKINGS_FOR_ITINERARY } from './itinerary-bookings.port';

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
    // FLT-27 (Bonus): changing a Confirmed booking to another flight.
    FlightBookingChangesService,
    // FLT-28 (Bonus): seats chosen in a booking, through Member 2's port.
    FlightBookingSeatsService,
    PassengerValidationService,
    SeatInventoryService,
    EticketService,
    // GEN-11, on Member 6's ScheduleModule.forRoot() in app.module.ts.
    FlightBookingCompletionJob,
    FlightBookingActivitySource,
    FlightAdminBookingsSource,
    { provide: FLIGHT_PAYMENT_TARGET, useExisting: FlightBookingsService },
    ItineraryBookingsService,
    {
      provide: FLIGHT_BOOKINGS_FOR_ITINERARY,
      useExisting: ItineraryBookingsService,
    },
  ],
  controllers: [FlightBookingsController],
  exports: [
    // Member 7's ITN-27 (Bonus): link a user's flight trips to itinerary days.
    FLIGHT_BOOKINGS_FOR_ITINERARY,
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
