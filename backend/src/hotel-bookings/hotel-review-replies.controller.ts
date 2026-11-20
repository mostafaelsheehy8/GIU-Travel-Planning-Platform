import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  Patch,
  Post,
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
import { AuthenticatedUser, CurrentUser, Roles } from '../auth/decorators';
import { ApiErrors, NOT_LOGGED_IN } from '../common/api-errors';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';
import { Role } from '../users/user.enums';
import { HotelReviewDto, ReviewReplyDto } from './dto/hotel-review.dto';
import { HotelReviewsService } from './hotel-reviews.service';

const NOT_THIS_HOTEL =
  'Only a hotel moderator, and only for reviews of the hotel they manage';

/**
 * HTL-26 (Bonus): a hotel moderator replies to a review of their hotel. The
 * path follows the project specification (POST /api/reviews/:id/reply).
 */
@ApiTags('Hotel reviews')
@ApiCookieAuth()
@Controller('reviews')
export class HotelReviewRepliesController {
  constructor(private readonly reviews: HotelReviewsService) {}

  @Post(':id/reply')
  @Roles(Role.HOTEL_MODERATOR)
  @ApiOperation({
    summary: 'Reply to a review of my hotel (HTL-26)',
    description:
      'One reply per review, at most 1000 characters; blank text is ' +
      'rejected. It is shown with the review in the hotel reviews list. ' +
      'Hidden and deleted reviews cannot get a reply.',
  })
  @ApiParam({ name: 'id', description: 'Review id' })
  @ApiCreatedResponse({ type: HotelReviewDto })
  @ApiErrors({
    400: 'Invalid id, or blank or too long text',
    401: NOT_LOGGED_IN,
    403: NOT_THIS_HOTEL,
    404: 'Review not found, hidden or deleted',
    409: 'The review already has a reply; edit it instead',
  })
  addReply(
    @CurrentUser() moderator: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() dto: ReviewReplyDto,
  ): Promise<HotelReviewDto> {
    return this.reviews.addReply(moderator, id, dto);
  }

  @Patch(':id/reply')
  @Roles(Role.HOTEL_MODERATOR)
  @ApiOperation({
    summary: "Edit my hotel's reply to a review (HTL-26)",
    description:
      'Any moderator of the hotel may edit the reply, since it speaks for ' +
      'the hotel.',
  })
  @ApiParam({ name: 'id', description: 'Review id' })
  @ApiOkResponse({ type: HotelReviewDto })
  @ApiErrors({
    400: 'Invalid id, or blank or too long text',
    401: NOT_LOGGED_IN,
    403: NOT_THIS_HOTEL,
    404: 'Review not found, hidden or deleted, or it has no reply',
  })
  updateReply(
    @CurrentUser() moderator: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() dto: ReviewReplyDto,
  ): Promise<HotelReviewDto> {
    return this.reviews.updateReply(moderator, id, dto);
  }

  @Delete(':id/reply')
  @HttpCode(204)
  @Roles(Role.HOTEL_MODERATOR)
  @ApiOperation({
    summary: "Delete my hotel's reply to a review (HTL-26)",
    description:
      'Any moderator of the hotel may delete it; a new reply can then be ' +
      'posted.',
  })
  @ApiParam({ name: 'id', description: 'Review id' })
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiErrors({
    400: 'Invalid id',
    401: NOT_LOGGED_IN,
    403: NOT_THIS_HOTEL,
    404: 'Review not found, hidden or deleted, or it has no reply',
  })
  removeReply(
    @CurrentUser() moderator: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<void> {
    return this.reviews.removeReply(moderator, id);
  }
}
