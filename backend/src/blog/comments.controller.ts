import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
  OptionalAuth,
  Roles,
} from '../auth/decorators';
import { ApiErrors, NOT_LOGGED_IN } from '../common/api-errors';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';
import { Role } from '../users/user.enums';
import { CommentsService } from './comments.service';
import { CreateCommentDto, UpdateCommentDto } from './dto/comment-request.dto';
import { CommentDto, CommentsPageDto } from './dto/comment-response.dto';
import { PageQueryDto } from './dto/page-query.dto';

const NOT_A_USER = 'Not a registered user (USER role required)';

/** Comment routes: nested under a post, plus the routes for one comment. */
@ApiTags('Blog')
@Controller()
export class CommentsController {
  constructor(private readonly comments: CommentsService) {}

  @Post('posts/:id/comments')
  @Roles(Role.USER)
  @ApiCookieAuth()
  @ApiOperation({
    summary: 'Comment on a published post (BLG-05)',
    description:
      'The comment is trimmed, not empty and at most 500 characters. Drafts, hidden posts and posts of deactivated authors cannot be commented on (404).',
  })
  @ApiCreatedResponse({ type: CommentDto })
  @ApiErrors({
    400: 'Invalid id or the comment failed validation',
    401: NOT_LOGGED_IN,
    403: NOT_A_USER,
    404: 'Post not found, or not open for comments',
  })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) postId: string,
    @Body() dto: CreateCommentDto,
  ): Promise<CommentDto> {
    return this.comments.create(user, postId, dto);
  }

  @Get('posts/:id/comments')
  @OptionalAuth()
  @ApiCookieAuth()
  @ApiOperation({
    summary: 'List the comments of a post, oldest first (BLG-05)',
    description:
      'Open to guests for published posts, 10 per page. Hidden comments are shown only to their author and to admins.',
  })
  @ApiOkResponse({ type: CommentsPageDto })
  @ApiErrors({
    400: 'Invalid id or page',
    404: 'Post not found, or not visible to this viewer',
  })
  list(
    @CurrentUser() viewer: AuthenticatedUser | undefined,
    @Param('id', ParseObjectIdStringPipe) postId: string,
    @Query() query: PageQueryDto,
  ): Promise<CommentsPageDto> {
    return this.comments.listVisible(viewer, postId, query);
  }

  @Patch('comments/:id')
  @Roles(Role.USER)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Edit my comment (BLG-07)' })
  @ApiOkResponse({ type: CommentDto })
  @ApiErrors({
    400: 'Invalid id or the comment failed validation',
    401: NOT_LOGGED_IN,
    403: 'Not a registered user, or the comment belongs to someone else',
    404: 'Comment not found',
  })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() dto: UpdateCommentDto,
  ): Promise<CommentDto> {
    return this.comments.update(user, id, dto);
  }

  @Delete('comments/:id')
  @HttpCode(204)
  @Roles(Role.USER)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Delete my comment (BLG-07)' })
  @ApiNoContentResponse({ description: 'Comment deleted' })
  @ApiErrors({
    400: 'Invalid id',
    401: NOT_LOGGED_IN,
    403: 'Not a registered user, or the comment belongs to someone else',
    404: 'Comment not found',
  })
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<void> {
    return this.comments.remove(user, id);
  }
}
