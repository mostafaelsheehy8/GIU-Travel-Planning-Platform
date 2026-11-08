import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AirlinesService } from './airlines.service';
import { FlightsService } from './flights.service';
import { Airline, AirlineSchema } from './schemas/airline.schema';
import { Flight, FlightSchema } from './schemas/flight.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Airline.name, schema: AirlineSchema },
      { name: Flight.name, schema: FlightSchema },
    ]),
  ],
  providers: [AirlinesService, FlightsService],
  // MongooseModule gives Member 3 the Flight model for the atomic seat updates.
  exports: [AirlinesService, FlightsService, MongooseModule],
})
export class FlightsModule {}
