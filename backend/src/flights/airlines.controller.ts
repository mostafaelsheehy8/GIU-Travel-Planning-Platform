import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiBody,
  ApiConsumes,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
  Public,
  Roles,
} from '../auth/decorators';
import { ApiErrors, NOT_ADMIN, NOT_LOGGED_IN } from '../common/api-errors';
import { Page } from '../common/pagination';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';
import {
  IMAGE_UPLOAD_ERRORS,
  ImageUploadInterceptor,
} from '../uploads/image-upload';
import type { UploadedImageFile } from '../uploads/uploads.constants';
import { Role } from '../users/user.enums';
import { AirlinesService } from './airlines.service';
import {
  AirlineFlightsPageDto,
  ListAirlineFlightsQueryDto,
} from './dto/airline-flights.dto';
import { FlightResponseDto } from './dto/flight-response.dto';
import { FlightsService } from './flights.service';
import {
  AirlineResponseDto,
  toAirlineResponse,
} from './dto/airline-response.dto';
import {
  BaggagePolicyDto,
  CancellationPolicyDto,
  CreateAirlineDto,
  UpdateAirlineDto,
  UpdateAirlineFormDto,
} from './dto/airline.dto';

const NOT_OWN_AIRLINE =
  'Not an airline moderator, not assigned to this airline, or a password change is required';

@ApiTags('Airlines')
@Controller('airlines')
export class AirlinesController {
  constructor(
    private readonly airlines: AirlinesService,
    private readonly flights: FlightsService,
  ) {}

  @Post()
  @Roles(Role.ADMIN)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Create an airline profile (FLT-01)' })
  @ApiCreatedResponse({ type: AirlineResponseDto })
  @ApiErrors({
    400: 'A field failed validation',
    401: NOT_LOGGED_IN,
    403: NOT_ADMIN,
    409: 'Airline code is already in use',
  })
  async create(@Body() dto: CreateAirlineDto): Promise<AirlineResponseDto> {
    return toAirlineResponse(await this.airlines.create(dto));
  }

  @Get(':id')
  @Public()
  @ApiOperation({
    summary: 'Get an airline profile and its policies (FLT-01, FLT-17)',
    description:
      'Open to guests. A deactivated airline is still returned, with isActive false.',
  })
  @ApiOkResponse({ type: AirlineResponseDto })
  @ApiErrors({ 400: 'Invalid id', 404: 'Airline not found' })
  async findOne(
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<AirlineResponseDto> {
    return toAirlineResponse(await this.airlines.getById(id));
  }

  @Get(':id/flights')
  @Roles(Role.AIRLINE_MODERATOR)
  @ApiCookieAuth()
  @ApiParam({ name: 'id', description: 'Airline id' })
  @ApiOperation({
    summary: "List own airline's flights (FLT-03, FLT-05, FLT-06, FLT-30)",
    description: [
      "For the airline's own moderator: every flight of the airline in any status, or only `status`, newest departure first, 10 per page (GEN-05). Every time is { utc, local, timeZone }, like the other flight routes.",
      'The status is the stored one: a flight whose departure has just passed stays Scheduled until the status job marks it Departed (every minute).',
      "Ownership is checked first, as on the other airline routes: another airline's id is 403, and 404 means the moderator's own airline no longer exists. A deactivated airline's moderator can still list.",
    ].join('\n\n'),
  })
  @ApiOkResponse({ type: AirlineFlightsPageDto })
  @ApiErrors({
    400: 'Invalid id, page or status, or an unknown query field',
    401: NOT_LOGGED_IN,
    403: NOT_OWN_AIRLINE,
    404: "The moderator's airline no longer exists",
  })
  listFlights(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Query() query: ListAirlineFlightsQueryDto,
  ): Promise<Page<FlightResponseDto>> {
    return this.flights.listForAirline(user, id, query);
  }

  @Patch(':id')
  @Roles(Role.AIRLINE_MODERATOR)
  @ApiCookieAuth()
  // Member 6's interceptor (GEN-08), not @ImageUpload: the logo is optional
  // and this route also takes name and code (uploads contract).
  @UseInterceptors(ImageUploadInterceptor('airline-logo'))
  @ApiConsumes('multipart/form-data', 'application/json')
  @ApiBody({ type: UpdateAirlineFormDto })
  @ApiOperation({
    summary: "Edit own airline's name, code and logo (FLT-01, GEN-08)",
    description:
      'Send the logo as a multipart file field named "logo" (JPG or PNG, up to 5 MB, one file). A new logo replaces the old one, and the old file is deleted. The response returns its URL as logoUrl.',
  })
  @ApiOkResponse({ type: AirlineResponseDto })
  @ApiErrors({
    400: 'A field failed validation, or more than one logo was sent',
    401: NOT_LOGGED_IN,
    403: NOT_OWN_AIRLINE,
    404: 'Airline not found',
    409: 'Airline code is already in use',
    413: IMAGE_UPLOAD_ERRORS[413],
    415: IMAGE_UPLOAD_ERRORS[415],
  })
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() dto: UpdateAirlineDto,
    @UploadedFiles() files?: UploadedImageFile[],
  ): Promise<AirlineResponseDto> {
    return toAirlineResponse(await this.airlines.update(user, id, dto, files));
  }

  @Put(':id/baggage-policy')
  @Roles(Role.AIRLINE_MODERATOR)
  @ApiCookieAuth()
  @ApiOperation({
    summary: "Set own airline's extra-baggage policy (FLT-04, FLT-08)",
    description:
      "Each extra bag has the cabin's maxBagWeightKg as its weight limit.",
  })
  @ApiOkResponse({ type: AirlineResponseDto })
  @ApiErrors({
    400: 'Price not a whole number above 0, or maximum below 0',
    401: NOT_LOGGED_IN,
    403: NOT_OWN_AIRLINE,
    404: 'Airline not found',
  })
  async setBaggagePolicy(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() dto: BaggagePolicyDto,
  ): Promise<AirlineResponseDto> {
    return toAirlineResponse(
      await this.airlines.setBaggagePolicy(user, id, dto),
    );
  }

  @Put(':id/cancellation-policy')
  @Roles(Role.AIRLINE_MODERATOR)
  @ApiCookieAuth()
  @ApiOperation({
    summary: "Replace own airline's cancellation tiers (FLT-09)",
    description:
      'The refund uses the tier with the highest threshold not above the days remaining; otherwise 0%. An empty list is allowed.',
  })
  @ApiOkResponse({ type: AirlineResponseDto })
  @ApiErrors({
    400: 'Duplicate threshold, days not a whole number from 0, or refund outside 0-100',
    401: NOT_LOGGED_IN,
    403: NOT_OWN_AIRLINE,
    404: 'Airline not found',
  })
  async setCancellationPolicy(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() dto: CancellationPolicyDto,
  ): Promise<AirlineResponseDto> {
    return toAirlineResponse(
      await this.airlines.setCancellationPolicy(user, id, dto),
    );
  }
}
