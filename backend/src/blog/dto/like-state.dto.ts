import { ApiProperty } from '@nestjs/swagger';

export class LikeStateDto {
  @ApiProperty({ description: 'Whether the current user now likes the post.' })
  liked!: boolean;

  @ApiProperty({ description: 'The post like count after the change.' })
  likeCount!: number;
}
