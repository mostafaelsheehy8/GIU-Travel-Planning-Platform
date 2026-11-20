import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { BookingSeatsPort } from './booking-seats.port';
import { CabinClass, FlightStatus } from './flight.enums';
import { buildSeatRows, SEAT_LETTERS, SeatMapRow, seatIndex } from './seat-map';
import { Cabin, Flight } from './schemas/flight.schema';

/** Same as FlightsService: re-read and try again once if the cabin changed. */
const WRITE_ATTEMPTS = 2;

/** FLT-28: one cabin's public seat map (GET /api/flights/:id/seats). */
export interface SeatMapView {
  flightId: string;
  flightStatus: FlightStatus;
  cabinId: string;
  cabinClass: CabinClass;
  totalSeats: number;
  letters: string[];
  rows: SeatMapRow[];
}

type StoredCabin = Pick<
  Cabin,
  '_id' | 'class' | 'totalSeats' | 'seatAssignments'
>;

/**
 * FLT-28 seat selection (FLIGHTS-DESIGN.md §10). The seat map lives in each
 * embedded cabin (`seatAssignments`, taken seats only), so every change is one
 * atomic update of the flight document: no transaction, and never a read
 * followed by an unconditional write. Nothing here touches the cabin
 * counters; Member 3 keeps them and the seats in step (§10.7).
 */
@Injectable()
export class FlightSeatsService implements BookingSeatsPort {
  constructor(
    @InjectModel(Flight.name) private readonly flights: Model<Flight>,
  ) {}

  /**
   * GET /api/flights/:id/seats. Any flight status (like FLT-17 details); a
   * cancelled flight has no taken seats. Booking ids are never returned.
   */
  async getSeatMap(flightId: string, cabinId: string): Promise<SeatMapView> {
    const flight = isValidObjectId(flightId)
      ? await this.flights.findById(flightId).lean()
      : null;
    if (!flight) throw new NotFoundException('Flight not found');
    const cabin = findCabin(flight.cabins, cabinId);
    if (!cabin) throw new NotFoundException('Cabin not found');

    return {
      flightId: flight._id.toString(),
      flightStatus: flight.status,
      cabinId: cabin._id.toString(),
      cabinClass: cabin.class,
      totalSeats: cabin.totalSeats,
      letters: [...SEAT_LETTERS[cabin.class]],
      rows: buildSeatRows(
        cabin.class,
        cabin.totalSeats,
        cabin.seatAssignments ?? [],
      ),
    };
  }

  /**
   * §10.6. Splits the list into seats the booking already has (kept as they
   * are) and free seats (added as held), then pushes the free ones in one
   * update. The filter only matches while those seats are still free, the
   * booking's own seats are still its own, and totalSeats is the value read,
   * so a concurrent request can never take the same seat: the loser re-reads
   * and gets 409, with nothing added.
   */
  async reserveSeats(
    flightId: string,
    cabinId: string,
    seats: string[],
    bookingId: string,
  ): Promise<void> {
    const flightObjectId = toObjectId(flightId, 'flightId');
    const cabinObjectId = toObjectId(cabinId, 'cabinId');
    const booking = toObjectId(bookingId, 'bookingId');
    if (!Array.isArray(seats) || seats.length === 0) {
      throw new BadRequestException('Choose at least one seat');
    }
    if (new Set(seats).size !== seats.length) {
      throw new BadRequestException('A seat is listed more than once');
    }

    for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
      const flight = await this.flights.findById(flightObjectId).lean();
      if (!flight) throw new NotFoundException('Flight not found');
      const cabin = findCabin(flight.cabins, cabinId);
      if (!cabin) throw new NotFoundException('Cabin not found');
      assertReservable(flight);

      const outside = seats.filter(
        (seat) => seatIndex(cabin.class, cabin.totalSeats, seat) === -1,
      );
      if (outside.length > 0) {
        throw new BadRequestException(
          `Not a seat of this ${cabin.class} cabin: ${outside.join(', ')}`,
        );
      }

      const owners = new Map(
        (cabin.seatAssignments ?? []).map((item) => [
          item.seat,
          item.bookingId,
        ]),
      );
      const takenByOthers = seats.filter(
        (seat) => owners.has(seat) && !owners.get(seat)!.equals(booking),
      );
      if (takenByOthers.length > 0) {
        throw new ConflictException(
          `Already taken by another booking: ${takenByOthers.join(', ')}`,
        );
      }

      const own = seats.filter((seat) => owners.has(seat));
      const toAdd = seats.filter((seat) => !owners.has(seat));
      if (toAdd.length === 0) return; // the booking already has every seat

      const now = new Date();
      const cabinMatch: Record<string, unknown> = {
        _id: cabinObjectId,
        totalSeats: cabin.totalSeats,
        'seatAssignments.seat': { $nin: toAdd },
      };
      if (own.length > 0) {
        cabinMatch.seatAssignments = {
          $all: own.map((seat) => ({
            $elemMatch: { seat, bookingId: booking },
          })),
        };
      }

      const { matchedCount } = await this.flights.updateOne(
        {
          _id: flightObjectId,
          status: FlightStatus.SCHEDULED,
          departureTimeUtc: { $gt: now },
          cabins: { $elemMatch: cabinMatch },
        },
        {
          $push: {
            'cabins.$.seatAssignments': {
              $each: toAdd.map((seat) => ({
                seat,
                bookingId: booking,
                state: 'held',
                updatedAt: now,
              })),
            },
          },
        },
      );
      if (matchedCount > 0) return;
      // Changed in between: the next read gives the right error, or succeeds.
    }
    throw new ConflictException(
      'The flight was changed by another request; try again',
    );
  }

  /**
   * §10.6. One atomic update turns the booking's held seats on this flight
   * into booked. The count comes from the document as it was just before that
   * same update, so it is exact even with concurrent calls; a repeat call
   * matches nothing and returns 0.
   */
  async confirmSeats(flightId: string, bookingId: string): Promise<number> {
    const flightObjectId = toObjectId(flightId, 'flightId');
    const booking = toObjectId(bookingId, 'bookingId');

    const before = await this.flights
      .findOneAndUpdate(
        {
          _id: flightObjectId,
          'cabins.seatAssignments': {
            $elemMatch: { bookingId: booking, state: 'held' },
          },
        },
        {
          $set: {
            'cabins.$[].seatAssignments.$[seat].state': 'booked',
            'cabins.$[].seatAssignments.$[seat].updatedAt': new Date(),
          },
        },
        {
          arrayFilters: [{ 'seat.bookingId': booking, 'seat.state': 'held' }],
          new: false,
          projection: { 'cabins.seatAssignments': 1 },
        },
      )
      .lean();
    if (!before) return 0;

    return before.cabins
      .flatMap((cabin) => cabin.seatAssignments ?? [])
      .filter((item) => item.bookingId.equals(booking) && item.state === 'held')
      .length;
  }

  /**
   * §10.6. Removes only entries of this booking, so a retry or an outdated
   * list can never free another booking's seat. Works in any flight status;
   * an unknown flight, or a seat that is not the booking's, changes nothing.
   */
  async releaseSeats(
    flightId: string,
    bookingId: string,
    seats?: string[],
  ): Promise<void> {
    const flightObjectId = toObjectId(flightId, 'flightId');
    const booking = toObjectId(bookingId, 'bookingId');
    if (seats !== undefined && seats.length === 0) return;

    await this.flights.updateOne(
      { _id: flightObjectId },
      {
        $pull: {
          'cabins.$[].seatAssignments':
            seats === undefined
              ? { bookingId: booking }
              : { bookingId: booking, seat: { $in: seats } },
        },
      },
    );
  }
}

function toObjectId(value: string, field: string): Types.ObjectId {
  if (typeof value !== 'string' || !isValidObjectId(value)) {
    throw new BadRequestException(`${field} must be a valid id`);
  }
  return new Types.ObjectId(value);
}

function findCabin(
  cabins: StoredCabin[],
  cabinId: string,
): StoredCabin | undefined {
  return isValidObjectId(cabinId)
    ? cabins.find((cabin) => cabin._id.equals(cabinId))
    : undefined;
}

/** Seats can be chosen only on a Scheduled flight that has not departed. */
function assertReservable(
  flight: Pick<Flight, 'status' | 'departureTimeUtc'>,
): void {
  if (flight.status !== FlightStatus.SCHEDULED) {
    throw new ConflictException(
      `The flight is ${flight.status}; seats cannot be chosen`,
    );
  }
  if (flight.departureTimeUtc.getTime() <= Date.now()) {
    throw new ConflictException('The flight has already departed');
  }
}
