import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { IsOmittable } from '../../common/validation';
import { MAX_AMOUNT, MAX_AMOUNT_MESSAGE } from './money.dto';
import {
  BUDGET_CATEGORIES,
  BudgetCategory,
} from '../schemas/budget-entry.schema';
import {
  TRANSPORT_MODES,
  TransportMode,
} from '../schemas/transport-cost.schema';

const AMOUNT_DESCRIPTION = `A whole number from 0 to ${MAX_AMOUNT}, in the smallest unit of the currency: 1500 is 15.00 USD. JPY has no smaller unit.`;
const CURRENCY_DESCRIPTION = 'A supported currency code (Countries.csv)';
const CITY_DESCRIPTION =
  'Official city id from the reference data (Cities.csv)';

/** ITN-18: the currency to show the totals in. */
export class BudgetSummaryQueryDto {
  @ApiPropertyOptional({
    example: 'EUR',
    description:
      'A supported currency code. Leave it out to use your preferred currency, or USD if you have set none.',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  currency?: string;
}

/** ITN-14: a budget entry for one day, in one category and one currency. */
export class CreateBudgetEntryDto {
  @ApiProperty({ enum: BUDGET_CATEGORIES, example: 'food' })
  @IsIn(BUDGET_CATEGORIES)
  category!: BudgetCategory;

  @ApiProperty({ example: 2500, description: AMOUNT_DESCRIPTION })
  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT, MAX_AMOUNT_MESSAGE)
  amount!: number;

  @ApiProperty({ example: 'USD', description: CURRENCY_DESCRIPTION })
  @IsString()
  @IsNotEmpty()
  currency!: string;
}

/** ITN-14: send only what changes. The day cannot be changed (team decision). */
export class UpdateBudgetEntryDto {
  @ApiPropertyOptional({ enum: BUDGET_CATEGORIES })
  @IsOmittable()
  @IsIn(BUDGET_CATEGORIES)
  category?: BudgetCategory;

  @ApiPropertyOptional({ example: 3000, description: AMOUNT_DESCRIPTION })
  @IsOmittable()
  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT, MAX_AMOUNT_MESSAGE)
  amount?: number;

  @ApiPropertyOptional({ example: 'EGP', description: CURRENCY_DESCRIPTION })
  @IsOmittable()
  @IsString()
  @IsNotEmpty()
  currency?: string;
}

/** ITN-16: mode, from-city, to-city, amount, currency and day. */
export class CreateTransportCostDto {
  @ApiProperty({
    description: 'The day of this itinerary the cost is counted on',
  })
  @IsMongoId()
  dayId!: string;

  @ApiProperty({ enum: TRANSPORT_MODES, example: 'flight' })
  @IsIn(TRANSPORT_MODES)
  mode!: TransportMode;

  @ApiProperty({ example: 'cairo', description: CITY_DESCRIPTION })
  @IsString()
  @IsNotEmpty()
  fromCityId!: string;

  @ApiProperty({
    example: 'dubai',
    description: `${CITY_DESCRIPTION}. Must differ from fromCityId.`,
  })
  @IsString()
  @IsNotEmpty()
  toCityId!: string;

  @ApiProperty({ example: 30000, description: AMOUNT_DESCRIPTION })
  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT, MAX_AMOUNT_MESSAGE)
  amount!: number;

  @ApiProperty({ example: 'USD', description: CURRENCY_DESCRIPTION })
  @IsString()
  @IsNotEmpty()
  currency!: string;
}

/** ITN-16: send only what changes. The day can be changed too. */
export class UpdateTransportCostDto {
  @ApiPropertyOptional({ description: 'Another day of the same itinerary' })
  @IsOmittable()
  @IsMongoId()
  dayId?: string;

  @ApiPropertyOptional({ enum: TRANSPORT_MODES })
  @IsOmittable()
  @IsIn(TRANSPORT_MODES)
  mode?: TransportMode;

  @ApiPropertyOptional({ example: 'cairo', description: CITY_DESCRIPTION })
  @IsOmittable()
  @IsString()
  @IsNotEmpty()
  fromCityId?: string;

  @ApiPropertyOptional({ example: 'london', description: CITY_DESCRIPTION })
  @IsOmittable()
  @IsString()
  @IsNotEmpty()
  toCityId?: string;

  @ApiPropertyOptional({ example: 45000, description: AMOUNT_DESCRIPTION })
  @IsOmittable()
  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT, MAX_AMOUNT_MESSAGE)
  amount?: number;

  @ApiPropertyOptional({ example: 'USD', description: CURRENCY_DESCRIPTION })
  @IsOmittable()
  @IsString()
  @IsNotEmpty()
  currency?: string;
}
