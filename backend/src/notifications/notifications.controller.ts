import { Controller, Get, Param, Patch, Query } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser } from '../auth/decorators';
import { ApiErrors, NOT_LOGGED_IN } from '../common/api-errors';
import { PageQueryDto } from '../common/pagination';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';
import {
  NotificationDto,
  NotificationsPageDto,
  UnreadCountDto,
} from './dto/notification.dto';
import { NotificationsService } from './notifications.service';

/** GEN-01: every logged-in role reads only its own notifications. */
@ApiTags('Notifications')
@ApiCookieAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @ApiOperation({ summary: 'List my notifications, newest first (GEN-01)' })
  @ApiOkResponse({ type: NotificationsPageDto })
  @ApiErrors({ 400: 'Invalid page', 401: NOT_LOGGED_IN })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: PageQueryDto,
  ): Promise<NotificationsPageDto> {
    return this.notifications.list(user.id, query.page);
  }

  // Declared before the :id route.
  @Get('unread-count')
  @ApiOperation({ summary: 'Count my unread notifications (GEN-01)' })
  @ApiOkResponse({ type: UnreadCountDto })
  @ApiErrors({ 401: NOT_LOGGED_IN })
  async unreadCount(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<UnreadCountDto> {
    return { count: await this.notifications.unreadCount(user.id) };
  }

  @Patch(':id/read')
  @ApiOperation({ summary: 'Mark one of my notifications as read (GEN-01)' })
  @ApiParam({ name: 'id', description: 'Notification id' })
  @ApiOkResponse({ type: NotificationDto })
  @ApiErrors({
    400: 'Invalid id',
    401: NOT_LOGGED_IN,
    403: "Another user's notification",
    404: 'Notification not found',
  })
  markRead(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<NotificationDto> {
    return this.notifications.markRead(user, id);
  }
}
