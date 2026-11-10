import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { trim } from '../../common/transforms';
import { IsOmittable } from '../../common/validation';
import { TIME_OF_DAY_PATTERN } from '../schemas/activity.schema';
import { MoneyDto } from './money.dto';

const TIME_MESSAGE = 'time must be in 24-hour HH:mm format, for example 09:30';

/** The field may be left out, or sent as null to clear the stored value. */
const IsClearable = () =>
  ValidateIf(
    (_object, value: unknown) => value !== undefined && value !== null,
  );

/** ITN-10: name and description, with an optional time and an optional cost. */
export class CreateActivityDto {
  @ApiProperty({ example: 'Giza Pyramids' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  name!: string;

  @ApiProperty({ example: 'Guided tour of the pyramids and the Sphinx' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  description!: string;

  @ApiPropertyOptional({ example: '09:30', description: '24-hour HH:mm' })
  @IsOptional()
  @Matches(TIME_OF_DAY_PATTERN, { message: TIME_MESSAGE })
  time?: string;

  @ApiPropertyOptional({ type: MoneyDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => MoneyDto)
  cost?: MoneyDto;
}

/** ITN-10: send only what changes. `time: null` or `cost: null` clears it. */
export class UpdateActivityDto {
  @ApiPropertyOptional({ example: 'Giza Pyramids' })
  @IsOmittable()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  name?: string;

  @ApiPropertyOptional()
  @IsOmittable()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  description?: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '14:00',
    description: '24-hour HH:mm, or null to remove the time',
  })
  @IsClearable()
  @Matches(TIME_OF_DAY_PATTERN, { message: TIME_MESSAGE })
  time?: string | null;

  @ApiPropertyOptional({
    type: MoneyDto,
    nullable: true,
    description: 'The new cost, or null to remove it',
  })
  @IsClearable()
  @ValidateNested()
  @Type(() => MoneyDto)
  cost?: MoneyDto | null;
}
