import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UploadedFiles,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser } from '../auth/decorators';
import { ApiErrors, NOT_LOGGED_IN } from '../common/api-errors';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';
import { ImageUpload } from '../uploads/image-upload';
import { UploadedImageFile } from '../uploads/uploads.constants';
import { ActivitiesService } from './activities.service';
import { ActivityView } from './activity.views';
import { UpdateActivityDto } from './dto/activity.dto';
import { MAX_ACTIVITY_IMAGES } from './schemas/activity.schema';

const NOT_OWNER = 'Not your itinerary, or a password change is required';
const NOT_FOUND = 'Activity not found';

/**
 * The single controller for /api/activities (Member 7). Activities are added
 * through POST /api/itineraries/:id/days/:dayId/activities, in the itineraries
 * controller, and listed inside the itinerary detail. Their images (ITN-12)
 * are attached and removed here.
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

  // ---------------------------------------------------------------------------
  // Images (ITN-12, GEN-08)
  // ---------------------------------------------------------------------------

  @Post(':id/images')
  @ImageUpload('activity')
  @ApiOperation({
    summary: 'Attach images to an activity (ITN-12, GEN-08)',
    description: `Send one or more files in the "images" field of a multipart/form-data body. JPG or PNG, up to 5 MB each, at most ${MAX_ACTIVITY_IMAGES} per activity. If any file is rejected, or the activity would go past ${MAX_ACTIVITY_IMAGES}, none are saved. Returns the activity with its images; each image is served at its url.`,
  })
  @ApiParam({ name: 'id', description: 'Activity id' })
  @ApiCreatedResponse({ type: ActivityView })
  @ApiErrors({
    401: NOT_LOGGED_IN,
    403: NOT_OWNER,
    404: NOT_FOUND,
  })
  addImages(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @UploadedFiles() files: UploadedImageFile[],
  ): Promise<ActivityView> {
    return this.activities.addImages(user, id, files);
  }

  @Delete(':id/images/:imageId')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Remove an image from an activity (ITN-12)',
    description: 'The image leaves the activity and its file is deleted.',
  })
  @ApiParam({ name: 'id', description: 'Activity id' })
  @ApiParam({
    name: 'imageId',
    description: 'The id of the image, from the activity’s images list',
  })
  @ApiNoContentResponse({ description: 'Image removed' })
  @ApiErrors({
    400: 'Invalid activity id or image id',
    401: NOT_LOGGED_IN,
    403: NOT_OWNER,
    404: 'Activity not found, or the image is not on this activity',
  })
  async removeImage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
  ): Promise<void> {
    await this.activities.removeImage(user, id, imageId);
  }
}
