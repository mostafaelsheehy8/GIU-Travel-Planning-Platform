import { Controller, Get, Param, Query } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { Public } from '../auth/decorators';
import { ApiErrors } from '../common/api-errors';
import { PageQueryDto } from './dto/page-query.dto';
import { PostCardsPageDto } from './dto/post-card.dto';
import { PostsService } from './posts.service';

@ApiTags('Blog')
@Controller('tags')
export class TagsController {
  constructor(private readonly posts: PostsService) {}

  @Get(':tag/posts')
  @Public()
  @ApiOperation({
    summary: 'Published posts with a tag (BLG-08)',
    description:
      'Open to guests. The tag is matched ignoring case and surrounding spaces. A tag nobody uses gives an empty list.',
  })
  @ApiParam({ name: 'tag', description: 'The tag text, for example "cairo"' })
  @ApiOkResponse({ type: PostCardsPageDto })
  @ApiErrors({ 400: 'Invalid page' })
  listByTag(
    @Param('tag') tag: string,
    @Query() query: PageQueryDto,
  ): Promise<PostCardsPageDto> {
    return this.posts.listByTag(tag, query);
  }
}
