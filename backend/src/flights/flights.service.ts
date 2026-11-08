import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, isValidObjectId, Model, Types } from 'mongoose';
import { assertProviderModeratorOrThrow } from '../auth/ownership';
import { ProviderType } from '../users/user.enums';
import { AirlineActor, AirlinesService } from './airlines.service';
import { CabinDto, CreateFlightDto, UpdateCabinDto } from './dto/flight.dto';
import { FlightStatus } from './flight.enums';
import { localDateOf, localToUtc } from './flight-time';
import {
  AirportView,
  REFERENCE_DATA,
  ReferenceDataPort,
} from './flights.ports';
import { AirlineDocument } from './schemas/airline.schema';
import { Cabin, Flight, FlightDocument } from './schemas/flight.schema';

export interface BookableFlight {
  flight: FlightDocument;
  cabin: Cabin;
  airline: AirlineDocument;
}

const MS_PER_MINUTE = 60_000;
/** A cabin write is retried once if another request changed the flight between our read and write. */
const WRITE_ATTEMPTS = 2;

function isDuplicateKey(error: unknown): boolean {
  return (error as { code?: number })?.code === 11000;
}

@Injectable()
export class FlightsService {
  constructor(
    @InjectModel(Flight.name) private readonly flights: Model<Flight>,
    private readonly airlines: AirlinesService,
    @Inject(REFERENCE_DATA) private readonly referenceData: ReferenceDataPort,
  ) {}

  /**
   * FLT-03, FLT-04, GEN-06. The airline is the moderator's own. A deactivated
   * airline can still create flights (team decision, extends D3); its flights
   * stay out of search and cannot be booked.
   */
  async create(
    actor: AirlineActor,
    dto: CreateFlightDto,
  ): Promise<FlightDocument> {
    const assigned = actor.assignedProvider;
    if (assigned?.type !== ProviderType.AIRLINE) {
      throw new ForbiddenException('You do not manage an airline');
    }
    const airline = await this.airlines.getById(assigned.id);

    if (dto.departureAirport === dto.arrivalAirport) {
      throw new BadRequestException(
        'arrivalAirport must differ from departureAirport',
      );
    }
    const [from, to] = await Promise.all([
      this.findAirport('departureAirport', dto.departureAirport),
      this.findAirport('arrivalAirport', dto.arrivalAirport),
    ]);

    const departure = this.toUtc('departureLocal', dto.departureLocal, from);
    const arrival = this.toUtc('arrivalLocal', dto.arrivalLocal, to);
    if (arrival.getTime() <= departure.getTime()) {
      throw new BadRequestException(
        'The arrival must be after the departure (compared in UTC)',
      );
    }
    if (departure.getTime() <= Date.now()) {
      throw new BadRequestException('The departure cannot be in the past');
    }

    const cabins = dto.cabins ?? [];
    const classes = new Set(cabins.map((cabin) => cabin.class));
    if (classes.size !== cabins.length) {
      throw new ConflictException(
        'Each cabin class can be used only once per flight',
      );
    }

    try {
      return await this.flights.create({
        airlineId: airline._id,
        flightNumber: dto.flightNumber,
        departureAirport: from.iataCode,
        arrivalAirport: to.iataCode,
        departureTimeUtc: departure,
        arrivalTimeUtc: arrival,
        departureTimeZone: from.timeZone,
        arrivalTimeZone: to.timeZone,
        departureLocalDate: localDateOf(dto.departureLocal),
        durationMinutes:
          (arrival.getTime() - departure.getTime()) / MS_PER_MINUTE,
        cabins: cabins.map(newCabin),
      });
    } catch (error) {
      if (isDuplicateKey(error)) {
        throw new ConflictException(
          'This airline already has a flight with this number on that local departure date',
        );
      }
      throw error;
    }
  }

  /**
   * FLT-04. Allowed after bookings exist, on Scheduled flights only (team
   * decision). The write only matches if the class is still unused, so two
   * requests adding the same class cannot both succeed.
   */
  async addCabin(
    actor: AirlineActor,
    flightId: string,
    dto: CabinDto,
  ): Promise<FlightDocument> {
    for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
      const flight = await this.loadEditable(actor, flightId);
      if (flight.cabins.some((cabin) => cabin.class === dto.class)) {
        throw new ConflictException(
          `This flight already has a ${dto.class} cabin`,
        );
      }

      const { matchedCount } = await this.flights.updateOne(
        { ...editableFilter(flightId), 'cabins.class': { $ne: dto.class } },
        { $push: { cabins: newCabin(dto) } },
      );
      if (matchedCount > 0) return this.reload(flightId);
    }
    throw this.changedMeanwhile();
  }

  /**
   * FLT-04, FLT-05. Seats cannot go below booked + held: one atomic update
   * that only matches while seatsAvailable >= the seats removed, and while
   * totalSeats is still the value this request read. A price change does not
   * touch existing bookings, which keep their own price.
   */
  async updateCabin(
    actor: AirlineActor,
    flightId: string,
    cabinId: string,
    dto: UpdateCabinDto,
  ): Promise<FlightDocument> {
    if (dto.price === undefined && dto.totalSeats === undefined) {
      throw new BadRequestException('Send price, totalSeats or both');
    }

    for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
      const flight = await this.loadEditable(actor, flightId);
      const cabin = isValidObjectId(cabinId)
        ? flight.cabins.find((candidate) => candidate._id.equals(cabinId))
        : undefined;
      if (!cabin) throw new NotFoundException('Cabin not found');

      const removed =
        dto.totalSeats === undefined ? 0 : cabin.totalSeats - dto.totalSeats;
      if (removed > cabin.seatsAvailable) {
        throw new ConflictException(
          `totalSeats cannot go below the ${cabin.totalSeats - cabin.seatsAvailable} seats already booked or held`,
        );
      }

      const update: Record<string, Record<string, number>> = {};
      if (removed !== 0) {
        update.$inc = {
          'cabins.$.totalSeats': -removed,
          'cabins.$.seatsAvailable': -removed,
        };
      }
      if (dto.price !== undefined) {
        update.$set = { 'cabins.$.price': dto.price };
      }
      if (Object.keys(update).length === 0) return flight; // same seat count

      const { matchedCount } = await this.flights.updateOne(
        {
          ...editableFilter(flightId),
          cabins: {
            $elemMatch: {
              _id: cabin._id,
              totalSeats: cabin.totalSeats,
              seatsAvailable: { $gte: Math.max(removed, 0) },
            },
          },
        },
        update,
      );
      if (matchedCount > 0) return this.reload(flightId);
    }
    throw this.changedMeanwhile();
  }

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

  /** FLT-03: only airports in the seeded list (FLT-02). */
  private async findAirport(field: string, code: string): Promise<AirportView> {
    const airport = await this.referenceData.findByIata(code);
    if (!airport) {
      throw new BadRequestException(
        `${field} ${code} is not in the list of airports`,
      );
    }
    return airport;
  }

  private toUtc(field: string, local: string, airport: AirportView): Date {
    const result = localToUtc(local, airport.timeZone);
    if (result.ok) return result.utc;
    throw new BadRequestException(
      result.reason === 'gap'
        ? `${field} ${local} does not exist in ${airport.timeZone}: the clocks skip it when daylight saving time starts`
        : `${field} ${local} is not a valid date and time`,
    );
  }

  /** Own (403), existing (404), Scheduled and not yet departed (400). */
  private async loadEditable(
    actor: AirlineActor,
    flightId: string,
  ): Promise<FlightDocument> {
    const flight = await this.flights.findById(flightId);
    if (!flight) throw new NotFoundException('Flight not found');
    assertProviderModeratorOrThrow(
      actor,
      ProviderType.AIRLINE,
      flight.airlineId,
    );
    if (
      flight.status !== FlightStatus.SCHEDULED ||
      flight.departureTimeUtc.getTime() <= Date.now()
    ) {
      throw new BadRequestException(
        'Only Scheduled flights that have not departed can be changed',
      );
    }
    return flight;
  }

  private async reload(flightId: string): Promise<FlightDocument> {
    const flight = await this.flights.findById(flightId);
    if (!flight) throw new NotFoundException('Flight not found');
    return flight;
  }

  private changedMeanwhile(): ConflictException {
    return new ConflictException(
      'The flight was changed by another request; try again',
    );
  }
}

/** The write-time version of loadEditable's checks. */
function editableFilter(flightId: string): FilterQuery<Flight> {
  return {
    _id: flightId,
    status: FlightStatus.SCHEDULED,
    departureTimeUtc: { $gt: new Date() },
  };
}

/** A new cabin has no bookings or holds, so every seat is available. */
function newCabin(dto: CabinDto) {
  return {
    _id: new Types.ObjectId(),
    class: dto.class,
    totalSeats: dto.totalSeats,
    seatsBooked: 0,
    seatsHeld: 0,
    seatsAvailable: dto.totalSeats,
    price: dto.price,
    freeBagsPerPassenger: dto.freeBagsPerPassenger,
    maxBagWeightKg: dto.maxBagWeightKg,
  };
}
