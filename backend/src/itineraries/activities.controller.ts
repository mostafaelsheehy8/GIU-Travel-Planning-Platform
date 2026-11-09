import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  Patch,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser } from '../auth/decorators';
import { ApiErrors, NOT_LOGGED_IN } from '../common/api-errors';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';
import { ActivitiesService } from './activities.service';
import { ActivityView } from './activity.views';
import { UpdateActivityDto } from './dto/activity.dto';

const NOT_OWNER = 'Not your itinerary, or a password change is required';
const NOT_FOUND = 'Activity not found';

/**
 * The single controller for /api/activities (Member 7). Activities are added
 * through POST /api/itineraries/:id/days/:dayId/activities, in the itineraries
 * controller, and listed inside the itinerary detail.
 */
@ApiTags('Itineraries')
@ApiCookieAuth()
@Controller('activities')
export class ActivitiesController {
  constructor(private readonly activities: ActivitiesService) {}

  @Patch(':id')
  @ApiOperation({
    summary: 'Edit an activity (ITN-10)',
    description:
      'Send only the fields to change. Send time or cost as null to remove it.',
  })
  @ApiParam({ name: 'id', description: 'Activity id' })
  @ApiOkResponse({ type: ActivityView })
  @ApiErrors({
    400: 'Invalid id, a field failed validation, or the currency is not supported',
    401: NOT_LOGGED_IN,
    403: NOT_OWNER,
    404: NOT_FOUND,
  })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() dto: UpdateActivityDto,
  ): Promise<ActivityView> {
    return this.activities.update(user, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete an activity (ITN-10)' })
  @ApiParam({ name: 'id', description: 'Activity id' })
  @ApiNoContentResponse({ description: 'Activity deleted' })
  @ApiErrors({
    400: 'Invalid id',
    401: NOT_LOGGED_IN,
    403: NOT_OWNER,
    404: NOT_FOUND,
  })
  async remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<void> {
    await this.activities.remove(user, id);
  }
}
