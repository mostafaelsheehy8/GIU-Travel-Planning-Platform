import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { PageQueryDto } from '../../common/pagination';

export const HOTEL_SORT_FIELDS = ['price', 'rating'] as const;
export type HotelSortBy = (typeof HOTEL_SORT_FIELDS)[number];
export const SORT_ORDERS = ['asc', 'desc'] as const;
export type HotelSortOrder = (typeof SORT_ORDERS)[number];

/**
 * What `HotelSearchService.search` accepts: a plain object, as Member 7 calls
 * it directly (ITN-25). Optional fields take the same defaults as the HTTP
 * route: rooms 1, sortBy 'price', order 'asc', page 1.
 */
export interface HotelSearchQuery {
  cityId?: string;
  countryCode?: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  rooms?: number;
  minPrice?: number;
  maxPrice?: number;
  minRating?: number;
  sortBy?: HotelSortBy;
  order?: HotelSortOrder;
  page?: number;
}

/**
 * HTL-11, HTL-12: `GET /api/hotels/search`, also called directly by Member 7
 * (ITN-25) with cityId, checkIn, checkOut, guests, rooms and page.
 * Exactly one of cityId and countryCode (Member 5's decision); the service
 * checks that, the dates, and minPrice <= maxPrice.
 */
export class SearchHotelsDto extends PageQueryDto {
  @ApiPropertyOptional({
    example: 'cairo',
    description: 'Official city_id. Give this or countryCode, not both',
  })
  @IsOptional()
  @IsString()
  cityId?: string;

  @ApiPropertyOptional({
    example: 'EG',
    description: 'Official country code. Give this or cityId, not both',
  })
  @IsOptional()
  @IsString()
  countryCode?: string;

  @ApiProperty({ example: '2026-12-01', description: 'YYYY-MM-DD' })
  @IsString()
  checkIn!: string;

  @ApiProperty({
    example: '2026-12-04',
    description: 'YYYY-MM-DD, after checkIn. The stay is the nights before it.',
  })
  @IsString()
  checkOut!: string;

  @ApiProperty({ minimum: 1, example: 2 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  guests!: number;

  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rooms: number = 1;

  @ApiPropertyOptional({
    minimum: 0,
    description:
      "Inclusive, USD cents: the hotel's cheapest free room per night",
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  minPrice?: number;

  @ApiPropertyOptional({
    minimum: 0,
    description: 'Inclusive, USD cents; not below minPrice',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  maxPrice?: number;

  @ApiPropertyOptional({
    minimum: 1,
    maximum: 5,
    description: 'Minimum average rating; unrated hotels are then left out',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(5)
  minRating?: number;

  @ApiPropertyOptional({ enum: HOTEL_SORT_FIELDS, default: 'price' })
  @IsOptional()
  @IsIn(HOTEL_SORT_FIELDS)
  sortBy: HotelSortBy = 'price';

  @ApiPropertyOptional({
    enum: SORT_ORDERS,
    default: 'asc',
    description: 'Unrated hotels are always last when sorting by rating',
  })
  @IsOptional()
  @IsIn(SORT_ORDERS)
  order: HotelSortOrder = 'asc';
}

export class SearchCityDto {
  @ApiProperty({ example: 'cairo' })
  id!: string;

  @ApiProperty({ example: 'Cairo' })
  name!: string;
}

export class SearchCountryDto {
  @ApiProperty({ example: 'EG' })
  code!: string;

  @ApiProperty({ example: 'Egypt' })
  name!: string;
}

/** HTL-11, HTL-12: one hotel in the results (the fields agreed with Member 7). */
export class HotelSearchResultDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ minimum: 1, maximum: 5 })
  starClass!: number;

  @ApiProperty({ type: SearchCityDto })
  city!: SearchCityDto;

  @ApiProperty({ type: SearchCountryDto })
  country!: SearchCountryDto;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 4.3,
    description: 'Average of visible reviews, 1 decimal place; null if none',
  })
  averageRating!: number | null;

  @ApiProperty()
  ratingCount!: number;

  @ApiProperty({
    description: 'USD cents: the cheapest room free for the whole stay',
  })
  cheapestPricePerNight!: number;

  @ApiProperty({ example: 'USD' })
  currency!: string;
}

export class HotelSearchPageDto {
  @ApiProperty({ type: [HotelSearchResultDto] })
  data!: HotelSearchResultDto[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 10 })
  pageSize!: number;

  @ApiProperty()
  total!: number;

  @ApiProperty()
  totalPages!: number;
}
