import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AuthenticatedUser } from '../auth/decorators';
import {
  FLIGHT_BOOKINGS_FOR_ITINERARY,
  FlightBookingsForItinerary,
  LinkableFlightTrip,
} from '../flight-bookings/itinerary-bookings.port';
import {
  HOTEL_BOOKINGS_FOR_ITINERARY,
  HotelBookingsForItinerary,
  LinkableHotelStay,
} from '../hotel-bookings/itinerary-bookings.port';
import { BookingStatus } from '../integration/integration.ports';
import { BookingLinkView } from './booking-link.views';
import { LinkBookingDto } from './dto/booking-link.dto';
import { ItinerariesService } from './itineraries.service';
import { NumberedDay } from './itinerary-days';
import { BookingLink, LinkedBookingType } from './schemas/booking-link.schema';

/** Team decision: only these can be linked, and only these count. */
const LINKABLE: ReadonlySet<BookingStatus> = new Set([
  'Confirmed',
  'Completed',
]);

/** A booking as read from Member 3's or Member 5's module. */
type LiveBooking =
  | { type: 'hotel'; stay: LinkableHotelStay }
  | { type: 'flight'; trip: LinkableFlightTrip };

interface StoredLink {
  _id: Types.ObjectId;
  dayId: Types.ObjectId;
  type: LinkedBookingType;
  bookingId: string;
  createdAt: Date;
}

/**
 * ITN-27 (Bonus): links the user's booked flight trips and hotel stays to the
 * itinerary day they fall on, and counts them in the budget. Team decisions
 * (agreed with Members 3 and 5, 2026-11-20):
 * - only the owner's own Confirmed or Completed bookings can be linked;
 * - a hotel stay goes on the day dated its check-in, a flight trip on the day
 *   dated its outbound departure (the airport's local date); no such day: 400;
 * - a round trip is one link, counted once at what was paid, with a note on
 *   the day of the return flight;
 * - the booking is read again every time, so a cancelled one stays listed
 *   but no longer counts; nothing is copied;
 * - deleting the day or itinerary deletes its links; clones never copy them.
 */
@Injectable()
export class BookingLinksService {
  constructor(
    @InjectModel(BookingLink.name) private readonly links: Model<BookingLink>,
    private readonly itineraries: ItinerariesService,
    @Inject(FLIGHT_BOOKINGS_FOR_ITINERARY)
    private readonly flightTrips: FlightBookingsForItinerary,
    @Inject(HOTEL_BOOKINGS_FOR_ITINERARY)
    private readonly hotelStays: HotelBookingsForItinerary,
  ) {}

  async link(
    user: AuthenticatedUser,
    itineraryId: string,
    dto: LinkBookingDto,
  ): Promise<BookingLinkView> {
    const { days } = await this.itineraries.getOwnedSchedule(user, itineraryId);
    const booking = await this.findOne(user.id, dto.type, dto.bookingId);
    if (!booking) {
      throw new NotFoundException(
        dto.type === 'hotel'
          ? 'Hotel reservation not found'
          : 'Flight booking not found',
      );
    }
    const status = statusOf(booking);
    if (!LINKABLE.has(status)) {
      throw new ConflictException(
        `Only a Confirmed or Completed booking can be linked; this one is ${status}`,
      );
    }
    const date = dateOf(booking);
    const day = days.find((candidate) => candidate.date === date);
    if (!day) {
      throw new BadRequestException(
        `The itinerary has no day on ${date}, the date this booking starts`,
      );
    }

    let created;
    try {
      created = await this.links.create({
        itineraryId: new Types.ObjectId(itineraryId),
        dayId: new Types.ObjectId(day.id),
        userId: new Types.ObjectId(user.id),
        type: dto.type,
        bookingId: idOf(booking),
      });
    } catch (error) {
      if ((error as { code?: number }).code === 11000) {
        throw new ConflictException(
          'This booking is already linked to this itinerary',
        );
      }
      throw error;
    }
    await this.itineraries.touch(itineraryId);
    return toView(created.toObject(), days, booking);
  }

  /** The itinerary's linked bookings, in day order, read again now. */
  async list(
    user: AuthenticatedUser,
    itineraryId: string,
  ): Promise<BookingLinkView[]> {
    const { days } = await this.itineraries.getOwnedSchedule(user, itineraryId);
    return this.forDays(itineraryId, user.id, days);
  }

  async unlink(
    user: AuthenticatedUser,
    itineraryId: string,
    linkId: string,
  ): Promise<void> {
    await this.itineraries.getOwnedSchedule(user, itineraryId);
    const { deletedCount } = await this.links.deleteOne({
      _id: linkId,
      itineraryId,
    });
    if (deletedCount === 0) {
      throw new NotFoundException('Linked booking not found');
    }
    await this.itineraries.touch(itineraryId);
  }

  /**
   * For the owner's budget summary and PDF: every link on one of `days`, with
   * the booking read again. Two queries to the booking modules at most.
   */
  async forDays(
    itineraryId: string,
    ownerId: string,
    days: NumberedDay[],
  ): Promise<BookingLinkView[]> {
    const links = await this.links
      .find({ itineraryId }, 'dayId type bookingId createdAt')
      .sort({ createdAt: 1, _id: 1 })
      .lean<StoredLink[]>();
    if (links.length === 0) return [];

    const live = await this.findMany(ownerId, links);
    const dayIds = new Set(days.map((day) => day.id));
    return links
      .filter((link) => dayIds.has(String(link.dayId)))
      .map((link) =>
        toView(link, days, live.get(`${link.type}:${link.bookingId}`)),
      )
      .sort((a, b) => a.dayNumber - b.dayNumber);
  }

  private async findOne(
    userId: string,
    type: LinkedBookingType,
    bookingId: string,
  ): Promise<LiveBooking | null> {
    if (type === 'hotel') {
      const stay = await this.hotelStays.findLinkable(userId, bookingId);
      return stay && { type, stay };
    }
    const trip = await this.flightTrips.findLinkable(userId, bookingId);
    return trip && { type, trip };
  }

  /** The bookings of the links, keyed "type:id". */
  private async findMany(
    ownerId: string,
    links: StoredLink[],
  ): Promise<Map<string, LiveBooking>> {
    const idsOf = (type: LinkedBookingType) => [
      ...new Set(
        links.filter((link) => link.type === type).map((l) => l.bookingId),
      ),
    ];
    const [hotelIds, flightIds] = [idsOf('hotel'), idsOf('flight')];
    const [stays, trips] = await Promise.all([
      hotelIds.length > 0
        ? this.hotelStays.findLinkableMany(ownerId, hotelIds)
        : [],
      flightIds.length > 0
        ? this.flightTrips.findLinkableMany(ownerId, flightIds)
        : [],
    ]);
    const found = new Map<string, LiveBooking>();
    for (const stay of stays) {
      found.set(`hotel:${stay.id}`, { type: 'hotel', stay });
    }
    for (const trip of trips) {
      found.set(`flight:${trip.id}`, { type: 'flight', trip });
    }
    return found;
  }
}

const idOf = (booking: LiveBooking) =>
  booking.type === 'hotel' ? booking.stay.id : booking.trip.id;

const statusOf = (booking: LiveBooking): BookingStatus =>
  booking.type === 'hotel' ? booking.stay.status : booking.trip.status;

/** The date the booking starts: the day it is linked to. */
const dateOf = (booking: LiveBooking) =>
  booking.type === 'hotel'
    ? booking.stay.checkIn
    : booking.trip.departureLocalDate;

function toView(
  link: Pick<StoredLink, '_id' | 'dayId' | 'type'>,
  days: NumberedDay[],
  booking: LiveBooking | undefined,
): BookingLinkView {
  const day = days.find((candidate) => candidate.id === String(link.dayId))!;
  const base = {
    id: String(link._id),
    type: link.type,
    dayId: day.id,
    dayNumber: day.dayNumber,
    date: day.date,
  };
  if (!booking) {
    // The booking module no longer returns it: shown, never counted.
    return {
      ...base,
      status: 'Unavailable',
      counted: false,
      reference: null,
      amount: null,
      hotel: null,
      flight: null,
    };
  }

  const status = statusOf(booking);
  const common = {
    ...base,
    status,
    counted: LINKABLE.has(status),
  };
  if (booking.type === 'hotel') {
    const { stay } = booking;
    return {
      ...common,
      reference: stay.reference,
      amount: { amount: stay.totalAmount, currency: stay.currency },
      hotel: {
        hotelId: stay.hotelId,
        hotelName: stay.hotelName,
        checkIn: stay.checkIn,
        checkOut: stay.checkOut,
      },
      flight: null,
    };
  }
  const { trip } = booking;
  const returnDay = trip.returnLocalDate
    ? days.find((candidate) => candidate.date === trip.returnLocalDate)
    : undefined;
  return {
    ...common,
    reference: trip.reference,
    amount: { amount: trip.totalAmount, currency: trip.currency },
    hotel: null,
    flight: {
      flightNumbers: trip.flightNumbers,
      departureDate: trip.departureLocalDate,
      returnDate: trip.returnLocalDate,
      returnDayNumber: returnDay?.dayNumber ?? null,
    },
  };
}
