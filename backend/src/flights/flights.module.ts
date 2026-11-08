import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AirlinesController } from './airlines.controller';
import { AirlinesService } from './airlines.service';
import { AirportsController } from './airports.controller';
import { BOOKINGS, NOTIFIER, REFERENCE_DATA, UPLOADS } from './flights.ports';
import { FlightsService } from './flights.service';
import {
  bookingsStub,
  notifierStub,
  referenceDataStub,
  uploadsStub,
} from './flights.stubs';
import { Airline, AirlineSchema } from './schemas/airline.schema';
import { Flight, FlightSchema } from './schemas/flight.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Airline.name, schema: AirlineSchema },
      { name: Flight.name, schema: FlightSchema },
    ]),
  ],
  controllers: [AirportsController, AirlinesController],
  providers: [
    AirlinesService,
    FlightsService,
    // Each owner replaces one line with { provide: TOKEN, useExisting: TheirService }.
    { provide: REFERENCE_DATA, useValue: referenceDataStub },
    { provide: UPLOADS, useValue: uploadsStub },
    { provide: NOTIFIER, useValue: notifierStub },
    { provide: BOOKINGS, useValue: bookingsStub },
  ],
  // MongooseModule gives Member 3 the Flight model for the atomic seat updates.
  exports: [AirlinesService, FlightsService, MongooseModule],
})
export class FlightsModule {}
