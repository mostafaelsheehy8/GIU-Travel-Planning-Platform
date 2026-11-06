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
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser, Roles } from '../auth/decorators';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';
import { CurrentUserDto, toCurrentUser } from '../users/dto/current-user.dto';
import { ProviderType, Role } from '../users/user.enums';
import { AdminService } from './admin.service';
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
  async createModerator(
    @Body() dto: CreateModeratorDto,
  ): Promise<CurrentUserDto> {
    return toCurrentUser(await this.admin.createModerator(dto));
  }

  @Get('accounts')
  @ApiOperation({ summary: 'List, search and filter accounts (ACC-14)' })
  @ApiOkResponse({ type: AccountsPageDto })
  listAccounts(@Query() query: ListAccountsQueryDto): Promise<AccountsPageDto> {
    return this.admin.listAccounts(query);
  }

  @Post('users/:id/reset-password')
  @HttpCode(204)
  @ApiOperation({ summary: 'Set a temporary password (ACC-07a)' })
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
  suspend(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<void> {
    return this.admin.suspend(actor.id, id);
  }

  @Patch('accounts/:id/reactivate')
  @HttpCode(204)
  @ApiOperation({ summary: 'Reactivate a suspended account (ACC-15, ACC-16)' })
  reactivate(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<void> {
    return this.admin.reactivate(actor.id, id);
  }

  @Patch('providers/:type/:id/deactivate')
  @HttpCode(204)
  @ApiOperation({ summary: 'Deactivate a hotel or airline (ACC-15)' })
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
  reactivateProvider(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('type', new ParseEnumPipe(ProviderType)) type: ProviderType,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<void> {
    return this.admin.setProviderActive(actor.id, type, id, true);
  }

  @Get('bookings')
  @ApiOperation({ summary: 'Read-only list of all bookings (ACC-17)' })
  listBookings(@Query() query: ListBookingsQueryDto) {
    return this.admin.listBookings(query);
  }
}
