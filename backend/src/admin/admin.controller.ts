import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseEnumPipe,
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
import { ApiErrors, NOT_ADMIN, NOT_LOGGED_IN } from '../common/api-errors';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';
import { CurrentUserDto, toCurrentUser } from '../users/dto/current-user.dto';
import { ProviderType, Role } from '../users/user.enums';
import { AdminService } from './admin.service';
import { AdminBookingsPageDto } from './dto/admin-bookings-page.dto';
import {
  ProviderAnalyticsDto,
  ProviderAnalyticsQueryDto,
} from './dto/admin-analytics.dto';
import {
  AccountsPageDto,
  CreateModeratorDto,
  ListAccountsQueryDto,
  ListBookingsQueryDto,
  ListProvidersQueryDto,
  ProvidersPageDto,
  ResetPasswordDto,
} from './dto/admin.dto';

@ApiTags('Administration')
@ApiCookieAuth()
@Roles(Role.ADMIN)
@Controller('admin')
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Post('moderators')
  @ApiOperation({ summary: 'Create a moderator account (ACC-13)' })
  @ApiCreatedResponse({ type: CurrentUserDto })
  @ApiErrors({
    400: 'A field failed validation',
    401: NOT_LOGGED_IN,
    403: NOT_ADMIN,
    404: 'The hotel or airline does not exist',
    409: 'Email is already registered',
  })
  async createModerator(
    @Body() dto: CreateModeratorDto,
  ): Promise<CurrentUserDto> {
    return toCurrentUser(await this.admin.createModerator(dto));
  }

  @Get('accounts')
  @ApiOperation({ summary: 'List, search and filter accounts (ACC-14)' })
  @ApiOkResponse({ type: AccountsPageDto })
  @ApiErrors({
    400: 'Invalid page, role or status',
    401: NOT_LOGGED_IN,
    403: NOT_ADMIN,
  })
  listAccounts(@Query() query: ListAccountsQueryDto): Promise<AccountsPageDto> {
    return this.admin.listAccounts(query);
  }

  @Post('users/:id/reset-password')
  @HttpCode(204)
  @ApiOperation({ summary: 'Set a temporary password (ACC-07a)' })
  @ApiNoContentResponse({ description: 'Temporary password set' })
  @ApiErrors({
    400: 'Invalid id or weak temporary password',
    401: NOT_LOGGED_IN,
    403: 'Not an admin, or the target is an admin account',
    404: 'Account not found',
  })
  resetPassword(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() dto: ResetPasswordDto,
  ): Promise<void> {
    return this.admin.resetPassword(actor.id, id, dto.temporaryPassword);
  }

  @Patch('accounts/:id/suspend')
  @HttpCode(204)
  @ApiOperation({ summary: 'Suspend a user or moderator (ACC-15, ACC-16)' })
  @ApiNoContentResponse({ description: 'Account suspended' })
  @ApiErrors({
    400: 'Invalid id',
    401: NOT_LOGGED_IN,
    403: 'Not an admin, or the target is an admin account',
    404: 'Account not found',
    409: 'Account is not active',
  })
  suspend(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<void> {
    return this.admin.suspend(actor.id, id);
  }

  @Patch('accounts/:id/reactivate')
  @HttpCode(204)
  @ApiOperation({ summary: 'Reactivate a suspended account (ACC-15, ACC-16)' })
  @ApiNoContentResponse({ description: 'Account reactivated' })
  @ApiErrors({
    400: 'Invalid id',
    401: NOT_LOGGED_IN,
    403: 'Not an admin, or the target is an admin account',
    404: 'Account not found',
    409: 'Account is not suspended',
  })
  reactivate(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<void> {
    return this.admin.reactivate(actor.id, id);
  }

  @Get('providers')
  @ApiOperation({
    summary: 'List airlines or hotels, active or not (ACC-13, ACC-15)',
    description:
      'For picking the provider of a new moderator and for activating or deactivating it. Sorted by name, 10 per page. `search` matches part of the name.',
  })
  @ApiOkResponse({ type: ProvidersPageDto })
  @ApiErrors({
    400: 'type missing or invalid, or an invalid status or page',
    401: NOT_LOGGED_IN,
    403: NOT_ADMIN,
  })
  listProviders(
    @Query() query: ListProvidersQueryDto,
  ): Promise<ProvidersPageDto> {
    return this.admin.listProviders(query);
  }

  @Patch('providers/:type/:id/deactivate')
  @HttpCode(204)
  @ApiOperation({ summary: 'Deactivate a hotel or airline (ACC-15)' })
  @ApiParam({ name: 'type', enum: ProviderType })
  @ApiNoContentResponse({ description: 'Provider deactivated' })
  @ApiErrors({
    400: 'Invalid type or id',
    401: NOT_LOGGED_IN,
    403: NOT_ADMIN,
    404: 'The hotel or airline does not exist',
    409: 'Already deactivated',
  })
  deactivateProvider(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('type', new ParseEnumPipe(ProviderType)) type: ProviderType,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<void> {
    return this.admin.setProviderActive(actor.id, type, id, false);
  }

  @Patch('providers/:type/:id/reactivate')
  @HttpCode(204)
  @ApiOperation({ summary: 'Reactivate a hotel or airline (ACC-15)' })
  @ApiParam({ name: 'type', enum: ProviderType })
  @ApiNoContentResponse({ description: 'Provider reactivated' })
  @ApiErrors({
    400: 'Invalid type or id',
    401: NOT_LOGGED_IN,
    403: NOT_ADMIN,
    404: 'The hotel or airline does not exist',
    409: 'Already active',
  })
  reactivateProvider(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('type', new ParseEnumPipe(ProviderType)) type: ProviderType,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<void> {
    return this.admin.setProviderActive(actor.id, type, id, true);
  }

  @Get('bookings')
  @ApiOperation({ summary: 'Read-only list of all bookings (ACC-17)' })
  @ApiOkResponse({ type: AdminBookingsPageDto })
  @ApiErrors({
    400: 'Invalid filter or date range',
    401: NOT_LOGGED_IN,
    403: NOT_ADMIN,
  })
  listBookings(
    @Query() query: ListBookingsQueryDto,
  ): Promise<AdminBookingsPageDto> {
    return this.admin.listBookings(query);
  }

  @Get('analytics/providers')
  @ApiOperation({
    summary: 'Bookings and revenue per provider over a period (BON-01, bonus)',
    description: [
      'For each airline and hotel with bookings in the period: the number of Confirmed, Completed and Cancelled bookings, and the revenue (Confirmed + Completed, in cents of USD), with totals for the whole period. Pending Payment and Expired bookings were never paid and are not counted.',
      'The period is by booking start date (departure or check-in), like the ACC-17 bookings list; from and to are inclusive, and a date without a time covers the whole day (UTC). A round trip counts once, by its outbound date.',
      'Cancelled bookings add nothing to revenue, because the share kept after the refund is not known here (known limitation).',
    ].join('\n\n'),
  })
  @ApiOkResponse({ type: ProviderAnalyticsDto })
  @ApiErrors({
    400: 'from or to missing or not a date, from after to, or an invalid type or page',
    401: NOT_LOGGED_IN,
    403: NOT_ADMIN,
  })
  providerAnalytics(
    @Query() query: ProviderAnalyticsQueryDto,
  ): Promise<ProviderAnalyticsDto> {
    return this.admin.providerAnalytics(query);
  }
}
