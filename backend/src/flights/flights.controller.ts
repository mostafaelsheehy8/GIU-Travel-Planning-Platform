import { Body, Controller, Param, Patch, Post } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser, Roles } from '../auth/decorators';
import { ApiErrors, NOT_LOGGED_IN } from '../common/api-errors';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';
import { Role } from '../users/user.enums';
import { FlightResponseDto, toFlightResponse } from './dto/flight-response.dto';
import { CabinDto, CreateFlightDto, UpdateCabinDto } from './dto/flight.dto';
import { FlightsService } from './flights.service';

const NOT_AIRLINE_MODERATOR =
  'Not an airline moderator, or a password change is required';
const NOT_OWN_FLIGHT =
  "Not an airline moderator, not this flight's airline, or a password change is required";

/**
 * Flight management (FLT-03, FLT-04, GEN-06). Static routes such as /search
 * must be declared above the :id routes when they are added.
 */
@ApiTags('Flights')
@Controller('flights')
export class FlightsController {
  constructor(private readonly flights: FlightsService) {}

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
      'Seats cannot go below those already booked or held. A price change does not affect existing bookings.',
  })
  @ApiOkResponse({ type: FlightResponseDto })
  @ApiErrors({
    400: 'A field failed validation, no field sent, an invalid id, or the flight is not Scheduled or has departed',
    401: NOT_LOGGED_IN,
    403: NOT_OWN_FLIGHT,
    404: 'Flight or cabin not found',
    409: 'totalSeats would go below the seats booked or held',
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
