import { ApiProperty } from '@nestjs/swagger';
import { PostAuthorDto } from './post-response.dto';

/** One row of the public post list (BLG-02, BLG-08). */
export class PostCardDto {
  id!: string;
  title!: string;

  @ApiProperty({
    description: 'The start of the post text, at most 150 characters.',
  })
  excerpt!: string;

  author!: PostAuthorDto;
  publishedAt!: Date;
  tags!: string[];
  likeCount!: number;
  commentCount!: number;
}

export class PostCardsPageDto {
  @ApiProperty({ type: [PostCardDto] })
  data!: PostCardDto[];

  page!: number;
  pageSize!: number;
  total!: number;
  totalPages!: number;
}
