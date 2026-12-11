import { ApiProperty } from '@nestjs/swagger';

export class LikeStateDto {
  @ApiProperty({ description: 'Whether the current user likes the post (after the change, for POST and DELETE).' })
  liked!: boolean;

  @ApiProperty({ description: 'The post like count (after the change, for POST and DELETE).' })
  likeCount!: number;
}
