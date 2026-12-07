import { ApiProperty } from '@nestjs/swagger';
import { Equals, IsIn, IsMongoId, IsOptional } from 'class-validator';
import type { BookingType } from '../../integration/integration.ports';
import {
  BOOKING_TYPES,
  PAYMENT_STATUSES,
  PaymentDocument,
  type PaymentStatus,
} from '../schemas/payment.schema';

/** `:type/:id` in /api/bookings routes. */
export class BookingParamsDto {
  @ApiProperty({ enum: BOOKING_TYPES })
  @IsIn(BOOKING_TYPES)
  type!: BookingType;

  /** Flight booking or hotel reservation id. */
  @IsMongoId()
  id!: string;
}

export class AcceptPoliciesDto {
  /** The acceptance checkbox (PAY-02); must be true. */
  @ApiProperty({ enum: [true] })
  @Equals(true, { message: 'accepted must be true to continue to payment' })
  accepted!: boolean;
}

class CancellationTierDto {
  daysBefore!: number;
  refundPercent!: number;
}

class BaggagePolicyDto {
  freeBags!: number;
  maxWeightKg!: number;
  /** Cents. */
  extraBagPrice!: number;
  maxExtraBags!: number;
}

class ProviderPolicyDto {
  providerId!: string;
  providerName!: string;
  cancellationTiers!: CancellationTierDto[];
  /** Flights only. */
  baggage?: BaggagePolicyDto;
  /** Hotels only, "HH:mm". */
  checkInTime?: string;
  checkOutTime?: string;
}

export class BookingPoliciesDto {
  @ApiProperty({ enum: BOOKING_TYPES })
  bookingType!: BookingType;

  bookingId!: string;

  @ApiProperty({ type: [ProviderPolicyDto] })
  policies!: ProviderPolicyDto[];

  /** Null until the user accepts. */
  @ApiProperty({ type: Date, nullable: true })
  acceptedAt!: Date | null;
}

export class CreatePaymentDto {
  @ApiProperty({ enum: BOOKING_TYPES })
  @IsIn(BOOKING_TYPES)
  bookingType!: BookingType;

  @IsMongoId()
  bookingId!: string;

  /**
   * FLT-27 (Bonus, flights only): pay the fare difference of this pending
   * booking change instead of the booking itself. `bookingId` is the leg
   * being changed.
   */
  @ApiProperty({ required: false })
  @IsOptional()
  @IsMongoId()
  changeId?: string;
}

/** Query of `GET /api/bookings/:type/:id/payment`. */
export class PaymentLookupQueryDto {
  /**
   * FLT-27 (Bonus): return the payment of this booking change (the fare
   * difference) instead of the booking's own payment. The change must belong
   * to the booking in the path.
   */
  @ApiProperty({ required: false })
  @IsOptional()
  @IsMongoId()
  changeId?: string;
}

export class PaymentDto {
  id!: string;

  @ApiProperty({ enum: BOOKING_TYPES })
  bookingType!: BookingType;

  /** For a change payment (FLT-27), the change id. */
  bookingId!: string;

  /** FLT-27: set on a fare-difference payment; the booking it belongs to. */
  @ApiProperty({ type: String, nullable: true })
  changeOf!: string | null;

  /** Integer cents of the platform currency. */
  amount!: number;

  currency!: string;

  @ApiProperty({ enum: PAYMENT_STATUSES })
  status!: PaymentStatus;

  createdAt!: Date;
  updatedAt!: Date;
}

/** Returned when a payment starts: the frontend passes clientSecret to Stripe Elements. */
export class PaymentSessionDto extends PaymentDto {
  clientSecret!: string;

  /** Pay before this time, or the booking expires (GEN-11). */
  holdExpiresAt!: Date;
}

export function toPaymentDto(payment: PaymentDocument): PaymentDto {
  return {
    id: payment.id,
    bookingType: payment.bookingType,
    bookingId: payment.bookingId.toString(),
    changeOf: payment.changeOf?.toString() ?? null,
    amount: payment.amount,
    currency: payment.currency,
    status: payment.status,
    createdAt: payment.createdAt,
    updatedAt: payment.updatedAt,
  };
}
