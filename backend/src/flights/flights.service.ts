import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import { AirlinesService } from './airlines.service';
import { FlightStatus } from './flight.enums';
import { AirlineDocument } from './schemas/airline.schema';
import { Cabin, Flight, FlightDocument } from './schemas/flight.schema';

export interface BookableFlight {
  flight: FlightDocument;
  cabin: Cabin;
  airline: AirlineDocument;
}

@Injectable()
export class FlightsService {
  constructor(
    @InjectModel(Flight.name) private readonly flights: Model<Flight>,
    private readonly airlines: AirlinesService,
  ) {}

  /**
   * For Member 3 before a new booking (FLT-22, FLT-30). Checks the flight only:
   * whether the airline is active is ProviderStatusService.assertBookable's job.
   */
  async findBookable(
    flightId: string,
    cabinId: string,
  ): Promise<BookableFlight> {
    const flight = isValidObjectId(flightId)
      ? await this.flights.findById(flightId)
      : null;
    if (!flight) throw new NotFoundException('Flight not found');

    const cabin = isValidObjectId(cabinId)
      ? flight.cabins.find((candidate) => candidate._id.equals(cabinId))
      : undefined;
    if (!cabin) throw new NotFoundException('Cabin not found');

    if (flight.status !== FlightStatus.SCHEDULED) {
      throw new ConflictException(
        `The flight is ${flight.status} and cannot be booked`,
      );
    }
    // Checked as well as the status, because the Departed job runs only once a minute.
    if (flight.departureTimeUtc.getTime() <= Date.now()) {
      throw new ConflictException('The flight has already departed');
    }

    const airline = await this.airlines.findById(flight.airlineId.toString());
    if (!airline) throw new NotFoundException('Airline not found');

    return { flight, cabin, airline };
  }
}
