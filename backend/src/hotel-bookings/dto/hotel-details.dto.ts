import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import { PageQueryDto } from '../../common/pagination';
import { CancellationTierDto } from './hotel-reservation.dto';
import { HotelReviewsPageDto } from './hotel-review.dto';

/** HTL-15: `?checkIn&checkOut&page`; the stay is the nights before checkOut. */
export class FreeRoomsQueryDto extends PageQueryDto {
  @ApiProperty({ example: '2026-12-01', description: 'YYYY-MM-DD' })
  @IsString()
  checkIn!: string;

  @ApiProperty({ example: '2026-12-04', description: 'YYYY-MM-DD' })
  @IsString()
  checkOut!: string;
}

/** HTL-02: the available rooms are shown only when both dates are given. */
export class HotelDetailsQueryDto {
  @ApiPropertyOptional({ example: '2026-12-01', description: 'YYYY-MM-DD' })
  @IsOptional()
  @IsString()
  checkIn?: string;

  @ApiPropertyOptional({ example: '2026-12-04', description: 'YYYY-MM-DD' })
  @IsOptional()
  @IsString()
  checkOut?: string;
}

/** HTL-15: one free room, with what it costs for the whole stay. */
export class FreeRoomDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: '101' })
  name!: string;

  @ApiProperty({ example: 'Double' })
  type!: string;

  @ApiProperty()
  beds!: number;

  @ApiProperty()
  maxOccupancy!: number;

  @ApiProperty({ description: 'USD cents' })
  pricePerNight!: number;

  @ApiProperty({ description: 'USD cents: price per night x nights' })
  totalStayPrice!: number;

  @ApiProperty({ example: 'USD' })
  currency!: string;
}

export class FreeRoomsPageDto {
  @ApiProperty({ example: '2026-12-01' })
  checkIn!: string;

  @ApiProperty({ example: '2026-12-04' })
  checkOut!: string;

  @ApiProperty({ example: 3 })
  nights!: number;

  @ApiProperty({ type: [FreeRoomDto], description: 'Cheapest first' })
  data!: FreeRoomDto[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 10 })
  pageSize!: number;

  @ApiProperty()
  total!: number;

  @ApiProperty()
  totalPages!: number;
}

export class HotelPhotoDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  url!: string;
}

export class HotelPolicyDto {
  @ApiProperty({ type: String, nullable: true, example: '14:00' })
  checkInTime!: string | null;

  @ApiProperty({ type: String, nullable: true, example: '12:00' })
  checkOutTime!: string | null;

  @ApiProperty({
    type: [CancellationTierDto],
    description: 'Empty: no refund on cancellation (0%)',
  })
  cancellationTiers!: CancellationTierDto[];
}

/** HTL-02: the hotel details page. */
export class HotelDetailsDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({
    description:
      'False for a deactivated hotel: still shown, but with no available ' +
      'rooms and it cannot be booked (team decision)',
  })
  isActive!: boolean;

  @ApiProperty()
  address!: string;

  @ApiProperty({ example: 'cairo' })
  cityId!: string;

  @ApiProperty({ example: 'EG' })
  countryCode!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ minimum: 1, maximum: 5 })
  starClass!: number;

  @ApiProperty({ type: [String] })
  amenities!: string[];

  @ApiProperty({ type: [HotelPhotoDto] })
  photos!: HotelPhotoDto[];

  @ApiProperty({ type: HotelPolicyDto })
  policy!: HotelPolicyDto;

  @ApiProperty({
    type: HotelReviewsPageDto,
    description:
      'Average rating, number of ratings and the first page of reviews; ' +
      'GET /api/hotels/:id/reviews gives the other pages',
  })
  reviews!: HotelReviewsPageDto;

  @ApiProperty({
    type: FreeRoomsPageDto,
    nullable: true,
    description:
      'The first page of free rooms when checkIn and checkOut are given, ' +
      'otherwise null. GET /api/hotels/:id/rooms/available gives the others',
  })
  availableRooms!: FreeRoomsPageDto | null;
}
