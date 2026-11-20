import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiProduces,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
  Public,
  Roles,
} from '../auth/decorators';
import { ApiErrors, NOT_LOGGED_IN } from '../common/api-errors';
import { PageQueryDto } from '../common/pagination';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';
import { Role } from '../users/user.enums';
import { FlightBookingsResponseDto } from './dto/flight-bookings-view.dto';
import {
  FlightDetailsResponseDto,
  FlightSearchResponseDto,
} from './dto/flight-search-response.dto';
import {
  CancelFlightResponseDto,
  FlightResponseDto,
  toCancelFlightResponse,
  toFlightResponse,
} from './dto/flight-response.dto';
import {
  CabinDto,
  CancelFlightDto,
  CreateFlightDto,
  UpdateCabinDto,
  UpdateFlightDto,
} from './dto/flight.dto';
import { SearchFlightsDto } from './dto/search-flights.dto';
import { SeatMapResponseDto } from './dto/seat-map-response.dto';
import { FlightSeatsService } from './flight-seats.service';
import { BOOKINGS, BookingsPort } from './flights.ports';
import { FlightsService } from './flights.service';

const NOT_AIRLINE_MODERATOR =
  'Not an airline moderator, or a password change is required';
const NOT_OWN_FLIGHT =
  "Not an airline moderator, not this flight's airline, or a password change is required";

/**
 * Flight management, search and details (FLT-03, FLT-04, FLT-05, FLT-11,
 * FLT-12(c), FLT-15, FLT-17, GEN-06). Static routes such as /search are declared above
 * the :id routes, so "search" is never read as an id.
 */
@ApiTags('Flights')
@Controller('flights')
export class FlightsController {
  constructor(
    private readonly flights: FlightsService,
    @Inject(BOOKINGS) private readonly bookings: BookingsPort,
    private readonly seats: FlightSeatsService,
  ) {}

  @Get('search')
  @Public()
  @ApiOperation({
    summary: 'Search flights, one-way or round trip (FLT-11, FLT-12, FLT-15)',
    description: [
      'Open to guests. Lists Scheduled flights of active airlines that have not departed, from `from` to `to` on `date` (the local date at the departure airport).',
      'A cabin is listed when it has enough seats for the passengers (adults + children; infants take no seat) and matches `cabinClass` and the inclusive `minPrice`/`maxPrice` (USD cents). A flight with no matching cabin is left out.',
      'Sort by `price` (cheapest matching cabin), `duration` or `departure` (default), ascending by default. 10 per page; `page` applies to both legs.',
      'With `returnDate`, `return` holds the flights from `to` back to `from` on that date. A past date or no match gives `data: []`.',
    ].join('\n\n'),
  })
  @ApiOkResponse({ type: FlightSearchResponseDto })
  @ApiErrors({
    400: 'A field failed validation (e.g. bad date, adults < 1, infants > adults, unknown field), an airport is not in the list, or minPrice is greater than maxPrice',
  })
  search(@Query() dto: SearchFlightsDto): Promise<FlightSearchResponseDto> {
    const seatsNeeded = this.bookings.seatsNeeded({
      adults: dto.adults,
      children: dto.children,
      infants: dto.infants,
    });
    return this.flights.searchFlights(dto, seatsNeeded);
  }

  @Get(':id')
  @Public()
  @ApiParam({ name: 'id', description: 'Flight id' })
  @ApiOperation({
    summary: 'Flight details (FLT-17)',
    description:
      "Open to guests. The airline (with isActive and logoUrl), flight number, airports, local times, duration, every cabin with its price, seats remaining and baggage allowance, the airline's extra-bag policy and cancellation tiers. Cancelled and Departed flights are shown with their status. A deactivated airline's flight is shown with airline.isActive false and cannot be booked.",
  })
  @ApiOkResponse({ type: FlightDetailsResponseDto })
  @ApiErrors({ 400: 'Invalid id', 404: 'Flight not found' })
  findOne(
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<FlightDetailsResponseDto> {
    return this.flights.findDetails(id);
  }

  @Get(':id/seats')
  @Public()
  @ApiParam({ name: 'id', description: 'Flight id' })
  @ApiQuery({
    name: 'cabinId',
    required: true,
    description: 'The cabin whose seats to show',
  })
  @ApiOperation({
    summary: 'Seat map of one cabin (FLT-28, bonus)',
    description: [
      'Open to guests. Every seat of the cabin, row by row, as free, held (a booking awaiting payment) or booked. Rows start at 1 in each cabin; Economy and Premium Economy have seats A-F, Business and First A-D. Who holds a seat is never shown.',
      'Shown in any flight status, like the flight details; a cancelled flight has no taken seats.',
      'Choosing a seat is part of a booking (`PATCH /api/flight-bookings/:id/seat`). A free seat does not mean a new booking is possible: `seatsAvailable` in the flight details is the capacity, because passengers without a chosen seat also take capacity.',
    ].join('\n\n'),
  })
  @ApiOkResponse({ type: SeatMapResponseDto })
  @ApiErrors({
    400: 'Invalid flight id, or cabinId missing or invalid',
    404: 'Flight not found, or the cabin is not on this flight',
  })
  seatMap(
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Query('cabinId', ParseObjectIdStringPipe) cabinId: string,
  ): Promise<SeatMapResponseDto> {
    return this.seats.getSeatMap(id, cabinId);
  }

  @Get(':id/bookings')
  @Roles(Role.AIRLINE_MODERATOR)
  @ApiCookieAuth()
  @ApiParam({ name: 'id', description: 'Flight id' })
  @ApiOperation({
    summary: 'Bookings on own flight, with seats per cabin (FLT-29)',
    description: [
      "For the moderator of the flight's airline, in any flight status. `cabins` shows each cabin's total, booked, held and remaining seats.",
      '`data` lists the Confirmed, Completed and Cancelled bookings on this flight, oldest confirmation first, 10 per page: reference, status, cabin class, seats on this flight and passenger names. Pending Payment and Expired bookings never held booked seats and are not shown. A round trip shows only its segment on this flight.',
    ].join('\n\n'),
  })
  @ApiOkResponse({ type: FlightBookingsResponseDto })
  @ApiErrors({
    400: 'Invalid id or page',
    401: NOT_LOGGED_IN,
    403: NOT_OWN_FLIGHT,
    404: 'Flight not found',
  })
  bookingsForFlight(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Query() query: PageQueryDto,
  ): Promise<FlightBookingsResponseDto> {
    return this.flights.bookingsForFlight(user, id, query.page);
  }

  @Get(':id/passengers/export')
  @Roles(Role.AIRLINE_MODERATOR)
  @ApiCookieAuth()
  @ApiParam({ name: 'id', description: 'Flight id' })
  @ApiProduces('text/csv')
  @ApiOperation({
    summary: 'Export the passenger list of own flight as CSV (FLT-29)',
    description:
      'A CSV file download (passengers-<flightNumber>-<localDate>.csv), one row per passenger of the Confirmed and Completed bookings on this flight. Columns: reference, fullName, passengerType (adult, child or infant), cabin, bookingStatus. With no passengers, only the header row is returned.',
  })
  @ApiOkResponse({
    description: 'CSV file',
    schema: {
      type: 'string',
      example:
        'reference,fullName,passengerType,cabin,bookingStatus\r\nFLT-4E5F607200,Sara Ali,adult,ECONOMY,Confirmed\r\n',
    },
  })
  @ApiErrors({
    400: 'Invalid id',
    401: NOT_LOGGED_IN,
    403: NOT_OWN_FLIGHT,
    404: 'Flight not found',
  })
  async exportPassengers(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<StreamableFile> {
    const { filename, csv } = await this.flights.passengerListCsv(user, id);
    return new StreamableFile(Buffer.from(csv, 'utf8'), {
      type: 'text/csv; charset=utf-8',
      disposition: `attachment; filename="${filename}"`,
    });
  }

  @Post()
  @Roles(Role.AIRLINE_MODERATOR)
  @ApiCookieAuth()
  @ApiOperation({
    summary: 'Create a flight for own airline (FLT-03, FLT-04, GEN-06)',
    description:
      "Enter each time as the wall-clock time at its airport, with no offset (e.g. 2026-12-01T10:00). It is stored in UTC using the airport's time zone. A time that happens twice when the clocks go back uses the earlier one. Every time in the response is { utc, local, timeZone }.",
  })
  @ApiCreatedResponse({ type: FlightResponseDto })
  @ApiErrors({
    400: 'A field failed validation, an airport is not in the list, the airports are the same, a local time does not exist (daylight-saving gap), the arrival is not after the departure, or the departure is in the past',
    401: NOT_LOGGED_IN,
    403: NOT_AIRLINE_MODERATOR,
    404: "The moderator's airline no longer exists",
    409: 'The airline already has this flight number on that local departure date, or a cabin class is repeated',
  })
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateFlightDto,
  ): Promise<FlightResponseDto> {
    return toFlightResponse(await this.flights.create(user, dto));
  }

  @Patch(':id')
  @Roles(Role.AIRLINE_MODERATOR)
  @ApiCookieAuth()
  @ApiParam({ name: 'id', description: 'Flight id' })
  @ApiOperation({
    summary: "Change own Scheduled flight's times or airports (FLT-05)",
    description: [
      'Send at least one of departureLocal, arrivalLocal, departureAirport, arrivalAirport. Times are wall-clock times at each airport with no offset; a time not sent keeps its stored local time, so changing only an airport recomputes the UTC time. A time that happens twice when the clocks go back uses the earlier one.',
      'The airports cannot change once the flight has any booking. The flight number must stay unique per airline and local departure date.',
      'When the departure or arrival time changes, passengers with Confirmed bookings get a FLIGHT_SCHEDULE_CHANGED notification with the old and new times in UTC and as local times at each airport, with the airport time zones. If that notification fails, the edit is still saved and 200 is returned.',
      "A deactivated airline's moderator can still edit. Every time in the response is { utc, local, timeZone }.",
    ].join('\n\n'),
  })
  @ApiOkResponse({ type: FlightResponseDto })
  @ApiErrors({
    400: 'A field failed validation, no field sent, an invalid id, the flight is not Scheduled or has departed, an airport is not in the list, the airports are the same, a local time does not exist (daylight-saving gap), the arrival is not after the departure, or the departure is in the past',
    401: NOT_LOGGED_IN,
    403: NOT_OWN_FLIGHT,
    404: 'Flight not found',
    409: 'The airports cannot change because the flight has bookings, the airline already has this flight number on the new local departure date, or the flight was changed by another request',
  })
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() dto: UpdateFlightDto,
  ): Promise<FlightResponseDto> {
    return toFlightResponse(await this.flights.update(user, id, dto));
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @Roles(Role.AIRLINE_MODERATOR)
  @ApiCookieAuth()
  @ApiParam({ name: 'id', description: 'Flight id' })
  @ApiOperation({
    summary: 'Cancel own Scheduled flight (FLT-06)',
    description: [
      'The body must be { "confirm": true }. Only a Scheduled flight that has not departed can be cancelled. It becomes Cancelled and no longer appears in search.',
      'Every Confirmed booking is then cancelled with a full refund, every Pending Payment hold is released, and the passengers get a BOOKING_CANCELLED notification (Member 3). cancelledCount is the number of bookings this call cancelled.',
      'Safe retry: if cancelling the bookings fails, the error is returned and the flight stays Cancelled. Calling again on a Cancelled flight does not change it and only finishes the remaining bookings; nobody is refunded or notified twice.',
      "A deactivated airline's moderator can still cancel.",
    ].join('\n\n'),
  })
  @ApiOkResponse({ type: CancelFlightResponseDto })
  @ApiErrors({
    400: 'confirm is not true, an unknown field, an invalid id, or the flight is Departed or its departure time has passed',
    401: NOT_LOGGED_IN,
    403: NOT_OWN_FLIGHT,
    404: 'Flight not found',
    409: 'The flight was changed by another request',
  })
  async cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    // Validated by the global pipe; the service needs no field from it.
    @Body() _dto: CancelFlightDto,
  ): Promise<CancelFlightResponseDto> {
    const { flight, cancelledCount } = await this.flights.cancel(user, id);
    return toCancelFlightResponse(flight, cancelledCount);
  }

  @Post(':id/cabins')
  @Roles(Role.AIRLINE_MODERATOR)
  @ApiCookieAuth()
  @ApiParam({ name: 'id', description: 'Flight id' })
  @ApiOperation({
    summary: 'Add a cabin class to own Scheduled flight (FLT-04)',
    description:
      'Each class can be used once per flight. A cabin can be added after the flight has bookings.',
  })
  @ApiCreatedResponse({ type: FlightResponseDto })
  @ApiErrors({
    400: 'A field failed validation, an invalid id, or the flight is not Scheduled or has departed',
    401: NOT_LOGGED_IN,
    403: NOT_OWN_FLIGHT,
    404: 'Flight not found',
    409: 'The flight already has this cabin class',
  })
  async addCabin(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() dto: CabinDto,
  ): Promise<FlightResponseDto> {
    return toFlightResponse(await this.flights.addCabin(user, id, dto));
  }

  @Patch(':id/cabins/:cabinId')
  @Roles(Role.AIRLINE_MODERATOR)
  @ApiCookieAuth()
  @ApiParam({ name: 'id', description: 'Flight id' })
  @ApiParam({ name: 'cabinId', description: 'Cabin id' })
  @ApiOperation({
    summary: "Change a cabin's price or seat count (FLT-04, FLT-05)",
    description:
      'Seats cannot go below those already booked or held. A price change does not affect existing bookings. Lowering the seat count removes the last seats of the seat map (FLT-28), so it is refused while a passenger has chosen one of them.',
  })
  @ApiOkResponse({ type: FlightResponseDto })
  @ApiErrors({
    400: 'A field failed validation, no field sent, an invalid id, or the flight is not Scheduled or has departed',
    401: NOT_LOGGED_IN,
    403: NOT_OWN_FLIGHT,
    404: 'Flight or cabin not found',
    409: 'totalSeats would go below the seats booked or held, would remove a seat a passenger has chosen, or the flight was changed by another request',
  })
  async updateCabin(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Param('cabinId', ParseObjectIdStringPipe) cabinId: string,
    @Body() dto: UpdateCabinDto,
  ): Promise<FlightResponseDto> {
    return toFlightResponse(
      await this.flights.updateCabin(user, id, cabinId, dto),
    );
  }
}
