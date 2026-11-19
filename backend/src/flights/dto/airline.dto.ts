import { ApiProperty } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { trim } from '../../common/transforms';
import { IsOmittable } from '../../common/validation';
import { imageFieldSchema } from '../../uploads/image-upload';
import { AIRLINE_CODE_PATTERN } from '../schemas/airline.schema';

const CODE_MESSAGE = 'code must be 2 or 3 uppercase letters or digits';

/** FLT-08. */
export class BaggagePolicyDto {
  /** Price per extra bag in USD cents; greater than 0. */
  @IsInt()
  @Min(1)
  extraBagPrice!: number;

  /** 0 means no extra bags. */
  @IsInt()
  @Min(0)
  maxExtraBagsPerPassenger!: number;
}

/** FLT-01. Only an admin creates airlines. */
export class CreateAirlineDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  name!: string;

  /** Unique across airlines. */
  @ApiProperty({ example: 'MS', pattern: AIRLINE_CODE_PATTERN.source })
  @IsString()
  @Matches(AIRLINE_CODE_PATTERN, { message: CODE_MESSAGE })
  code!: string;

  /** Optional; an airline without one allows no extra bags. */
  @IsOptional()
  @ValidateNested()
  @Type(() => BaggagePolicyDto)
  baggagePolicy?: BaggagePolicyDto;
}

/**
 * FLT-01. The text fields of PATCH /airlines/:id. The logo arrives as a
 * multipart file field, read by Member 6's ImageUploadInterceptor.
 */
export class UpdateAirlineDto {
  @IsOmittable()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  name?: string;

  @IsOmittable()
  @IsString()
  @Matches(AIRLINE_CODE_PATTERN, { message: CODE_MESSAGE })
  code?: string;
}

/** Swagger only: the multipart form of PATCH /airlines/:id. */
export class UpdateAirlineFormDto {
  @ApiProperty({ required: false, example: 'EgyptAir' })
  name?: string;

  @ApiProperty({
    required: false,
    example: 'MS',
    pattern: AIRLINE_CODE_PATTERN.source,
  })
  code?: string;

  /** Member 6's field schema for the airline logo (GEN-08). */
  @ApiProperty({
    ...imageFieldSchema('airline-logo'),
    required: false,
    description:
      'JPG or PNG up to 5 MB, at most 1 file (GEN-08). Replaces the current logo; one logo per airline.',
  })
  logo?: unknown;
}

/** FLT-09. */
export class AirlineCancellationTierDto {
  /** Whole days before departure; 0 or more. */
  @IsInt()
  @Min(0)
  daysBeforeDeparture!: number;

  /** 0 to 100. */
  @IsNumber()
  @Min(0)
  @Max(100)
  refundPercent!: number;
}

/** FLT-09. Replaces all tiers. An empty list means every cancellation gets 0%. */
export class CancellationPolicyDto {
  @IsArray()
  @ArrayUnique(
    (tier: AirlineCancellationTierDto | null | undefined) =>
      tier?.daysBeforeDeparture,
    { message: 'Each daysBeforeDeparture threshold can be used only once' },
  )
  @ValidateNested({ each: true })
  @Type(() => AirlineCancellationTierDto)
  tiers!: AirlineCancellationTierDto[];
}
