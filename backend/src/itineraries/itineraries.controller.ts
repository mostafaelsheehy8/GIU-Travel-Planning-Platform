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
  StreamableFile,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
  OptionalAuth,
  Roles,
} from '../auth/decorators';
import { ApiErrors, NOT_LOGGED_IN } from '../common/api-errors';
import { Page } from '../common/pagination';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';
import { Role } from '../users/user.enums';
import { ActivitiesService } from './activities.service';
import { ActivityView } from './activity.views';
import {
  BudgetEntryView,
  BudgetSummaryView,
  TransportCostView,
} from './budget.views';
import { BudgetsService } from './budgets.service';
import { CreateActivityDto } from './dto/activity.dto';
import {
  BudgetSummaryQueryDto,
  CreateBudgetEntryDto,
  CreateTransportCostDto,
} from './dto/budget.dto';
import { CreateDayDto, ReorderDayDto, UpdateDayDto } from './dto/day.dto';
import {
  ConfirmDeleteDto,
  CreateItineraryDto,
  ListItinerariesQueryDto,
  UpdateItineraryDto,
} from './dto/itinerary.dto';
import {
  SearchPublicItinerariesDto,
  ViewPublicItineraryQueryDto,
} from './dto/public.dto';
import {
  ItineraryFlightsQueryDto,
  ItineraryHotelsQueryDto,
} from './dto/lookups.dto';
import { ItinerariesService } from './itineraries.service';
import { LAST_SUPPORTED_DATE } from './itinerary-dates';
import { ItineraryLookupsService } from './itinerary-lookups.service';
import { ItineraryPdfService } from './itinerary-pdf.service';
import { BookingLinkView } from './booking-link.views';
import { BookingLinksService } from './booking-links.service';
import { LinkBookingDto } from './dto/booking-link.dto';
import { ItineraryFlightsView, ItineraryHotelsView } from './lookups.views';
import {
  ItineraryDetail,
  ItineraryListItem,
  ItineraryListPage,
  PublicItinerariesPage,
  PublicItineraryDetail,
  PublicItinerarySummary,
} from './itinerary.views';
import { PublicItinerariesService } from './public-itineraries.service';
import { MAX_ITINERARY_DAYS } from './schemas/itinerary.schema';

const NOT_OWNER = 'Not your itinerary, or a password change is required';
const NOT_FOUND = 'Itinerary not found';
const INVALID_ID = 'Invalid itinerary id';
const DAYS_CHANGED =
  'The days were changed by another request at the same time; reload the itinerary and try again';

/**
 * The single controller for /api/itineraries (Member 7). Every route needs a
 * login except the two public ones (ITN-21), which are open to guests. Static
 * routes come before the routes they could be mistaken for: public/search
 * before public/:id, both before :id, and days/reorder before days/:dayId.
 */
@ApiTags('Itineraries')
@ApiCookieAuth()
@Controller('itineraries')
export class ItinerariesController {
  constructor(
    private readonly itineraries: ItinerariesService,
    private readonly activities: ActivitiesService,
    private readonly budgets: BudgetsService,
    private readonly publicItineraries: PublicItinerariesService,
    private readonly lookups: ItineraryLookupsService,
    private readonly pdfs: ItineraryPdfService,
    private readonly bookingLinks: BookingLinksService,
  ) {}

  // ---------------------------------------------------------------------------
  // Public itineraries (ITN-20, ITN-21). Open to guests and to every role.
  // ---------------------------------------------------------------------------

  @Get('public/search')
  @OptionalAuth()
  @ApiOperation({
    summary: 'Search public itineraries (ITN-21)',
    description:
      'Open to guests. Lists itineraries that are public, not hidden by an admin, and whose author’s account is not deactivated; most recently updated first, 10 per page. Every filter given must match. A private itinerary never appears, and setting one private removes it at once (ITN-20).',
  })
  @ApiOkResponse({ type: PublicItinerariesPage })
  @ApiErrors({
    400: 'A query parameter failed validation, or minDays is greater than maxDays',
  })
  searchPublic(
    @Query() query: SearchPublicItinerariesDto,
  ): Promise<Page<PublicItinerarySummary>> {
    return this.publicItineraries.search(query);
  }

  @Get('public/:id')
  @OptionalAuth()
  @ApiOperation({
    summary: 'View a public itinerary, read-only (ITN-21)',
    description:
      'Open to guests. Shows the author, the days with their activities, and the budget: each day’s entries and transport costs, and the totals per currency and converted to the display currency (?currency=, else your preferred currency, else USD). If no exchange rates are available the converted totals are null. An itinerary an admin has hidden can be opened only by its author and by admins.',
  })
  @ApiParam({ name: 'id', description: 'Itinerary id' })
  @ApiOkResponse({ type: PublicItineraryDetail })
  @ApiErrors({
    400: 'Invalid id, or ?currency= is not a supported currency',
    404: 'No such itinerary, or it is private, hidden, or its author’s account is deactivated',
  })
  viewPublic(
    @CurrentUser() reader: AuthenticatedUser | undefined,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Query() query: ViewPublicItineraryQueryDto,
  ): Promise<PublicItineraryDetail> {
    return this.publicItineraries.view(reader, id, query.currency);
  }

  @Post(':id/clone')
  @Roles(Role.USER)
  @ApiOperation({
    summary: 'Clone a public itinerary into my own (ITN-21)',
    description:
      'Copies the title, countries, start date, days, activities (with their images), budget entries and transport costs. The clone is private, belongs to you, credits the original author in `clonedFrom`, and is independent of the original: changing or deleting either one never affects the other.',
  })
  @ApiParam({ name: 'id', description: 'The public itinerary to clone' })
  @ApiCreatedResponse({ type: ItineraryDetail })
  @ApiErrors({
    400: INVALID_ID,
    401: NOT_LOGGED_IN,
    403: 'Only registered users (role USER) clone itineraries',
    404: 'No such itinerary, or it is not visible to the public',
  })
  clone(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<ItineraryDetail> {
    return this.publicItineraries.clone(user, id);
  }

  // ---------------------------------------------------------------------------
  // My itineraries (ITN-01, ITN-03, ITN-20)
  // ---------------------------------------------------------------------------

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
    400: `Invalid id, a field failed validation, a country is not in the reference data, or the new startDate would put the last day after ${LAST_SUPPORTED_DATE}`,
    401: NOT_LOGGED_IN,
    403: NOT_OWNER,
    404: NOT_FOUND,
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
    400: `Invalid id, a field failed validation, the city is not in the reference data, the itinerary already has ${MAX_ITINERARY_DAYS} days, or the new day would fall after ${LAST_SUPPORTED_DATE}`,
    401: NOT_LOGGED_IN,
    403: NOT_OWNER,
    404: NOT_FOUND,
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
    409: DAYS_CHANGED,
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
    409: DAYS_CHANGED,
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

  // ---------------------------------------------------------------------------
  // Budgets (ITN-14, ITN-16, ITN-09). Editing and deleting are in
  // BudgetsController (/api/budgets/:id) and TransportCostsController
  // (/api/transport-costs/:id), as the specification lays the routes out.
  // ---------------------------------------------------------------------------

  @Post(':id/days/:dayId/budgets')
  @ApiOperation({
    summary: 'Add a budget entry to a day (ITN-14)',
    description:
      'A category (food, accommodation, in_city_transport or activities), an amount of 0 or more, and a supported currency. A day may have several entries in the same category.',
  })
  @ApiParam({ name: 'id', description: 'Itinerary id' })
  @ApiParam({ name: 'dayId', description: 'Day id' })
  @ApiCreatedResponse({ type: BudgetEntryView })
  @ApiErrors({
    400: 'Invalid id, a field failed validation, or the currency is not supported',
    401: NOT_LOGGED_IN,
    403: NOT_OWNER,
    404: 'Itinerary or day not found',
  })
  addBudgetEntry(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Param('dayId', ParseObjectIdStringPipe) dayId: string,
    @Body() dto: CreateBudgetEntryDto,
  ): Promise<BudgetEntryView> {
    return this.budgets.createEntry(user, id, dayId, dto);
  }

  @Post(':id/transport-costs')
  @ApiOperation({
    summary: 'Add an intercity transport cost (ITN-16)',
    description:
      'Mode, from-city, to-city, amount, currency and the day it is counted on. The two cities must be different reference cities; they need not be cities of the itinerary’s days.',
  })
  @ApiParam({ name: 'id', description: 'Itinerary id' })
  @ApiCreatedResponse({ type: TransportCostView })
  @ApiErrors({
    400: 'Invalid id, a field failed validation, the day is not in this itinerary, a city is not in the reference data, the two cities are the same, or the currency is not supported',
    401: NOT_LOGGED_IN,
    403: NOT_OWNER,
    404: NOT_FOUND,
  })
  addTransportCost(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() dto: CreateTransportCostDto,
  ): Promise<TransportCostView> {
    return this.budgets.createTransportCost(user, id, dto);
  }

  @Get(':id/budget-summary')
  @ApiOperation({
    summary:
      'Budget totals by category, by day and by city group, converted to one currency (ITN-14, ITN-09, ITN-18)',
    description:
      'Totals include budget entries, activity costs (under activities) and transport costs (as intercityTransport). Each `totals` list has one line per currency, as entered. Each `converted` block is the same total in the display currency: ?currency= if given, else your preferred currency, else USD. Exchange rates are fetched from FXRatesAPI once a day and cached; `converted.rateDate` shows which day’s rates were used. If the API is unavailable, the last cached rates are used.',
  })
  @ApiParam({ name: 'id', description: 'Itinerary id' })
  @ApiOkResponse({ type: BudgetSummaryView })
  @ApiErrors({
    400: 'Invalid id, or ?currency= is not a supported currency',
    401: NOT_LOGGED_IN,
    403: NOT_OWNER,
    404: NOT_FOUND,
    503: 'A conversion is needed, the exchange-rate API is unavailable and no rates are cached',
  })
  budgetSummary(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Query() query: BudgetSummaryQueryDto,
  ): Promise<BudgetSummaryView> {
    return this.budgets.summary(user, id, query.currency);
  }

  // ---------------------------------------------------------------------------
  // Flight and hotel lookups from the itinerary (ITN-25, ITN-26). They only
  // search; booking is done through Members 3 and 5's routes.
  // ---------------------------------------------------------------------------

  @Get(':id/flights')
  @ApiOperation({
    summary: 'Search flights to the city of the itinerary’s first day (ITN-26)',
    description:
      'One-way or round trip, from the origin airport you choose to any airport in the city of day 1, reusing the flight search (FLT-11, FLT-12). The outbound date defaults to the itinerary’s start date and the return date to its last day’s date. `search` shows the destination airports and the dates used; `outbound` and `return` are the flight search results as they are. A city with no airport, a past date, or no matching flight gives an empty list.',
  })
  @ApiParam({ name: 'id', description: 'Itinerary id' })
  @ApiOkResponse({ type: ItineraryFlightsView })
  @ApiErrors({
    400: 'Invalid id, a query parameter failed validation, the origin is not an airport in the list, the itinerary has no days, a return date was sent for a one-way trip or is before the outbound date, or infants outnumber adults',
    401: NOT_LOGGED_IN,
    403: NOT_OWNER,
    404: NOT_FOUND,
  })
  flights(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Query() query: ItineraryFlightsQueryDto,
  ): Promise<ItineraryFlightsView> {
    return this.lookups.flights(user, id, query);
  }

  @Get(':id/hotels')
  @ApiOperation({
    summary: 'Search hotels for one city group of the itinerary (ITN-25)',
    description:
      'Pick a city group by its number (1 is the first run of consecutive days in one city; see ITN-09). The stay is worked out from the group: check-in is its first day’s date and check-out the day after its last day. The hotel search (HTL-11) is reused as it is, with its default order (cheapest first). `search` shows the group and the dates used; `data` and the page fields are the hotel search page as it is.',
  })
  @ApiParam({ name: 'id', description: 'Itinerary id' })
  @ApiOkResponse({ type: ItineraryHotelsView })
  @ApiErrors({
    400: 'Invalid id, a query parameter failed validation, the itinerary has no days, there is no city group with that number, or the group starts before today',
    401: NOT_LOGGED_IN,
    403: NOT_OWNER,
    404: NOT_FOUND,
  })
  hotels(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Query() query: ItineraryHotelsQueryDto,
  ): Promise<ItineraryHotelsView> {
    return this.lookups.hotels(user, id, query);
  }

  // ---------------------------------------------------------------------------
  // Linked bookings (ITN-27, Bonus)
  // ---------------------------------------------------------------------------

  @Post(':id/bookings')
  @ApiOperation({
    summary:
      'Link a booked flight or hotel stay to its itinerary day (ITN-27, Bonus)',
    description:
      'Send one of your own Confirmed or Completed bookings. A hotel stay is linked to the day dated its check-in; a flight trip to the day dated its outbound departure (the airport’s local date), and either leg of a round trip links the whole trip once. It then counts in the budget at what was paid: a hotel stay under accommodation, a flight trip under intercityTransport. The booking is read again every time, so if it is cancelled later it stays listed but stops counting.',
  })
  @ApiParam({ name: 'id', description: 'Itinerary id' })
  @ApiCreatedResponse({ type: BookingLinkView })
  @ApiErrors({
    400: 'Invalid id, a field failed validation, or the itinerary has no day on the date the booking starts',
    401: NOT_LOGGED_IN,
    403: NOT_OWNER,
    404: 'Itinerary not found, or no such booking of yours',
    409: 'The booking is not Confirmed or Completed, or it is already linked to this itinerary',
  })
  linkBooking(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() dto: LinkBookingDto,
  ): Promise<BookingLinkView> {
    return this.bookingLinks.link(user, id, dto);
  }

  @Get(':id/bookings')
  @ApiOperation({
    summary: 'List the bookings linked to the itinerary (ITN-27, Bonus)',
    description:
      'In day order, each read again from the booking: its status, whether it counts in the budget, and its details. A round trip also gives the day of its return flight, if the itinerary has one.',
  })
  @ApiParam({ name: 'id', description: 'Itinerary id' })
  @ApiOkResponse({ type: [BookingLinkView] })
  @ApiErrors({
    400: INVALID_ID,
    401: NOT_LOGGED_IN,
    403: NOT_OWNER,
    404: NOT_FOUND,
  })
  listBookings(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<BookingLinkView[]> {
    return this.bookingLinks.list(user, id);
  }

  @Delete(':id/bookings/:linkId')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Unlink a booking from the itinerary (ITN-27, Bonus)',
    description:
      'Removes only the link; the booking itself is not changed or cancelled.',
  })
  @ApiParam({ name: 'id', description: 'Itinerary id' })
  @ApiParam({ name: 'linkId', description: 'The link id from the list' })
  @ApiNoContentResponse({ description: 'Unlinked' })
  @ApiErrors({
    400: 'Invalid itinerary or link id',
    401: NOT_LOGGED_IN,
    403: NOT_OWNER,
    404: 'Itinerary or linked booking not found',
  })
  unlinkBooking(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Param('linkId', ParseObjectIdStringPipe) linkId: string,
  ): Promise<void> {
    return this.bookingLinks.unlink(user, id, linkId);
  }

  // ---------------------------------------------------------------------------
  // Export (ITN-28, Bonus)
  // ---------------------------------------------------------------------------

  @Get(':id/pdf')
  @ApiOperation({
    summary: 'Download an itinerary as a PDF (ITN-28, Bonus)',
    description:
      'The days with their activities and costs, the city groups, and the budget totals as entered and converted to the display currency (?currency=, else your preferred currency, else USD). Activity images are not included. If no exchange rates are available, the PDF still has the totals as entered. Text in scripts the font does not cover, such as Arabic, is shown as "?".',
  })
  @ApiParam({ name: 'id', description: 'Itinerary id' })
  @ApiProduces('application/pdf')
  @ApiOkResponse({
    description:
      'The PDF, as an attachment named after the itinerary title (for example five-days-in-egypt.pdf)',
    schema: { type: 'string', format: 'binary' },
  })
  @ApiErrors({
    400: 'Invalid id, or ?currency= is not a supported currency',
    401: NOT_LOGGED_IN,
    403: NOT_OWNER,
    404: NOT_FOUND,
  })
  async pdf(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Query() query: BudgetSummaryQueryDto,
  ): Promise<StreamableFile> {
    const { fileName, pdf } = await this.pdfs.export(user, id, query.currency);
    return new StreamableFile(pdf, {
      type: 'application/pdf',
      disposition: `attachment; filename="${fileName}"`,
    });
  }
}
