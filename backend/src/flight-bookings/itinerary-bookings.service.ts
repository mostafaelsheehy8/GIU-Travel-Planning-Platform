import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { toZonedTime } from '../flights/flight-time';
import { Flight } from '../flights/schemas/flight.schema';
import { FlightBooking } from './flight-booking.schema';
import { FlightLike, orderLegs } from './flight-booking-views';
import {
  FlightBookingsForItinerary,
  LinkableFlightTrip,
} from './itinerary-bookings.port';

type LeanBooking = FlightBooking & { _id: Types.ObjectId };

/**
 * ITN-27 (Bonus, Member 7): read-only access to a user's flight trips so
 * Member 7 can link them to itinerary days and count them in the budget.
 * Three queries at most, however many ids: the listed bookings, the other
 * legs of their round trips, and their flights.
 */
@Injectable()
export class ItineraryBookingsService implements FlightBookingsForItinerary {
  constructor(
    @InjectModel(FlightBooking.name)
    private readonly bookings: Model<FlightBooking>,
    @InjectModel(Flight.name)
    private readonly flights: Model<Flight>,
  ) {}

  async findLinkable(
    userId: string,
    bookingId: string,
  ): Promise<LinkableFlightTrip | null> {
    const [trip] = await this.findLinkableMany(userId, [bookingId]);
    return trip ?? null;
  }

  async findLinkableMany(
    userId: string,
    bookingIds: string[],
  ): Promise<LinkableFlightTrip[]> {
    const ids = [...new Set(bookingIds)].filter((id) => isValidObjectId(id));
    if (!isValidObjectId(userId) || ids.length === 0) return [];
    const owner = new Types.ObjectId(userId);

    const listed = (await this.bookings
      .find({
        _id: { $in: ids.map((id) => new Types.ObjectId(id)) },
        userId: owner,
      })
      .lean()) as LeanBooking[];
    if (listed.length === 0) return [];

    // The other leg of each round trip, whichever leg was listed.
    const groupIds = [
      ...new Set(
        listed
          .map((booking) => booking.roundTripGroupId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    const otherLegs = groupIds.length
      ? ((await this.bookings
          .find({ roundTripGroupId: { $in: groupIds }, userId: owner })
          .lean()) as LeanBooking[])
      : [];

    const trips = new Map<string, LeanBooking[]>();
    for (const booking of [...listed, ...otherLegs]) {
      const key = booking.roundTripGroupId ?? booking._id.toString();
      const legs = trips.get(key) ?? [];
      if (!legs.some((leg) => leg._id.equals(booking._id))) legs.push(booking);
      trips.set(key, legs);
    }

    const flights = await this.flightsById([...trips.values()].flat());
    return [...trips.values()].map((legs) =>
      this.toTrip(orderLegs(legs), flights),
    );
  }

  private toTrip(
    legs: LeanBooking[],
    flights: Map<string, FlightLike>,
  ): LinkableFlightTrip {
    const [outbound, inbound] = legs;
    const flightOf = (leg: LeanBooking) =>
      flights.get(leg.segments[0]?.flightId.toString() ?? '');
    return {
      id: outbound._id.toString(),
      reference: outbound.reference,
      flightNumbers: legs
        .map((leg) => flightOf(leg)?.flightNumber)
        .filter((number): number is string => Boolean(number)),
      departureLocalDate: this.localDate(outbound, flightOf(outbound)),
      returnLocalDate: inbound
        ? this.localDate(inbound, flightOf(inbound))
        : null,
      totalAmount: legs.reduce((sum, leg) => sum + leg.totalAmount, 0),
      currency: outbound.currency,
      status: outbound.status,
    };
  }

  /**
   * The leg's departure date at its airport, from the flight's current time.
   * Falls back to the booking's own copy (UTC) if the flight is gone.
   */
  private localDate(leg: LeanBooking, flight: FlightLike | undefined): string {
    if (!flight) return leg.datesStart.toISOString().slice(0, 10);
    return toZonedTime(
      flight.departureTimeUtc,
      flight.departureTimeZone,
    ).local.slice(0, 10);
  }

  private async flightsById(
    legs: LeanBooking[],
  ): Promise<Map<string, FlightLike>> {
    const ids = [
      ...new Set(
        legs.flatMap((leg) =>
          leg.segments.map((segment) => segment.flightId.toString()),
        ),
      ),
    ];
    if (ids.length === 0) return new Map();
    const rows = (await this.flights
      .find({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) } })
      .lean()) as unknown as FlightLike[];
    return new Map(rows.map((flight) => [flight._id.toString(), flight]));
  }
}
