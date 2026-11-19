import { ApiProperty } from '@nestjs/swagger';
import { CommentsPageDto } from './comment-response.dto';
import { PostDto } from './post-response.dto';

/** The post page (BLG-02): the post plus the first page of its comments, oldest first. */
export class PostDetailDto extends PostDto {
  @ApiProperty({ type: CommentsPageDto })
  comments!: CommentsPageDto;
}
