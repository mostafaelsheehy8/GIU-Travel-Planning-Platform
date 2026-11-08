import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ReferenceDataModule } from '../reference-data/reference-data.module';
import { ReferenceDataService } from '../reference-data/reference-data.service';
import { AirlinesController } from './airlines.controller';
import { AirlinesService } from './airlines.service';
import { AirportsController } from './airports.controller';
import { FlightsController } from './flights.controller';
import { BOOKINGS, NOTIFIER, REFERENCE_DATA, UPLOADS } from './flights.ports';
import { FlightsService } from './flights.service';
import { bookingsStub, notifierStub, uploadsStub } from './flights.stubs';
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
  ],
  controllers: [AirportsController, AirlinesController, FlightsController],
  providers: [
    AirlinesService,
    FlightsService,
    { provide: REFERENCE_DATA, useExisting: ReferenceDataService },
    // Each owner replaces one line with { provide: TOKEN, useExisting: TheirService }.
    { provide: UPLOADS, useValue: uploadsStub },
    { provide: NOTIFIER, useValue: notifierStub },
    { provide: BOOKINGS, useValue: bookingsStub },
  ],
  // MongooseModule gives Member 3 the Flight model for the atomic seat updates.
  exports: [AirlinesService, FlightsService, MongooseModule],
})
export class FlightsModule {}
