import {
  ConflictException,
  Controller,
  Delete,
  HttpCode,
  Param,
  ParseEnumPipe,
  Patch,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiNoContentResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser, Roles } from '../auth/decorators';
import { ApiErrors, NOT_ADMIN, NOT_LOGGED_IN } from '../common/api-errors';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';
import { Role } from '../users/user.enums';
import { AdminModerationService } from './admin-moderation.service';
import { CONTENT_TYPES, ContentType } from './moderation.ports';

@ApiTags('Administration')
@ApiCookieAuth()
@Roles(Role.ADMIN)
@Controller('admin/content')
export class AdminContentController {
  constructor(private readonly moderation: AdminModerationService) {}

  @Patch(':type/:id/hide')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Hide a post, comment, review or itinerary (GEN-10)',
    description:
      'Hidden content is visible only to its author and admins. Open reports about it are resolved. The hide is written to the audit log.',
  })
  @ApiParam({ name: 'type', enum: Object.values(CONTENT_TYPES) })
  @ApiNoContentResponse({ description: 'Content hidden' })
  @ApiErrors({
    400: 'Invalid type or id',
    401: NOT_LOGGED_IN,
    403: NOT_ADMIN,
    404: 'The content does not exist',
    409: 'The content is already hidden',
    501: 'Reviews or itineraries are not connected yet',
  })
  async hide(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('type', new ParseEnumPipe(CONTENT_TYPES)) type: ContentType,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<void> {
    const result = await this.moderation.hideContent(admin.id, type, id);
    if (result === 'unchanged') {
      throw new ConflictException('The content is already hidden');
    }
  }

  @Delete(':type/:id')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Delete a post, comment, review or itinerary (GEN-10)',
    description:
      'Deletes the content for good (a post with its comments and likes). Open reports about it are resolved. The deletion is written to the audit log.',
  })
  @ApiParam({ name: 'type', enum: Object.values(CONTENT_TYPES) })
  @ApiNoContentResponse({ description: 'Content deleted' })
  @ApiErrors({
    400: 'Invalid type or id',
    401: NOT_LOGGED_IN,
    403: NOT_ADMIN,
    404: 'The content does not exist',
    501: 'Reviews or itineraries are not connected yet',
  })
  delete(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('type', new ParseEnumPipe(CONTENT_TYPES)) type: ContentType,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<void> {
    return this.moderation.deleteContent(admin.id, type, id);
  }
}
