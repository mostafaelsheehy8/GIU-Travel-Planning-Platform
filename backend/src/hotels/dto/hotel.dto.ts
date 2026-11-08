import { Transform } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { trim } from '../../common/transforms';
import { HotelDocument } from '../schemas/hotel.schema';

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

export class HotelPhotoDto {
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
  photos!: HotelPhotoDto[];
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
