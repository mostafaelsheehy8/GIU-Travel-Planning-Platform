import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Min } from 'class-validator';
import { IsOmittable } from '../../common/validation';

/** The author page has two lists, so each one has its own page number (GEN-05). */
export class AuthorPageQueryDto {
  @ApiPropertyOptional({
    minimum: 1,
    default: 1,
    description: 'Page of the published posts, starting at 1 (10 per page).',
  })
  @IsOmittable()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  postsPage: number = 1;

  @ApiPropertyOptional({
    minimum: 1,
    default: 1,
    description: 'Page of the public itineraries, starting at 1 (10 per page).',
  })
  @IsOmittable()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  itinerariesPage: number = 1;
}
