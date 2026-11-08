import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsNotEmpty, IsString, Min } from 'class-validator';
import { PageQueryDto } from '../../common/pagination';
import { trim } from '../../common/transforms';
import { IsOmittable } from '../../common/validation';
import { RoomDocument } from '../schemas/room.schema';

/** HTL-03. */
export class CreateRoomDto {
  /** Room number or name, unique within the hotel (ignoring case). */
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  name!: string;

  /** Free text, for example "Double" or "Suite". */
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  type!: string;

  /** A whole number, at least 1. */
  @IsInt()
  @Min(1)
  beds!: number;

  /** Most guests the room can take: a whole number, at least 1. */
  @IsInt()
  @Min(1)
  maxOccupancy!: number;

  /** USD cents, at least 1. Example: 12000 is $120.00. */
  @IsInt()
  @Min(1)
  pricePerNight!: number;
}

/**
 * HTL-05: beds, occupancy and price. Fields left out are unchanged; null is
 * rejected. Name and type cannot be changed. Existing reservations keep their
 * own copy of the room (Member 5), so edits only affect new reservations.
 */
export class UpdateRoomDto {
  @IsOmittable()
  @IsInt()
  @Min(1)
  beds?: number;

  @IsOmittable()
  @IsInt()
  @Min(1)
  maxOccupancy?: number;

  /** USD cents, at least 1. */
  @IsOmittable()
  @IsInt()
  @Min(1)
  pricePerNight?: number;

  /**
   * HTL-06: false deactivates the room, which removes it from search. Refused
   * (409) if a Confirmed reservation or an unexpired hold has a night from
   * today on. Reactivating is not available yet.
   */
  @IsOmittable()
  @IsIn([false], { message: 'isActive can only be false (deactivate)' })
  isActive?: false;
}

export class ListRoomsQueryDto extends PageQueryDto {}

export class DateRangeDto {
  id!: string;
  /** First night, "YYYY-MM-DD". */
  startDate!: string;
  /** First night NOT included, "YYYY-MM-DD". */
  endDate!: string;
}

export class RoomResponseDto {
  id!: string;
  hotelId!: string;
  name!: string;
  type!: string;
  beds!: number;
  maxOccupancy!: number;
  /** USD cents. */
  pricePerNight!: number;
  isActive!: boolean;
  /** Bookable ranges (HTL-04). */
  availability!: DateRangeDto[];
  /** Blocked ranges (HTL-06). */
  blocks!: DateRangeDto[];
  createdAt!: Date;
  updatedAt!: Date;
}

export class RoomsPageDto {
  data!: RoomResponseDto[];
  page!: number;
  pageSize!: number;
  total!: number;
  totalPages!: number;
}

const toRange = (range: {
  id?: string;
  startDate: string;
  endDate: string;
}): DateRangeDto => ({
  id: range.id as string,
  startDate: range.startDate,
  endDate: range.endDate,
});

export function toRoomResponse(room: RoomDocument): RoomResponseDto {
  return {
    id: room.id,
    hotelId: room.hotelId.toString(),
    name: room.name,
    type: room.type,
    beds: room.beds,
    maxOccupancy: room.maxOccupancy,
    pricePerNight: room.pricePerNight,
    isActive: room.isActive,
    availability: room.availability.map(toRange),
    blocks: room.blocks.map(toRange),
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
  };
}
