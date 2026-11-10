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
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser, Roles } from '../auth/decorators';
import { ApiErrors, NOT_INTEGRATED, NOT_LOGGED_IN } from '../common/api-errors';
import { Page } from '../common/pagination';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';
import { Role } from '../users/user.enums';
import { ActivitiesService } from './activities.service';
import { ActivityView } from './activity.views';
import { CreateActivityDto } from './dto/activity.dto';
import { CreateDayDto, ReorderDayDto, UpdateDayDto } from './dto/day.dto';
import {
  ConfirmDeleteDto,
  CreateItineraryDto,
  ListItinerariesQueryDto,
  UpdateItineraryDto,
} from './dto/itinerary.dto';
import { ItinerariesService } from './itineraries.service';
import {
  ItineraryDetail,
  ItineraryListItem,
  ItineraryListPage,
} from './itinerary.views';
import { MAX_ITINERARY_DAYS } from './schemas/itinerary.schema';

const NOT_OWNER = 'Not your itinerary, or a password change is required';
const NOT_FOUND = 'Itinerary not found';
const INVALID_ID = 'Invalid itinerary id';

/**
 * The single controller for /api/itineraries (Member 7). Every route needs a
 * login so far. Static routes come before the routes they could be mistaken
 * for: days/reorder before days/:dayId, and later public/search and
 * public/:id before :id.
 */
@ApiTags('Itineraries')
@ApiCookieAuth()
@Controller('itineraries')
export class ItinerariesController {
  constructor(
    private readonly itineraries: ItinerariesService,
    private readonly activities: ActivitiesService,
  ) {}

  @Post()
  @Roles(Role.USER)
  @ApiOperation({
    summary: 'Create an itinerary (ITN-01)',
    description:
      'Title (max 100 characters), one or more countries from the reference data, and a start date. It starts private and with no days.',
  })
  @ApiCreatedResponse({ type: ItineraryDetail })
  @ApiErrors({
    400: 'A field failed validation, or a country is not in the reference data',
    401: NOT_LOGGED_IN,
    403: 'Only registered users (role USER) create itineraries',
    501: NOT_INTEGRATED,
  })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateItineraryDto,
  ): Promise<ItineraryDetail> {
    return this.itineraries.create(user, dto);
  }

  @Get()
  @ApiOperation({
    summary: 'List my itineraries (ITN-03)',
    description: 'Most recently updated first, 10 per page.',
  })
  @ApiOkResponse({ type: ItineraryListPage })
  @ApiErrors({ 400: 'Invalid page', 401: NOT_LOGGED_IN })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListItinerariesQueryDto,
  ): Promise<Page<ItineraryListItem>> {
    return this.itineraries.listOwn(user.id, query.page);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'View one of my itineraries in full (ITN-03)',
    description:
      'Days are numbered in order, and each date is the start date plus (day number - 1).',
  })
  @ApiParam({ name: 'id', description: 'Itinerary id' })
  @ApiOkResponse({ type: ItineraryDetail })
  @ApiErrors({
    400: INVALID_ID,
    401: NOT_LOGGED_IN,
    403: NOT_OWNER,
    404: NOT_FOUND,
  })
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<ItineraryDetail> {
    return this.itineraries.getOwned(user, id);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Edit an itinerary or set its visibility (ITN-01, ITN-20)',
    description:
      'Send only the fields to change. A new start date moves every day. PRIVATE removes it from public search at once.',
  })
  @ApiParam({ name: 'id', description: 'Itinerary id' })
  @ApiOkResponse({ type: ItineraryDetail })
  @ApiErrors({
    400: 'Invalid id, a field failed validation, or a country is not in the reference data',
    401: NOT_LOGGED_IN,
    403: NOT_OWNER,
    404: NOT_FOUND,
    501: NOT_INTEGRATED,
  })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() dto: UpdateItineraryDto,
  ): Promise<ItineraryDetail> {
    return this.itineraries.update(user, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Delete an itinerary after confirmation (ITN-01)',
    description:
      'Requires the body { "confirm": true }. It leaves public search, and clones other users made are not affected.',
  })
  @ApiParam({ name: 'id', description: 'Itinerary id' })
  @ApiNoContentResponse({ description: 'Itinerary deleted' })
  @ApiErrors({
    400: 'Invalid id, or confirm is not true',
    401: NOT_LOGGED_IN,
    403: NOT_OWNER,
    404: NOT_FOUND,
  })
  async remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() _confirmation: ConfirmDeleteDto,
  ): Promise<void> {
    await this.itineraries.remove(user, id);
  }

  // ---------------------------------------------------------------------------
  // Days (ITN-05, ITN-07, ITN-08, ITN-09). Each returns the whole itinerary,
  // so the client sees the new numbers, dates and city groups at once.
  // ---------------------------------------------------------------------------

  @Post(':id/days')
  @ApiOperation({
    summary: 'Add a day at the end (ITN-05)',
    description: `The day needs a city from the reference data. At most ${MAX_ITINERARY_DAYS} days. Use reorder to move it.`,
  })
  @ApiParam({ name: 'id', description: 'Itinerary id' })
  @ApiCreatedResponse({ type: ItineraryDetail })
  @ApiErrors({
    400: `Invalid id, a field failed validation, the city is not in the reference data, or the itinerary already has ${MAX_ITINERARY_DAYS} days`,
    401: NOT_LOGGED_IN,
    403: NOT_OWNER,
    404: NOT_FOUND,
    501: NOT_INTEGRATED,
  })
  addDay(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() dto: CreateDayDto,
  ): Promise<ItineraryDetail> {
    return this.itineraries.addDay(user, id, dto);
  }

  // Declared before ':id/days/:dayId' so "reorder" is not taken as a day id.
  @Patch(':id/days/reorder')
  @ApiOperation({
    summary: 'Move a day to a new position (ITN-08)',
    description:
      'Days are renumbered, and their dates and city groups recalculated.',
  })
  @ApiParam({ name: 'id', description: 'Itinerary id' })
  @ApiOkResponse({ type: ItineraryDetail })
  @ApiErrors({
    400: 'Invalid id, or the position is not between 1 and the number of days',
    401: NOT_LOGGED_IN,
    403: NOT_OWNER,
    404: 'Itinerary or day not found',
  })
  reorderDay(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() dto: ReorderDayDto,
  ): Promise<ItineraryDetail> {
    return this.itineraries.reorderDay(user, id, dto);
  }

  @Patch(':id/days/:dayId')
  @ApiOperation({ summary: "Edit a day's city or notes (ITN-05)" })
  @ApiParam({ name: 'id', description: 'Itinerary id' })
  @ApiParam({ name: 'dayId', description: 'Day id' })
  @ApiOkResponse({ type: ItineraryDetail })
  @ApiErrors({
    400: 'Invalid id, a field failed validation, or the city is not in the reference data',
    401: NOT_LOGGED_IN,
    403: NOT_OWNER,
    404: 'Itinerary or day not found',
    501: NOT_INTEGRATED,
  })
  updateDay(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Param('dayId', ParseObjectIdStringPipe) dayId: string,
    @Body() dto: UpdateDayDto,
  ): Promise<ItineraryDetail> {
    return this.itineraries.updateDay(user, id, dayId, dto);
  }

  @Delete(':id/days/:dayId')
  @ApiOperation({
    summary: 'Delete a day after confirmation (ITN-07)',
    description:
      'Requires the body { "confirm": true }. The remaining days are renumbered, and their dates and city groups recalculated.',
  })
  @ApiParam({ name: 'id', description: 'Itinerary id' })
  @ApiParam({ name: 'dayId', description: 'Day id' })
  @ApiOkResponse({ type: ItineraryDetail })
  @ApiErrors({
    400: 'Invalid id, or confirm is not true',
    401: NOT_LOGGED_IN,
    403: NOT_OWNER,
    404: 'Itinerary or day not found',
  })
  deleteDay(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Param('dayId', ParseObjectIdStringPipe) dayId: string,
    @Body() _confirmation: ConfirmDeleteDto,
  ): Promise<ItineraryDetail> {
    return this.itineraries.deleteDay(user, id, dayId);
  }

  // ---------------------------------------------------------------------------
  // Activities (ITN-10). Editing and deleting are in ActivitiesController,
  // under /api/activities/:id, as the specification lays the routes out.
  // ---------------------------------------------------------------------------

  @Post(':id/days/:dayId/activities')
  @ApiOperation({
    summary: 'Add an activity to a day (ITN-10)',
    description:
      'Name and description, with an optional time (HH:mm) and an optional cost in a supported currency. It then appears under its day in the itinerary detail.',
  })
  @ApiParam({ name: 'id', description: 'Itinerary id' })
  @ApiParam({ name: 'dayId', description: 'Day id' })
  @ApiCreatedResponse({ type: ActivityView })
  @ApiErrors({
    400: 'Invalid id, a field failed validation, or the currency is not supported',
    401: NOT_LOGGED_IN,
    403: NOT_OWNER,
    404: 'Itinerary or day not found',
  })
  addActivity(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Param('dayId', ParseObjectIdStringPipe) dayId: string,
    @Body() dto: CreateActivityDto,
  ): Promise<ActivityView> {
    return this.activities.create(user, id, dayId, dto);
  }
}
