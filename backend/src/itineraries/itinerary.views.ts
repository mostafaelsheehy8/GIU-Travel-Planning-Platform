import { ApiProperty } from '@nestjs/swagger';
import { PublicAuthor } from '../users/public-author';

/** How an author appears to other users (ACC-12, ACC-16). */
export class PublicAuthorView implements PublicAuthor {
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Null for "Deleted user"',
  })
  id!: string | null;

  @ApiProperty({ example: 'Baraa Tantawy' })
  name!: string;
}

/**
 * One public itinerary in a list: the author page (Member 8, BLG-12) and
 * public search (ITN-21). Never includes the author's email.
 */
export class PublicItinerarySummary {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'Five days in Egypt' })
  title!: string;

  @ApiProperty({
    type: [String],
    example: ['EG'],
    description: 'Official country codes',
  })
  countryCodes!: string[];

  @ApiProperty({ example: '2026-12-20', description: 'YYYY-MM-DD' })
  startDate!: string;

  @ApiProperty({ example: 5 })
  dayCount!: number;

  @ApiProperty()
  updatedAt!: Date;

  @ApiProperty({ type: PublicAuthorView })
  author!: PublicAuthorView;
}
