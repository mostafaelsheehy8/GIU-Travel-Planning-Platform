import { Injectable } from '@nestjs/common';
import {
  AdminBookingsQuery,
  AdminBookingsSource,
  BookingActivity,
} from '../integration/integration.ports';
import { FlightBookingsService } from './flight-bookings.service';

@Injectable()
export class FlightBookingActivitySource implements BookingActivity {
  constructor(private readonly bookings: FlightBookingsService) {}

  async hasUpcomingConfirmedBookings(userId: string): Promise<boolean> {
    return this.bookings.hasUpcomingConfirmedBooking(userId);
  }

  async hasLiveHolds(userId: string): Promise<boolean> {
    return this.bookings.hasLiveHold(userId);
  }
}

@Injectable()
export class FlightAdminBookingsSource implements AdminBookingsSource {
  constructor(private readonly bookings: FlightBookingsService) {}

  list(query: AdminBookingsQuery) {
    return this.bookings.listAdmin(query);
  }
}
