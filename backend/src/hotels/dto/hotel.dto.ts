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
import { HotelDocument, TIME_OF_DAY_PATTERN } from '../schemas/hotel.schema';

const trimEach = ({ value }: { value: unknown }): unknown =>
  Array.isArray(value)
    ? value.map((item) => (typeof item === 'string' ? item.trim() : item))
    : value;

/** HTL-01: created by an admin. Photos are added later by the moderator. */
export class CreateHotelDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  name!: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  address!: string;

  /** Official city id from Cities.csv, for example "cairo". The country is taken from the city. */
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  cityId!: string;

  /** A whole number from 1 to 5. */
  @IsInt()
  @Min(1)
  @Max(5)
  starClass!: number;

  @IsOptional()
  @Transform(trim)
  @IsString()
  description?: string;

  /** Free text, no duplicates. */
  @IsOptional()
  @Transform(trimEach)
  @IsArray()
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @ArrayUnique()
  amenities?: string[];
}

/**
 * HTL-01: the moderator edits their own hotel. Every field may be left out,
 * but null is rejected so it cannot erase a required field. Photos have their
 * own routes; isActive is changed only by an admin (ACC-15).
 */
export class UpdateHotelDto {
  @IsOmittable()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  name?: string;

  @IsOmittable()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  address?: string;

  /** Changing the city also changes the country. */
  @IsOmittable()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  cityId?: string;

  @IsOmittable()
  @IsInt()
  @Min(1)
  @Max(5)
  starClass?: number;

  /** An empty string clears the description. */
  @IsOmittable()
  @Transform(trim)
  @IsString()
  description?: string;

  /** Replaces the whole list. Free text, no duplicates. */
  @IsOmittable()
  @Transform(trimEach)
  @IsArray()
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @ArrayUnique()
  amenities?: string[];
}

export class HotelCancellationTierInputDto {
  /** Whole days before the check-in date, >= 0. */
  @IsInt()
  @Min(0)
  daysBefore!: number;

  /** 0 to 100; decimals allowed (same as airline tiers). */
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(100)
  refundPercent!: number;
}

/** HTL-09, HTL-10. PUT replaces the whole policy. */
export class HotelPolicyInputDto {
  /** "HH:mm", 24-hour, hotel local time, for example "14:00". */
  @Matches(TIME_OF_DAY_PATTERN, {
    message: 'checkInTime must be a time in HH:mm format',
  })
  checkInTime!: string;

  /** "HH:mm", 24-hour, hotel local time, for example "12:00". */
  @Matches(TIME_OF_DAY_PATTERN, {
    message: 'checkOutTime must be a time in HH:mm format',
  })
  checkOutTime!: string;

  /**
   * Each daysBefore must be unique. The refund uses the tier with the highest
   * threshold not above the days left before check-in, otherwise 0% (FLT-09
   * rule, applied by Member 5 in HTL-21). An empty list means no refund.
   */
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => HotelCancellationTierInputDto)
  @ArrayUnique((tier: HotelCancellationTierInputDto) => tier?.daysBefore, {
    message: 'Each daysBefore threshold must be unique',
  })
  cancellationTiers!: HotelCancellationTierInputDto[];
}

export class HotelPhotoResponseDto {
  id!: string;
  url!: string;
}

export class HotelCancellationTierDto {
  /** Whole days before the check-in date (>= 0, unique). */
  daysBefore!: number;
  /** 0 to 100; decimals allowed. */
  refundPercent!: number;
}

export class HotelPolicyResponseDto {
  /** "HH:mm", or null until set. */
  checkInTime!: string | null;
  checkOutTime!: string | null;
  cancellationTiers!: HotelCancellationTierDto[];
}

export class HotelResponseDto {
  id!: string;
  name!: string;
  address!: string;
  cityId!: string;
  countryCode!: string;
  description?: string;
  starClass!: number;
  amenities!: string[];
  photos!: HotelPhotoResponseDto[];
  /** False when an admin has deactivated the hotel (ACC-15). */
  isActive!: boolean;
  policy!: HotelPolicyResponseDto;
  createdAt!: Date;
  updatedAt!: Date;
}

export function toHotelResponse(hotel: HotelDocument): HotelResponseDto {
  return {
    id: hotel.id,
    name: hotel.name,
    address: hotel.address,
    cityId: hotel.cityId,
    countryCode: hotel.countryCode,
    description: hotel.description,
    starClass: hotel.starClass,
    amenities: [...hotel.amenities],
    photos: hotel.photos.map((photo) => ({
      id: (photo as unknown as { id: string }).id,
      url: photo.url,
    })),
    isActive: hotel.isActive,
    policy: {
      checkInTime: hotel.policy.checkInTime,
      checkOutTime: hotel.policy.checkOutTime,
      cancellationTiers: hotel.policy.cancellationTiers.map((tier) => ({
        daysBefore: tier.daysBefore,
        refundPercent: tier.refundPercent,
      })),
    },
    createdAt: hotel.createdAt,
    updatedAt: hotel.updatedAt,
  };
}
