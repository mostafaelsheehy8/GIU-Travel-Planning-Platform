import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Put,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBody,
  ApiConsumes,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
  Public,
  Roles,
} from '../auth/decorators';
import {
  ApiErrors,
  NOT_ADMIN,
  NOT_INTEGRATED,
  NOT_LOGGED_IN,
} from '../common/api-errors';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';
import { Role } from '../users/user.enums';
import { AirlinesService } from './airlines.service';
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
import { UploadedImage } from './flights.ports';

const NOT_OWN_AIRLINE =
  'Not an airline moderator, not assigned to this airline, or a password change is required';

@ApiTags('Airlines')
@Controller('airlines')
export class AirlinesController {
  constructor(private readonly airlines: AirlinesService) {}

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

  @Patch(':id')
  @Roles(Role.AIRLINE_MODERATOR)
  @ApiCookieAuth()
  @UseInterceptors(FileInterceptor('logo'))
  @ApiConsumes('multipart/form-data', 'application/json')
  @ApiBody({ type: UpdateAirlineFormDto })
  @ApiOperation({
    summary: "Edit own airline's name, code and logo (FLT-01, GEN-08)",
    description:
      'Send the logo as a multipart file field named "logo". A new logo replaces the old one.',
  })
  @ApiOkResponse({ type: AirlineResponseDto })
  @ApiErrors({
    400: 'A field failed validation, or the logo is not a JPG or PNG up to 5 MB',
    401: NOT_LOGGED_IN,
    403: NOT_OWN_AIRLINE,
    404: 'Airline not found',
    409: 'Airline code is already in use',
    501: NOT_INTEGRATED,
  })
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() dto: UpdateAirlineDto,
    @UploadedFile() logo?: UploadedImage,
  ): Promise<AirlineResponseDto> {
    return toAirlineResponse(await this.airlines.update(user, id, dto, logo));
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
