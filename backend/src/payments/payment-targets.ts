import {
  Inject,
  Injectable,
  NotImplementedException,
  Optional,
} from '@nestjs/common';
import type { BookingType } from '../integration/integration.ports';
import {
  FLIGHT_PAYMENT_TARGET,
  HOTEL_PAYMENT_TARGET,
  PaymentTarget,
} from '../integration/payment.ports';

export const BOOKING_TYPE_LIST: readonly BookingType[] = ['flight', 'hotel'];

/**
 * The flight and hotel booking modules (Members 3 and 5), reached through the
 * agreed tokens. Optional so the app runs before they are connected.
 */
@Injectable()
export class PaymentTargets {
  constructor(
    @Optional()
    @Inject(FLIGHT_PAYMENT_TARGET)
    private readonly flight?: PaymentTarget,
    @Optional()
    @Inject(HOTEL_PAYMENT_TARGET)
    private readonly hotel?: PaymentTarget,
  ) {}

  /** The booking module for a type, or undefined if not connected yet. */
  find(type: BookingType): PaymentTarget | undefined {
    return type === 'flight' ? this.flight : this.hotel;
  }

  /** The booking module for a type; 501 if it is not connected yet. */
  get(type: BookingType): PaymentTarget {
    const target = this.find(type);
    if (!target) {
      throw new NotImplementedException(
        type === 'flight'
          ? 'Flight bookings are not integrated yet (Member 3)'
          : 'Hotel reservations are not integrated yet (Member 5)',
      );
    }
    return target;
  }
}
