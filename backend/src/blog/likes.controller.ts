import { Controller, Delete, Get, Param, Post } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser, Roles } from '../auth/decorators';
import { ApiErrors, NOT_LOGGED_IN } from '../common/api-errors';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';
import { Role } from '../users/user.enums';
import { LikeStateDto } from './dto/like-state.dto';
import { LikesService } from './likes.service';

const NOT_A_USER = 'Not a registered user (USER role required)';

@ApiTags('Blog')
@Controller('posts/:id/like')
export class LikesController {
  constructor(private readonly likes: LikesService) {}

  @Get()
  @Roles(Role.USER)
  @ApiCookieAuth()
  @ApiOperation({
    summary: 'Whether I like a post (BLG-06)',
    description:
      'Returns liked (true or false) and the like count, so the page can show the right button after a reload.',
  })
  @ApiOkResponse({ type: LikeStateDto })
  @ApiErrors({
    400: 'Invalid id',
    401: NOT_LOGGED_IN,
    403: NOT_A_USER,
    404: 'Post not found, or not open for likes',
  })
  state(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) postId: string,
  ): Promise<LikeStateDto> {
    return this.likes.state(user, postId);
  }

  @Post()
  @Roles(Role.USER)
  @ApiCookieAuth()
  @ApiOperation({
    summary: 'Like a published post (BLG-06)',
    description:
      'A user can like a post once. Liking it again gives 409. Returns the new like count.',
  })
  @ApiCreatedResponse({ type: LikeStateDto })
  @ApiErrors({
    400: 'Invalid id',
    401: NOT_LOGGED_IN,
    403: NOT_A_USER,
    404: 'Post not found, or not open for likes',
    409: 'You already like this post',
  })
  like(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) postId: string,
  ): Promise<LikeStateDto> {
    return this.likes.like(user, postId);
  }

  @Delete()
  @Roles(Role.USER)
  @ApiCookieAuth()
  @ApiOperation({
    summary: 'Remove my like from a post (BLG-06)',
    description: 'Returns the new like count.',
  })
  @ApiOkResponse({ type: LikeStateDto })
  @ApiErrors({
    400: 'Invalid id',
    401: NOT_LOGGED_IN,
    403: NOT_A_USER,
    404: 'You have not liked this post',
  })
  unlike(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) postId: string,
  ): Promise<LikeStateDto> {
    return this.likes.unlike(user, postId);
  }
}
