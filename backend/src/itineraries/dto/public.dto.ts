import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsInt, IsNotEmpty, IsOptional, IsString, Min } from 'class-validator';
import { PageQueryDto } from '../../common/pagination';
import { trim } from '../../common/transforms';

/**
 * ITN-21: search public itineraries. Every input given must match (team
 * decision); with none, all public itineraries are listed.
 */
export class SearchPublicItinerariesDto extends PageQueryDto {
  @ApiPropertyOptional({
    example: 'cairo',
    description:
      'A keyword found anywhere in the title, a country name or a city name, ignoring case',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  q?: string;

  @ApiPropertyOptional({
    example: 3,
    description: 'The shortest duration, in days',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  minDays?: number;

  @ApiPropertyOptional({
    example: 10,
    description: 'The longest duration, in days. Not less than minDays.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  maxDays?: number;

  @ApiPropertyOptional({
    example: 'EG',
    description:
      'Official country code: one of the countries selected on the itinerary',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  countryCode?: string;

  @ApiPropertyOptional({
    example: 'cairo',
    description: 'Official city id: the city of one of the itinerary’s days',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  cityId?: string;
}

/** ITN-21, ITN-18: the currency to show a public itinerary's budget totals in. */
export class ViewPublicItineraryQueryDto {
  @ApiPropertyOptional({
    example: 'EUR',
    description:
      'A supported currency code. Leave it out to use your preferred currency, or USD for guests and users who have set none.',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  currency?: string;
}
