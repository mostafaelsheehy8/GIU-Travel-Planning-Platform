import { ApiProperty } from '@nestjs/swagger';
import {
  CityNameView,
  CountryNameView,
} from '../../itineraries/itinerary.views';
import { PostCardsPageDto } from './post-card.dto';

export class AuthorProfileDto {
  id!: string;
  name!: string;

  @ApiProperty({ description: 'When the author joined the platform.' })
  joinedAt!: Date;
}

/** One public itinerary, as provided by the itineraries module (ITN-20). */
export class PublicItineraryDto {
  id!: string;
  title!: string;

  @ApiProperty({
    type: [String],
    description: 'Official country codes, e.g. "EG".',
  })
  countryCodes!: string[];

  @ApiProperty({
    type: [CountryNameView],
    description: 'The same countries as countryCodes, with their names.',
  })
  countries!: CountryNameView[];

  @ApiProperty({
    type: [CityNameView],
    description:
      'The different cities of the days, in the order first visited.',
  })
  cities!: CityNameView[];

  @ApiProperty({ type: String, description: 'Start date of the itinerary.' })
  startDate!: Date | string;

  dayCount!: number;

  @ApiProperty({ type: String })
  updatedAt!: Date | string;

  @ApiProperty({
    description:
      'Shown as "Deleted user" with a null id when the author is deactivated.',
  })
  author!: { id: string | null; name: string };
}

export class PublicItinerariesPageDto {
  @ApiProperty({ type: [PublicItineraryDto] })
  data!: PublicItineraryDto[];

  page!: number;
  pageSize!: number;
  total!: number;
  totalPages!: number;
}

/** The public author page (BLG-12). The author's email is never included. */
export class AuthorPageDto {
  author!: AuthorProfileDto;

  @ApiProperty({
    type: PostCardsPageDto,
    description: 'Published posts, newest first.',
  })
  posts!: PostCardsPageDto;

  @ApiProperty({
    type: PublicItinerariesPageDto,
    description: 'Public itineraries.',
  })
  itineraries!: PublicItinerariesPageDto;
}
