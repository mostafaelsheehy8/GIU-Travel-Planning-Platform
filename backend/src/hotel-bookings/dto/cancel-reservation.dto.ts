import { ApiProperty } from '@nestjs/swagger';
import { Equals } from 'class-validator';

/**
 * HTL-21: the explicit confirmation, the same `{ confirm: true }` body as
 * Member 3's flight cancellation and DELETE /api/users/me (team contract).
 */
export class CancelReservationDto {
  @ApiProperty({ example: true, description: 'Must be true' })
  @Equals(true, { message: 'confirm must be true to cancel the reservation' })
  confirm!: boolean;
}

/** HTL-21: what the user sees before confirming a cancellation. */
export class CancellationQuoteDto {
  @ApiProperty({ example: 10, description: 'Whole days until check-in' })
  daysBeforeCheckIn!: number;

  @ApiProperty({
    example: 50,
    description: 'From the tier in force (HTL-10); 0 if none applies',
  })
  refundPercent!: number;

  @ApiProperty({
    example: 15000,
    description: 'USD cents, of the full total, rounded down',
  })
  refundAmount!: number;

  @ApiProperty({ example: 'USD' })
  currency!: string;
}
