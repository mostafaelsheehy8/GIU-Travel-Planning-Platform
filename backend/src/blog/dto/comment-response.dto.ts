import { ApiProperty } from '@nestjs/swagger';
import { PostAuthorDto } from './post-response.dto';

export class CommentDto {
  id!: string;
  postId!: string;

  @ApiProperty({
    type: PostAuthorDto,
    description:
      'Shown as "Deleted user" with a null id when the author is deactivated.',
  })
  author!: PostAuthorDto;

  content!: string;
  createdAt!: Date;
  updatedAt!: Date;

  @ApiProperty({
    description:
      'True when an admin has hidden the comment (GEN-10). Only its author and admins ever see hidden comments.',
  })
  hidden!: boolean;
}

export class CommentsPageDto {
  @ApiProperty({ type: [CommentDto] })
  data!: CommentDto[];

  page!: number;
  pageSize!: number;
  total!: number;
  totalPages!: number;
}
