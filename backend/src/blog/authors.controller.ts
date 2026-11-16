import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/decorators';
import { ApiErrors } from '../common/api-errors';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';
import { AuthorsService } from './authors.service';
import { AuthorPageQueryDto } from './dto/author-page-query.dto';
import { AuthorPageDto } from './dto/author-page.dto';

@ApiTags('Blog')
@Controller('authors')
export class AuthorsController {
  constructor(private readonly authors: AuthorsService) {}

  @Get(':id')
  @Public()
  @ApiOperation({
    summary: 'Public author page (BLG-12)',
    description:
      'Open to guests. Shows the author name and join date, their published posts and their public itineraries, 10 per page each (postsPage and itinerariesPage). The email is never shown. Unknown ids, deactivated users and accounts that are not regular users give 404.',
  })
  @ApiOkResponse({ type: AuthorPageDto })
  @ApiErrors({
    400: 'Invalid id or page number',
    404: 'Author not found',
  })
  getAuthorPage(
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Query() query: AuthorPageQueryDto,
  ): Promise<AuthorPageDto> {
    return this.authors.getAuthorPage(id, query);
  }
}
