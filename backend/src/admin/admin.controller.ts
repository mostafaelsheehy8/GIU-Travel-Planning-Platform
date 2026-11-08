import {
  Body,
  Controller,
  Get,
  HttpCode,
  Header,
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
import {
  ApiErrors,
  NOT_ADMIN,
  NOT_INTEGRATED,
  NOT_LOGGED_IN,
} from '../common/api-errors';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';
import { CurrentUserDto, toCurrentUser } from '../users/dto/current-user.dto';
import { ProviderType, Role } from '../users/user.enums';
import { AdminService } from './admin.service';
import { AdminBookingsPageDto } from './dto/admin-bookings-page.dto';
import {
  AccountsPageDto,
  CreateModeratorDto,
  ListAccountsQueryDto,
  ListBookingsQueryDto,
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
    501: NOT_INTEGRATED,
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
    501: NOT_INTEGRATED,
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
    501: NOT_INTEGRATED,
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
    501: NOT_INTEGRATED,
  })
  listBookings(
    @Query() query: ListBookingsQueryDto,
  ): Promise<AdminBookingsPageDto> {
    return this.admin.listBookings(query);
  }

  @Get('bookings/export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="bookings.csv"')
  @ApiOperation({ summary: 'Export filtered bookings as CSV (ACC-17)' })
  async exportBookings(
    @Query() query: ListBookingsQueryDto,
  ): Promise<string> {
    return this.admin.exportBookings(query);
  }
}
