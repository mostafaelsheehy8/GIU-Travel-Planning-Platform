import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import { PageQueryDto } from '../../common/pagination';
import { PublicItinerarySummary } from '../../itineraries/itinerary.views';
import { FavouriteType } from '../schemas/favourite.schema';

export class ListFavouritesQueryDto extends PageQueryDto {
  /** Only hotels or only itineraries. Both when left out. */
  @ApiPropertyOptional({ enum: FavouriteType })
  @IsOptional()
  @IsEnum(FavouriteType)
  type?: FavouriteType;
}

/** A saved hotel, as shown in the favourites list. */
export class FavouriteHotelDto {
  id!: string;
  name!: string;
  /** Official city id from the reference data, e.g. "cairo". */
  cityId!: string;
  countryCode!: string;
  /** 1 to 5. */
  starClass!: number;
  /** The first photo, or null if the hotel has none. */
  @ApiProperty({ type: String, nullable: true })
  photoUrl!: string | null;
}

export class FavouriteDto {
  @ApiProperty({ enum: FavouriteType })
  type!: FavouriteType;

  /** The hotel or itinerary id. */
  id!: string;

  /** When the user saved it. */
  savedAt!: Date;

  /**
   * False when the hotel has been deactivated, or the itinerary is no longer
   * public (made private, hidden, deleted, or its author deactivated). It is
   * then shown with no details, and can still be removed.
   */
  available!: boolean;

  /** Hotels only, when available. */
  @ApiPropertyOptional({ type: FavouriteHotelDto })
  hotel?: FavouriteHotelDto;

  /** Itineraries only, when available: the same summary as public search. */
  @ApiPropertyOptional({ type: PublicItinerarySummary })
  itinerary?: PublicItinerarySummary;
}

/** Whether the signed-in user saved one hotel or itinerary. */
export class FavouriteStatusDto {
  saved!: boolean;
}

export class FavouritesPageDto {
  @ApiProperty({ type: [FavouriteDto] })
  data!: FavouriteDto[];
  page!: number;
  pageSize!: number;
  total!: number;
  totalPages!: number;
}
