import { forwardRef, Module } from '@nestjs/common';
import { FlightBookingsModule } from '../flight-bookings/flight-bookings.module';
import { FlightBookingsService } from '../flight-bookings/flight-bookings.service';
import { MongooseModule } from '@nestjs/mongoose';
import { ReferenceDataModule } from '../reference-data/reference-data.module';
import { ReferenceDataService } from '../reference-data/reference-data.service';
import { AirlinesController } from './airlines.controller';
import { AirlinesService } from './airlines.service';
import { AirportsController } from './airports.controller';
import { BOOKING_SEATS } from './booking-seats.port';
import { FlightSeatsService } from './flight-seats.service';
import { FlightStatusJob } from './flight-status.job';
import { FlightsController } from './flights.controller';
import { BOOKINGS, REFERENCE_DATA, UPLOADS } from './flights.ports';
import { FlightsService } from './flights.service';
import { UploadsService } from '../uploads/uploads.service';
import { Airline, AirlineSchema } from './schemas/airline.schema';
import { Flight, FlightSchema } from './schemas/flight.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Airline.name, schema: AirlineSchema },
      { name: Flight.name, schema: FlightSchema },
    ]),
    // Member 6's airports (FLT-02, FLT-03), imported here as his module asks.
    ReferenceDataModule,
    forwardRef(() => FlightBookingsModule),
  ],
  controllers: [AirportsController, AirlinesController, FlightsController],
  providers: [
    AirlinesService,
    FlightsService,
    // FLT-30, on Member 6's ScheduleModule.forRoot() in app.module.ts.
    FlightStatusJob,
    { provide: REFERENCE_DATA, useExisting: ReferenceDataService },
    // NOTIFIER is not bound here: it comes from Member 6's global IntegrationModule.
    // UploadsService also comes from that module, so UploadsModule is not imported.
    { provide: UPLOADS, useExisting: UploadsService },
    { provide: BOOKINGS, useExisting: FlightBookingsService },
    // FLT-28: the seat map, and the port Member 3 calls for seat selection.
    FlightSeatsService,
    { provide: BOOKING_SEATS, useExisting: FlightSeatsService },
  ],
  // MongooseModule gives Member 3 the Flight model for the atomic seat updates.
  exports: [AirlinesService, FlightsService, MongooseModule, BOOKING_SEATS],
})
export class FlightsModule {}
