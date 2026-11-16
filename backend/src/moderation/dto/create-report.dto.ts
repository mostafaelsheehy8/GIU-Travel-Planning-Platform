import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsString,
  MaxLength,
} from 'class-validator';
import { trim } from '../../common/transforms';
import { MAX_REPORT_REASON_LENGTH } from '../../blog/blog.constants';
import { CONTENT_TYPES, ContentType } from '../moderation.ports';

export class CreateReportDto {
  @ApiProperty({ enum: Object.values(CONTENT_TYPES) })
  @IsEnum(CONTENT_TYPES)
  targetType!: ContentType;

  @ApiProperty({
    description: 'The id of the post, comment, review or itinerary.',
  })
  @IsMongoId()
  targetId!: string;

  @ApiProperty({ maxLength: MAX_REPORT_REASON_LENGTH })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_REPORT_REASON_LENGTH)
  reason!: string;
}
