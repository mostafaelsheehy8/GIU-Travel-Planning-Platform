import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsNotEmpty, IsString, Max, Min } from 'class-validator';

/**
 * The largest amount one activity cost, budget entry or transport cost may
 * have, in the currency's smallest unit: 1 billion USD (team decision, audit
 * 2026-11-20). Totals of many amounts then stay exact JavaScript integers.
 */
export const MAX_AMOUNT = 100_000_000_000;

/** The message when an amount is above MAX_AMOUNT. */
export const MAX_AMOUNT_MESSAGE = {
  message: `amount must not be greater than ${MAX_AMOUNT} (in the currency's smallest unit)`,
};

/** An amount in one currency (team decision: integer minor units). */
export class MoneyDto {
  @ApiProperty({
    example: 1500,
    maximum: MAX_AMOUNT,
    description:
      'A whole number, 0 or more, in the smallest unit of the currency: 1500 is 15.00 USD. JPY has no smaller unit, so 1500 is 1500 JPY.',
  })
  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT, MAX_AMOUNT_MESSAGE)
  amount!: number;

  @ApiProperty({
    example: 'USD',
    description: 'A supported currency code (Countries.csv)',
  })
  @IsString()
  @IsNotEmpty()
  currency!: string;
}
