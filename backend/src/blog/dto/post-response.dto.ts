import { ApiProperty } from '@nestjs/swagger';
import { PostStatus } from '../blog.enums';

export class PostAuthorDto {
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Null when the author is shown as "Deleted user".',
  })
  id!: string | null;

  name!: string;
}

export class PostImageDto {
  id!: string;
  url!: string;
  contentType!: string;
  size!: number;
}

export class PostDto {
  id!: string;
  author!: PostAuthorDto;
  title!: string;
  body!: string;

  @ApiProperty({ enum: PostStatus })
  status!: PostStatus;

  tags!: string[];

  @ApiProperty({ type: [PostImageDto] })
  images!: PostImageDto[];

  likeCount!: number;
  commentCount!: number;

  @ApiProperty({ type: Date, nullable: true })
  publishedAt!: Date | null;

  createdAt!: Date;
  updatedAt!: Date;

  @ApiProperty({
    description: 'True when an admin has hidden the post (GEN-10).',
  })
  hidden!: boolean;
}

/** One row of the author's own post list (BLG-03). */
export class PostSummaryDto {
  id!: string;
  title!: string;

  @ApiProperty({ enum: PostStatus })
  status!: PostStatus;

  createdAt!: Date;

  @ApiProperty({ type: Date, nullable: true })
  publishedAt!: Date | null;

  likeCount!: number;
  commentCount!: number;

  @ApiProperty({
    description: 'True when an admin has hidden the post (GEN-10).',
  })
  hidden!: boolean;
}

export class PostSummariesPageDto {
  @ApiProperty({ type: [PostSummaryDto] })
  data!: PostSummaryDto[];

  page!: number;
  pageSize!: number;
  total!: number;
  totalPages!: number;
}
