import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { trim } from '../../common/transforms';
import { IsOmittable } from '../../common/validation';

/** ITN-05: a new day goes at the end; ITN-08 moves it. */
export class CreateDayDto {
  @ApiProperty({
    example: 'cairo',
    description:
      'Official city id from the reference data (Cities.csv). Any city is allowed, not only the itinerary’s countries.',
  })
  @IsString()
  @IsNotEmpty()
  cityId!: string;

  @ApiPropertyOptional({ example: 'Pyramids in the morning' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  notes?: string;
}

/** ITN-05: edit a day's city or notes. Send only what changes. */
export class UpdateDayDto {
  @ApiPropertyOptional({ example: 'dubai' })
  @IsOmittable()
  @IsString()
  @IsNotEmpty()
  cityId?: string;

  @ApiPropertyOptional({
    example: 'Desert safari',
    description: 'An empty string clears the notes',
  })
  @IsOmittable()
  @Transform(trim)
  @IsString()
  notes?: string;
}

/** ITN-08: move a day to a new position (1 = first). */
export class ReorderDayDto {
  @ApiProperty({ description: 'The day to move' })
  @IsMongoId()
  dayId!: string;

  @ApiProperty({
    example: 1,
    description: 'Its new day number, from 1 to the number of days',
  })
  @IsInt()
  @Min(1)
  position!: number;
}
