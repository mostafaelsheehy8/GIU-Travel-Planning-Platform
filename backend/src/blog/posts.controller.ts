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
  UploadedFiles,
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
  Public,
  Roles,
} from '../auth/decorators';
import { ApiErrors, NOT_LOGGED_IN } from '../common/api-errors';
import { PageQueryDto } from '../common/pagination';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';
import { ImageUpload } from '../uploads/image-upload';
import { UploadedImageFile } from '../uploads/uploads.constants';
import { Role } from '../users/user.enums';
import { CreatePostDto } from './dto/create-post.dto';
import { ListPostsQueryDto } from './dto/list-posts-query.dto';
import { PostCardsPageDto } from './dto/post-card.dto';
import { PostDetailDto } from './dto/post-detail.dto';
import { PostDto, PostSummariesPageDto } from './dto/post-response.dto';
import { UpdatePostDto } from './dto/update-post.dto';
import { PostsService } from './posts.service';

const NOT_A_USER = 'Not a registered user (USER role required)';

@ApiTags('Blog')
@Controller('posts')
export class PostsController {
  constructor(private readonly posts: PostsService) {}

  @Post()
  @Roles(Role.USER)
  @ApiCookieAuth()
  @ApiOperation({
    summary: 'Create a post as Draft or Published (BLG-01, BLG-08, BLG-13)',
    description:
      'Title and body are required. Tags are optional (at most 5, 30 characters each). Status defaults to DRAFT. Images are added afterwards with the image upload route. itineraryId optionally attaches one of your own public itineraries (BLG-13, bonus); readers see its public summary in `itinerary`.',
  })
  @ApiCreatedResponse({ type: PostDto })
  @ApiErrors({
    400: 'A field failed validation, or itineraryId is not one of your own public itineraries',
    401: NOT_LOGGED_IN,
    403: NOT_A_USER,
  })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreatePostDto,
  ): Promise<PostDto> {
    return this.posts.create(user, dto);
  }

  @Get()
  @Public()
  @ApiOperation({
    summary: 'Browse and search published posts (BLG-02, BLG-08, BLG-09)',
    description:
      'Open to guests, 10 per page. Without q the newest posts come first. With q, posts whose title, tags or author name contain the keyword are ranked by likes plus comments (highest first), newest first on a tie. Drafts, hidden posts and posts of deactivated authors are never listed. No match gives an empty list.',
  })
  @ApiOkResponse({ type: PostCardsPageDto })
  @ApiErrors({ 400: 'Invalid page, tag or keyword' })
  list(@Query() query: ListPostsQueryDto): Promise<PostCardsPageDto> {
    return this.posts.listPublished(query);
  }

  @Get('mine')
  @Roles(Role.USER)
  @ApiCookieAuth()
  @ApiOperation({
    summary: 'List my posts, drafts included (BLG-03)',
    description:
      'Newest first, 10 per page. Each row has the title, status, dates, like count and comment count.',
  })
  @ApiOkResponse({ type: PostSummariesPageDto })
  @ApiErrors({
    400: 'Invalid page',
    401: NOT_LOGGED_IN,
    403: NOT_A_USER,
  })
  listMine(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: PageQueryDto,
  ): Promise<PostSummariesPageDto> {
    return this.posts.listMine(user, query);
  }

  @Get(':id')
  @OptionalAuth()
  @ApiCookieAuth()
  @ApiOperation({
    summary: 'Read one post with its first comments (BLG-02)',
    description:
      'Open to guests for published posts. Includes the first page of comments, oldest first; use GET /api/posts/{id}/comments for more. Drafts are visible only to their author; hidden posts only to their author and admins. Anyone else gets 404.',
  })
  @ApiOkResponse({ type: PostDetailDto })
  @ApiErrors({
    400: 'Invalid id',
    404: 'Post not found, or not visible to this viewer',
  })
  findOne(
    @CurrentUser() viewer: AuthenticatedUser | undefined,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<PostDetailDto> {
    return this.posts.findVisible(viewer, id);
  }

  @Patch(':id')
  @Roles(Role.USER)
  @ApiCookieAuth()
  @ApiOperation({
    summary:
      'Edit my post, its tags, its status or its itinerary (BLG-04, BLG-08, BLG-13)',
    description:
      'Only the fields sent are changed. itineraryId attaches one of your own public itineraries, null removes it, and re-sending the attached id keeps it even if it is no longer public (BLG-13, bonus).',
  })
  @ApiOkResponse({ type: PostDto })
  @ApiErrors({
    400: 'Invalid id, a field failed validation, or itineraryId is not one of your own public itineraries',
    401: NOT_LOGGED_IN,
    403: 'Not a registered user, or the post belongs to someone else',
    404: 'Post not found',
  })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() dto: UpdatePostDto,
  ): Promise<PostDto> {
    return this.posts.update(user, id, dto);
  }

  @Post(':id/images')
  @Roles(Role.USER)
  @ApiCookieAuth()
  @ImageUpload('post')
  @ApiOperation({
    summary: 'Attach images to my post (BLG-10, GEN-08)',
    description:
      'Send one or more files in the multipart field "images". JPG or PNG, up to 5 MB each, at most 5 images per post in total. If any file is rejected, none is saved. Returns the updated post.',
  })
  @ApiCreatedResponse({ type: PostDto })
  @ApiErrors({
    401: NOT_LOGGED_IN,
    403: 'Not a registered user, or the post belongs to someone else',
    404: 'Post not found',
  })
  addImages(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @UploadedFiles() files: UploadedImageFile[],
  ): Promise<PostDto> {
    return this.posts.addImages(user, id, files);
  }

  @Delete(':id/images/:imageId')
  @Roles(Role.USER)
  @HttpCode(204)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Remove an image from my post (BLG-10)' })
  @ApiNoContentResponse({ description: 'The image and its file were removed' })
  @ApiErrors({
    400: 'Invalid id',
    401: NOT_LOGGED_IN,
    403: 'Not a registered user, or the post belongs to someone else',
    404: 'Post or image not found',
  })
  removeImage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Param('imageId', ParseObjectIdStringPipe) imageId: string,
  ): Promise<void> {
    return this.posts.removeImage(user, id, imageId);
  }

  @Delete(':id')
  @HttpCode(204)
  @Roles(Role.USER)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Delete my post (BLG-04)' })
  @ApiNoContentResponse({ description: 'Post deleted' })
  @ApiErrors({
    400: 'Invalid id',
    401: NOT_LOGGED_IN,
    403: 'Not a registered user, or the post belongs to someone else',
    404: 'Post not found',
  })
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<void> {
    return this.posts.remove(user, id);
  }
}
