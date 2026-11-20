import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  NotImplementedException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { BOOKING_SEATS, BookingSeatsPort } from '../flights/booking-seats.port';
import {
  FlightBooking,
  FlightBookingDocument,
  FlightBookingSeatAssignment,
} from './flight-booking.schema';
import { PassengerType } from './flight-booking.types';

/** A seat request when booking: the passenger's position in the list. */
export interface SeatRequest {
  passenger: number;
  seat: string;
}

/** A seat change on an existing booking: the passenger's id. */
export interface SeatChange {
  passengerId: string;
  seat: string;
}

export interface SeatChangeResult {
  bookingId: string;
  flightId: string;
  seatAssignments: { passengerId: string; seat: string }[];
}

/**
 * FLT-28 (Bonus), Member 3's side (FLIGHTS-DESIGN.md 10.7): which passenger
 * sits where, the seat counts, and calling Member 2's BOOKING_SEATS port when
 * a booking is held, paid, expired, cancelled or its seats are changed. Seats
 * are optional, and the seat map never changes the cabin counters, which
 * stay the source of truth for capacity.
 */
@Injectable()
export class FlightBookingSeatsService {
  private readonly logger = new Logger(FlightBookingSeatsService.name);

  constructor(
    @InjectModel(FlightBooking.name)
    private readonly bookings: Model<FlightBooking>,
    // Optional like REFUNDS: FlightsModule exports it in the app; a module
    // that stands in for flights may not, and then seats cannot be chosen.
    @Optional() @Inject(BOOKING_SEATS) private readonly port?: BookingSeatsPort,
  ) {}

  /**
   * The counts (10.1): one seat per adult or child and none for infants, each
   * passenger and seat at most once. Returns the assignments to store.
   */
  assignmentsFor(
    passengers: { _id: Types.ObjectId; type: PassengerType }[],
    requests: SeatRequest[],
  ): FlightBookingSeatAssignment[] {
    const assignments = requests.map((request) => {
      const passenger = passengers[request.passenger];
      if (!passenger) {
        throw new BadRequestException(
          `There is no passenger ${request.passenger} for seat ${request.seat}`,
        );
      }
      return { passengerId: passenger._id, seat: request.seat, passenger };
    });
    this.assertCounts(assignments);
    return assignments.map(({ passengerId, seat }) => ({ passengerId, seat }));
  }

  /** FLT-22 hold: reserve the chosen seats; nothing if none were chosen. */
  async reserve(
    bookingId: string,
    flightId: string,
    cabinId: string,
    assignments: FlightBookingSeatAssignment[],
  ): Promise<void> {
    if (assignments.length === 0) return;
    await this.requirePort().reserveSeats(
      flightId,
      cabinId,
      assignments.map((assignment) => assignment.seat),
      bookingId,
    );
  }

  /** Undoes `reserve` when creating the booking fails after it. */
  async releaseReserved(bookingId: string, flightIds: string[]): Promise<void> {
    if (!this.port) return;
    for (const flightId of flightIds) {
      await this.port.releaseSeats(flightId, bookingId);
    }
  }

  /**
   * FLT-27: frees the booking's seats on one flight it moved away from.
   * Returns false (logged) if the release failed, so it can be retried.
   */
  async releaseOnFlight(bookingId: string, flightId: string): Promise<boolean> {
    if (!this.port) return true;
    try {
      await this.port.releaseSeats(flightId, bookingId);
      return true;
    } catch (error) {
      this.logger.error(
        `Releasing the seats of flight booking ${bookingId} on flight ${flightId} failed: ${(error as Error).message}`,
      );
      return false;
    }
  }

  /** FLT-23 payment: the booking's held seats become booked. */
  async confirm(booking: FlightBookingDocument): Promise<void> {
    if (!this.port || !this.hasSeats(booking)) return;
    for (const segment of booking.segments) {
      await this.port.confirmSeats(
        segment.flightId.toString(),
        booking._id.toString(),
      );
    }
  }

  /**
   * Expiry, cancellation (user or airline) and FLT-27 changes: frees the
   * booking's seats wherever its counters are released. A failure is logged
   * and retried by the completion job (seatsReleased stays false), so a
   * release flow never fails because of seats.
   */
  async release(booking: FlightBookingDocument): Promise<void> {
    if (!this.hasSeats(booking)) return;
    if (!this.port) return;
    try {
      for (const segment of booking.segments) {
        await this.port.releaseSeats(
          segment.flightId.toString(),
          booking._id.toString(),
        );
      }
      await this.bookings.updateOne(
        { _id: booking._id },
        { $set: { seatsReleased: true } },
      );
    } catch (error) {
      this.logger.error(
        `Releasing the seats of flight booking ${booking._id.toString()} failed: ${(error as Error).message}`,
      );
    }
  }

  /** Releases that failed are sent again (run by the completion job). */
  async retryReleases(): Promise<number> {
    const stuck = await this.bookings.find({
      status: { $in: ['Expired', 'Cancelled'] },
      seatsReleased: false,
      'segments.seatAssignments.0': { $exists: true },
    });
    for (const booking of stuck) await this.release(booking);
    return stuck.length;
  }

  /**
   * `PATCH /api/flight-bookings/:id/seat`: replaces the seats of one leg
   * (`:id`) with this list; an empty list removes them. Allowed while the
   * hold is live (Pending Payment) or on a Confirmed booking before
   * departure. The new seats are reserved first, so if one is taken nothing
   * changes and the booking keeps its old seats; then, on a Confirmed
   * booking, they are booked; then the seats no longer used are freed.
   * Swapping two passengers' seats only changes who sits where.
   */
  async change(
    bookingId: string,
    userId: string,
    changes: SeatChange[],
    now = new Date(),
  ): Promise<SeatChangeResult> {
    const leg = await this.bookings.findOne({
      _id: bookingId,
      userId: new Types.ObjectId(userId),
      status: { $ne: 'Expired' },
    });
    if (!leg) throw new NotFoundException('Flight booking not found');
    const holdLive =
      leg.status === 'Pending Payment' &&
      leg.holdExpiresAt.getTime() > now.getTime();
    if (!holdLive && leg.status !== 'Confirmed') {
      throw new ConflictException(
        'Seats can be chosen only while the booking is held or Confirmed',
      );
    }
    if (leg.segments.length !== 1) {
      throw new ConflictException('This booking cannot change its seats');
    }
    const segment = leg.segments[0];
    const assignments = changes.map((change) => {
      const passenger = leg.passengers.find((p) =>
        p._id.equals(change.passengerId),
      );
      if (!passenger) {
        throw new BadRequestException(
          `There is no passenger ${change.passengerId} in this booking`,
        );
      }
      return { passengerId: passenger._id, seat: change.seat, passenger };
    });
    this.assertCounts(assignments);

    const flightId = segment.flightId.toString();
    const legId = leg._id.toString();
    const oldSeats = (segment.seatAssignments ?? []).map((a) => a.seat);
    const newSeats = assignments.map((a) => a.seat);
    const added = newSeats.filter((seat) => !oldSeats.includes(seat));
    const removed = oldSeats.filter((seat) => !newSeats.includes(seat));
    const port = this.requirePort();

    // 1. Reserve first: a seat taken by someone else is 409 with nothing done.
    if (newSeats.length > 0) {
      await port.reserveSeats(
        flightId,
        segment.cabinId.toString(),
        newSeats,
        legId,
      );
    }
    // 2. A paid booking's new seats are booked at once.
    if (leg.status === 'Confirmed') await port.confirmSeats(flightId, legId);

    // 3. Store who sits where, only if the booking did not change meanwhile.
    const stored = assignments.map(({ passengerId, seat }) => ({
      passengerId,
      seat,
    }));
    const saved = await this.bookings.updateOne(
      {
        _id: leg._id,
        status: leg.status,
        'segments.0.flightId': segment.flightId,
      },
      { $set: { 'segments.0.seatAssignments': stored } },
    );
    if (saved.matchedCount !== 1) {
      if (added.length > 0) await port.releaseSeats(flightId, legId, added);
      throw new ConflictException(
        'The booking changed meanwhile; check it and try again',
      );
    }

    // 4. Free the seats nobody uses any more.
    if (removed.length > 0) await port.releaseSeats(flightId, legId, removed);
    return {
      bookingId: legId,
      flightId,
      seatAssignments: stored.map(({ passengerId, seat }) => ({
        passengerId: passengerId.toString(),
        seat,
      })),
    };
  }

  // ---------------------------------------------------------------------------

  private assertCounts(
    assignments: {
      passengerId: Types.ObjectId;
      seat: string;
      passenger: { type: PassengerType };
    }[],
  ): void {
    const passengers = new Set<string>();
    const seats = new Set<string>();
    for (const { passengerId, seat, passenger } of assignments) {
      if (passenger.type === 'infant') {
        throw new BadRequestException('Infants do not take a seat');
      }
      if (passengers.has(passengerId.toString())) {
        throw new BadRequestException('A passenger can have only one seat');
      }
      if (seats.has(seat)) {
        throw new BadRequestException(`Seat ${seat} is chosen twice`);
      }
      passengers.add(passengerId.toString());
      seats.add(seat);
    }
  }

  private hasSeats(booking: FlightBookingDocument): boolean {
    return booking.segments.some(
      (segment) => (segment.seatAssignments ?? []).length > 0,
    );
  }

  private requirePort(): BookingSeatsPort {
    if (!this.port) {
      throw new NotImplementedException('Seat selection is not available');
    }
    return this.port;
  }
}
