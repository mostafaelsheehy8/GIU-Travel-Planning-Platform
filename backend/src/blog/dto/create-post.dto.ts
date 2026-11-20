import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsString,
  MaxLength,
  ValidateIf,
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

export class CreatePostDto {
  @ApiProperty({ maxLength: MAX_TITLE_LENGTH })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_TITLE_LENGTH)
  title!: string;

  @ApiProperty({ maxLength: MAX_BODY_LENGTH })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_BODY_LENGTH)
  body!: string;

  @ApiPropertyOptional({
    type: [String],
    maxItems: MAX_TAGS,
    description: `At most ${MAX_TAGS} tags of ${MAX_TAG_LENGTH} characters. Tags are trimmed, lower-cased and de-duplicated.`,
  })
  @IsOmittable()
  @Transform(({ value }) => normalizeTagsInput(value))
  @IsArray()
  @ArrayMaxSize(MAX_TAGS)
  @IsString({ each: true })
  @MaxLength(MAX_TAG_LENGTH, { each: true })
  tags?: string[];

  @ApiPropertyOptional({ enum: PostStatus, default: PostStatus.DRAFT })
  @IsOmittable()
  @IsEnum(PostStatus)
  status?: PostStatus;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description:
      'BLG-13 (bonus): the id of one of your own public itineraries to attach to the post. Leave it out or send null for none.',
  })
  @IsOmittable()
  @ValidateIf((_dto, value: unknown) => value !== null)
  @IsMongoId({ message: 'itineraryId must be a valid id' })
  itineraryId?: string | null;
}
