import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  NotImplementedException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { assertOwnerOrThrow } from '../auth/ownership';
import { PLATFORM_CURRENCY } from '../common/currency';
import type { BookingType } from '../integration/integration.ports';
import {
  FLIGHT_PAYMENT_TARGET,
  HOTEL_PAYMENT_TARGET,
  Payable,
  PaymentTarget,
} from '../integration/payment.ports';
import { ProviderStatusService } from '../integration/provider-status.service';
import { ProviderType, Role } from '../users/user.enums';
import {
  BookingPoliciesDto,
  PaymentDto,
  PaymentSessionDto,
  toPaymentDto,
} from './dto/payment.dto';
import { Payment, PaymentDocument } from './schemas/payment.schema';
import { PolicyAcceptance } from './schemas/policy-acceptance.schema';
import { STRIPE_GATEWAY, StripeGateway } from './stripe.gateway';

interface Actor {
  id: string;
  role: Role;
}

const PROVIDER_TYPE: Record<BookingType, ProviderType> = {
  flight: ProviderType.AIRLINE,
  hotel: ProviderType.HOTEL,
};

/** PAY-01 payments and PAY-02 policy acceptance. */
@Injectable()
export class PaymentsService {
  constructor(
    @InjectModel(Payment.name) private readonly payments: Model<Payment>,
    @InjectModel(PolicyAcceptance.name)
    private readonly acceptances: Model<PolicyAcceptance>,
    @Inject(STRIPE_GATEWAY) private readonly stripe: StripeGateway,
    private readonly providerStatus: ProviderStatusService,
    @Optional()
    @Inject(FLIGHT_PAYMENT_TARGET)
    private readonly flightBookings?: PaymentTarget,
    @Optional()
    @Inject(HOTEL_PAYMENT_TARGET)
    private readonly hotelReservations?: PaymentTarget,
  ) {}

  /** PAY-02: the provider policies to show before payment. */
  async getPolicies(
    actor: Actor,
    type: BookingType,
    bookingId: string,
  ): Promise<BookingPoliciesDto> {
    await this.findOwnBooking(actor, type, bookingId);
    const [policies, acceptance] = await Promise.all([
      this.target(type).getPolicies(bookingId),
      this.acceptances.findOne({ bookingType: type, bookingId }),
    ]);
    return {
      bookingType: type,
      bookingId,
      policies,
      acceptedAt: acceptance?.acceptedAt ?? null,
    };
  }

  /**
   * PAY-02: records acceptance with a timestamp, keeping the policies shown.
   * Accepting again keeps the first acceptance.
   */
  async acceptPolicies(
    actor: Actor,
    type: BookingType,
    bookingId: string,
  ): Promise<BookingPoliciesDto> {
    const booking = await this.findOwnBooking(actor, type, bookingId);
    assertAwaitingPayment(booking);
    const policies = await this.target(type).getPolicies(bookingId);
    const acceptance = await this.acceptances.findOneAndUpdate(
      { bookingType: type, bookingId },
      {
        $setOnInsert: {
          userId: actor.id,
          policies,
          acceptedAt: new Date(),
        },
      },
      { upsert: true, new: true },
    );
    return {
      bookingType: type,
      bookingId,
      policies: acceptance.policies,
      acceptedAt: acceptance.acceptedAt,
    };
  }

  /**
   * PAY-01: starts paying for the user's Pending Payment booking within its
   * hold. Returns the client secret for Stripe Elements; the booking is only
   * confirmed later, by the verified Stripe webhook.
   */
  async create(
    actor: Actor,
    type: BookingType,
    bookingId: string,
  ): Promise<PaymentSessionDto> {
    const booking = await this.findOwnBooking(actor, type, bookingId);
    assertAwaitingPayment(booking);
    assertPlatformAmount(booking);
    if (!(await this.acceptances.exists({ bookingType: type, bookingId }))) {
      throw new ConflictException('Accept the provider policies before paying');
    }
    await this.assertProvidersBookable(type, booking);
    if (await this.payments.exists({ bookingType: type, bookingId })) {
      throw new ConflictException(
        'A payment was already started for this booking; retry it instead',
      );
    }

    // Same key for the same booking, so a repeated request reuses the intent.
    const intent = await this.stripe.createPaymentIntent({
      amount: booking.totalAmount,
      currency: PLATFORM_CURRENCY,
      metadata: { bookingType: type, bookingId, userId: actor.id },
      idempotencyKey: `payment-${type}-${bookingId}`,
    });
    let payment: PaymentDocument;
    try {
      payment = await this.payments.create({
        bookingType: type,
        bookingId,
        userId: actor.id,
        stripePaymentIntentId: intent.id,
        amount: booking.totalAmount,
        currency: PLATFORM_CURRENCY,
      });
    } catch (error) {
      if ((error as { code?: number }).code === 11000) {
        throw new ConflictException(
          'A payment was already started for this booking; retry it instead',
        );
      }
      throw error;
    }
    return {
      ...toPaymentDto(payment),
      clientSecret: intent.clientSecret,
      holdExpiresAt: booking.holdExpiresAt,
    };
  }

  /** PAY-01: the payment's current status, for its owner. */
  async findOne(actor: Actor, id: string): Promise<PaymentDto> {
    const payment = await this.payments.findById(id);
    if (!payment) throw new NotFoundException('Payment not found');
    assertOwnerOrThrow(actor, payment.userId);
    return toPaymentDto(payment);
  }

  private async findOwnBooking(
    actor: Actor,
    type: BookingType,
    bookingId: string,
  ): Promise<Payable> {
    const booking = await this.target(type).getPayable(bookingId);
    if (!booking) throw new NotFoundException('Booking not found');
    assertOwnerOrThrow(actor, booking.userId);
    return booking;
  }

  /** ACC-15: no payment starts at a deactivated or unknown provider. */
  private async assertProvidersBookable(
    type: BookingType,
    booking: Payable,
  ): Promise<void> {
    for (const providerId of new Set(booking.providerIds)) {
      await this.providerStatus.assertBookable(PROVIDER_TYPE[type], providerId);
    }
  }

  private target(type: BookingType): PaymentTarget {
    const target =
      type === 'flight' ? this.flightBookings : this.hotelReservations;
    if (!target) {
      const owner = type === 'flight' ? 'Member 3' : 'Member 5';
      throw new NotImplementedException(
        `${type === 'flight' ? 'Flight bookings are' : 'Hotel reservations are'} not integrated yet (${owner})`,
      );
    }
    return target;
  }
}

/** Only a Pending Payment booking whose hold has not ended can be paid (PAY-01). */
function assertAwaitingPayment(booking: Payable): void {
  if (booking.status !== 'Pending Payment') {
    throw new ConflictException('This booking is not awaiting payment');
  }
  if (new Date(booking.holdExpiresAt).getTime() <= Date.now()) {
    throw new ConflictException('The hold on this booking has expired');
  }
}

/** PAY-04: a positive whole number of cents in the platform currency. */
function assertPlatformAmount(booking: Payable): void {
  if (booking.currency !== PLATFORM_CURRENCY) {
    throw new ConflictException(
      `Bookings must be priced in ${PLATFORM_CURRENCY}, not ${booking.currency}`,
    );
  }
  if (!Number.isInteger(booking.totalAmount) || booking.totalAmount <= 0) {
    throw new ConflictException('The booking total must be a positive amount');
  }
}
