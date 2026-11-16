import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsNotEmpty,
  IsString,
  MaxLength,
} from 'class-validator';
import { trim } from '../../common/transforms';
import { IsOmittable } from '../../common/validation';
import {
  MAX_BODY_LENGTH,
  MAX_TAG_LENGTH,
  MAX_TAGS,
  MAX_TITLE_LENGTH,
} from '../blog.constants';
import { PostStatus } from '../blog.enums';
import { normalizeTagsInput } from '../tags.util';

/** Every field is optional; only the fields that are sent are changed. */
export class UpdatePostDto {
  @ApiPropertyOptional({ maxLength: MAX_TITLE_LENGTH })
  @IsOmittable()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_TITLE_LENGTH)
  title?: string;

  @ApiPropertyOptional({ maxLength: MAX_BODY_LENGTH })
  @IsOmittable()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_BODY_LENGTH)
  body?: string;

  @ApiPropertyOptional({
    type: [String],
    maxItems: MAX_TAGS,
    description: `Replaces all tags. At most ${MAX_TAGS} tags of ${MAX_TAG_LENGTH} characters; send [] to remove them.`,
  })
  @IsOmittable()
  @Transform(({ value }) => normalizeTagsInput(value))
  @IsArray()
  @ArrayMaxSize(MAX_TAGS)
  @IsString({ each: true })
  @MaxLength(MAX_TAG_LENGTH, { each: true })
  tags?: string[];

  @ApiPropertyOptional({
    enum: PostStatus,
    description: 'Publish a draft, or move a published post back to draft.',
  })
  @IsOmittable()
  @IsEnum(PostStatus)
  status?: PostStatus;
}
