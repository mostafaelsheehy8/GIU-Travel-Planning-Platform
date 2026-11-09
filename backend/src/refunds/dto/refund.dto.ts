import { ApiProperty } from '@nestjs/swagger';
import type { BookingType } from '../../integration/integration.ports';
import type {
  RefundReason,
  RefundStatus,
  RefundView,
} from '../../integration/payment.ports';
import { BOOKING_TYPES } from '../../payments/schemas/payment.schema';
import {
  REFUND_REASONS,
  REFUND_STATUSES,
  RefundDocument,
} from '../schemas/refund.schema';

export class RefundResponseDto {
  id!: string;

  @ApiProperty({ enum: BOOKING_TYPES })
  bookingType!: BookingType;

  bookingId!: string;

  /** Integer cents of the platform currency. */
  amount!: number;

  currency!: string;

  @ApiProperty({ enum: REFUND_STATUSES })
  status!: RefundStatus;

  @ApiProperty({ enum: REFUND_REASONS })
  reason!: RefundReason;

  createdAt!: Date;
  updatedAt!: Date;
}

export function toRefundDto(refund: RefundDocument): RefundResponseDto {
  return {
    id: refund.id,
    bookingType: refund.bookingType,
    bookingId: refund.bookingId.toString(),
    amount: refund.amount,
    currency: refund.currency,
    status: refund.status,
    reason: refund.reason,
    createdAt: refund.createdAt,
    updatedAt: refund.updatedAt,
  };
}

/** The shape the booking modules show on booking details (payment.ports.ts). */
export function toRefundView(refund: RefundDocument): RefundView {
  return {
    id: refund.id,
    status: refund.status,
    amount: refund.amount,
    currency: refund.currency,
    reason: refund.reason,
    createdAt: refund.createdAt,
  };
}
