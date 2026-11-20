import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { PLATFORM_CURRENCY } from '../common/currency';
import {
  HotelBookingsForItinerary,
  LinkableHotelStay,
} from './itinerary-bookings.port';
import { HotelReservation } from './schemas/hotel-reservation.schema';

type ReservationRow = Pick<
  HotelReservation,
  | 'reference'
  | 'hotelId'
  | 'hotelName'
  | 'checkIn'
  | 'checkOut'
  | 'totalAmount'
  | 'status'
> & { _id: Types.ObjectId };

const FIELDS = {
  reference: 1,
  hotelId: 1,
  hotelName: 1,
  checkIn: 1,
  checkOut: 1,
  totalAmount: 1,
  status: 1,
};

/**
 * HOTEL_BOOKINGS_FOR_ITINERARY for Member 7's ITN-27 (Bonus): read-only, and
 * only the user's own reservations. Member 7 decides which statuses can be
 * linked (Confirmed and Completed), so every status is returned here.
 */
@Injectable()
export class ItineraryBookingsService implements HotelBookingsForItinerary {
  constructor(
    @InjectModel(HotelReservation.name)
    private readonly reservations: Model<HotelReservation>,
  ) {}

  async findLinkable(
    userId: string,
    reservationId: string,
  ): Promise<LinkableHotelStay | null> {
    const [stay] = await this.findLinkableMany(userId, [reservationId]);
    return stay ?? null;
  }

  async findLinkableMany(
    userId: string,
    reservationIds: string[],
  ): Promise<LinkableHotelStay[]> {
    const ids = [
      ...new Set(reservationIds.filter((id) => isValidObjectId(id))),
    ];
    if (!isValidObjectId(userId) || ids.length === 0) return [];

    const rows = await this.reservations
      .find(
        {
          _id: { $in: ids.map((id) => new Types.ObjectId(id)) },
          userId: new Types.ObjectId(userId),
        },
        FIELDS,
      )
      .lean<ReservationRow[]>();
    return rows.map((row) => ({
      id: row._id.toString(),
      reference: row.reference,
      hotelId: row.hotelId.toString(),
      hotelName: row.hotelName,
      checkIn: row.checkIn,
      checkOut: row.checkOut,
      totalAmount: row.totalAmount,
      currency: PLATFORM_CURRENCY,
      status: row.status,
    }));
  }
}
