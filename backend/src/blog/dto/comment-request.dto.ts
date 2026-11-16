import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { trim } from '../../common/transforms';
import { MAX_COMMENT_LENGTH } from '../blog.constants';

export class CreateCommentDto {
  @ApiProperty({ maxLength: MAX_COMMENT_LENGTH })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_COMMENT_LENGTH)
  content!: string;
}

/** The new text replaces the old one, so the same rules apply (BLG-07). */
export class UpdateCommentDto extends CreateCommentDto {}
