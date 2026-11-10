import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { PageQueryDto } from '../../common/pagination';
import { IsOmittable } from '../../common/validation';
import { MAX_SEARCH_LENGTH, MAX_TAG_LENGTH } from '../blog.constants';
import { normalizeTagParam } from '../tag-param.util';

/** Query string for browsing and searching published posts (BLG-02, BLG-08, BLG-09). */
export class ListPostsQueryDto extends PageQueryDto {
  @ApiPropertyOptional({
    maxLength: MAX_TAG_LENGTH,
    description:
      'Only posts with this tag. Case and surrounding spaces are ignored.',
  })
  @IsOmittable()
  @Transform(({ value }) =>
    typeof value === 'string' ? normalizeTagParam(value) : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_TAG_LENGTH)
  tag?: string;

  @ApiPropertyOptional({
    maxLength: MAX_SEARCH_LENGTH,
    description:
      'Keyword searched in the title, tags and author name, ignoring case. When given, results are ranked by likes plus comments.',
  })
  @IsOmittable()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() || undefined : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_SEARCH_LENGTH)
  q?: string;
}
