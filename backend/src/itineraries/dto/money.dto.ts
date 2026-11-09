import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsNotEmpty, IsString, Min } from 'class-validator';

/** An amount in one currency (team decision: integer minor units). */
export class MoneyDto {
  @ApiProperty({
    example: 1500,
    description:
      'A whole number, 0 or more, in the smallest unit of the currency: 1500 is 15.00 USD. JPY has no smaller unit, so 1500 is 1500 JPY.',
  })
  @IsInt()
  @Min(0)
  amount!: number;

  @ApiProperty({
    example: 'USD',
    description: 'A supported currency code (Countries.csv)',
  })
  @IsString()
  @IsNotEmpty()
  currency!: string;
}
