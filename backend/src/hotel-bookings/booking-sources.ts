import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { PLATFORM_CURRENCY } from '../common/currency';
import { todayInPlatformZone } from '../common/time';
import {
  AdminBookingRow,
  AdminBookingsQuery,
  AdminBookingsSource,
  BookingActivity,
} from '../integration/integration.ports';
import { HotelReservation } from './schemas/hotel-reservation.schema';

/** A Date as YYYY-MM-DD in UTC, to compare with the stored date strings. */
function toDateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * ACC-12 (Member 1's CombinedBookingActivity): a user cannot deactivate their
 * account while they have an upcoming or in-progress Confirmed stay. Member 1
 * decided to use the same rule as the HTL-20 Upcoming group: Confirmed with a
 * check-out date today or later in Africa/Cairo.
 */
@Injectable()
export class HotelBookingActivitySource implements BookingActivity {
  constructor(
    @InjectModel(HotelReservation.name)
    private readonly reservations: Model<HotelReservation>,
  ) {}

  async hasUpcomingConfirmedBookings(
    userId: string,
    now: Date = new Date(),
  ): Promise<boolean> {
    if (!isValidObjectId(userId)) return false;
    const found = await this.reservations.exists({
      userId: new Types.ObjectId(userId),
      status: 'Confirmed',
      // The same condition as historyGroupFilter('Upcoming') for Confirmed.
      checkOut: { $gte: todayInPlatformZone(now) },
    });
    return found !== null;
  }

  /** ACC-12: a hold that could still be paid after deactivation. */
  async hasLiveHolds(userId: string, now: Date = new Date()): Promise<boolean> {
    if (!isValidObjectId(userId)) return false;
    const found = await this.reservations.exists({
      userId: new Types.ObjectId(userId),
      status: 'Pending Payment',
      holdExpiresAt: { $gt: now },
    });
    return found !== null;
  }
}

/**
 * ACC-17 (Member 1's CombinedAdminBookings): every hotel reservation, one row
 * each, as Member 1 specified. Every status is listed, with reference null
 * until Confirmed. `type` is ignored (Member 1's adapter handles it), and the
 * user and hotel names are left empty for his adapter to fill in.
 */
@Injectable()
export class HotelAdminBookingsSource implements AdminBookingsSource {
  constructor(
    @InjectModel(HotelReservation.name)
    private readonly reservations: Model<HotelReservation>,
  ) {}

  async list(
    query: AdminBookingsQuery,
  ): Promise<{ rows: AdminBookingRow[]; total: number }> {
    const filter: Record<string, unknown> = {};
    if (query.status) filter.status = query.status;
    // from/to are inclusive and apply to the start date (check-in).
    if (query.from || query.to) {
      filter.checkIn = {
        ...(query.from ? { $gte: toDateString(query.from) } : {}),
        ...(query.to ? { $lte: toDateString(query.to) } : {}),
      };
    }

    const [rows, total] = await Promise.all([
      this.reservations
        .find(filter)
        .sort({ checkIn: -1, _id: 1 })
        .skip((query.page - 1) * query.pageSize)
        .limit(query.pageSize)
        .lean(),
      this.reservations.countDocuments(filter),
    ]);

    return {
      rows: rows.map((row) => ({
        id: row._id.toString(),
        reference: row.reference,
        type: 'hotel',
        user: { id: row.userId.toString(), name: '' },
        provider: { id: row.hotelId.toString(), name: '' },
        dates: { start: new Date(row.checkIn), end: new Date(row.checkOut) },
        amount: { value: row.totalAmount, currency: PLATFORM_CURRENCY },
        status: row.status,
      })),
      total,
    };
  }
}
