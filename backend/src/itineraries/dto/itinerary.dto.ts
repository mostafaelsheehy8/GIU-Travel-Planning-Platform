import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMinSize,
  ArrayUnique,
  Equals,
  IsArray,
  IsEnum,
  IsNotEmpty,
  IsString,
  MaxLength,
  ValidateBy,
  ValidationOptions,
} from 'class-validator';
import { PageQueryDto } from '../../common/pagination';
import { trim } from '../../common/transforms';
import { IsOmittable } from '../../common/validation';
import { isCalendarDate } from '../itinerary-dates';
import {
  ItineraryVisibility,
  MAX_TITLE_LENGTH,
} from '../schemas/itinerary.schema';

/** "YYYY-MM-DD", a real calendar date. Past dates are allowed (team decision). */
export function IsCalendarDate(options?: ValidationOptions) {
  return ValidateBy(
    {
      name: 'isCalendarDate',
      validator: {
        validate: (value) => isCalendarDate(value),
        defaultMessage: (args) =>
          `${args?.property} must be a date in YYYY-MM-DD format`,
      },
    },
    options,
  );
}

/** ITN-01: create an itinerary. It starts private and with no days. */
export class CreateItineraryDto {
  @ApiProperty({ maxLength: MAX_TITLE_LENGTH, example: 'Five days in Egypt' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_TITLE_LENGTH)
  title!: string;

  @ApiProperty({
    type: [String],
    example: ['EG', 'AE'],
    description:
      'One or more official country codes (Countries.csv), no repeats',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  countryCodes!: string[];

  @ApiProperty({
    example: '2026-12-20',
    description: 'Date of day 1, YYYY-MM-DD. Past dates are allowed.',
  })
  @IsCalendarDate()
  startDate!: string;
}

/** ITN-01 (title, countries, start date) and ITN-20 (visibility). Send only what changes. */
export class UpdateItineraryDto {
  @ApiPropertyOptional({ maxLength: MAX_TITLE_LENGTH })
  @IsOmittable()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_TITLE_LENGTH)
  title?: string;

  @ApiPropertyOptional({ type: [String], example: ['EG'] })
  @IsOmittable()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  countryCodes?: string[];

  @ApiPropertyOptional({
    example: '2026-12-21',
    description: 'Moving the start date moves every day with it (ITN-05)',
  })
  @IsOmittable()
  @IsCalendarDate()
  startDate?: string;

  @ApiPropertyOptional({
    enum: ItineraryVisibility,
    description:
      'ITN-20: PUBLIC appears in public search; PRIVATE removes it at once',
  })
  @IsOmittable()
  @IsEnum(ItineraryVisibility)
  visibility?: ItineraryVisibility;
}

/** ITN-01, ITN-07: the confirmation required before deleting (team decision). */
export class ConfirmDeleteDto {
  @ApiProperty({ enum: [true], example: true })
  @Equals(true, { message: 'confirm must be true to delete' })
  confirm!: boolean;
}

/** ITN-03: `?page=`, 10 per page. */
export class ListItinerariesQueryDto extends PageQueryDto {}
