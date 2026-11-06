import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Patch,
  Res,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Response } from 'express';
import { clearAuthCookies } from '../auth/cookies';
import { AuthenticatedUser, CurrentUser, Roles } from '../auth/decorators';
import { ApiErrors, NOT_INTEGRATED, NOT_LOGGED_IN } from '../common/api-errors';
import { CurrentUserDto, toCurrentUser } from './dto/current-user.dto';
import { DeactivateAccountDto } from './dto/deactivate-account.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { Role } from './user.enums';
import { UsersService } from './users.service';

const PASSWORD_CHANGE_REQUIRED = 'Password change required';

@ApiTags('Users')
@ApiCookieAuth()
@Controller('users/me')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @ApiOperation({ summary: 'Get own account (ACC-11)' })
  @ApiOkResponse({ type: CurrentUserDto })
  @ApiErrors({ 401: NOT_LOGGED_IN, 403: PASSWORD_CHANGE_REQUIRED })
  get(@CurrentUser() user: AuthenticatedUser): CurrentUserDto {
    const { sessionId: _sessionId, ...currentUser } = user;
    return currentUser;
  }

  @Patch()
  @ApiOperation({
    summary: 'Edit name, phone and preferred currency (ACC-09)',
  })
  @ApiOkResponse({ type: CurrentUserDto })
  @ApiErrors({
    400: 'A field failed validation; nothing was saved',
    401: NOT_LOGGED_IN,
    403: PASSWORD_CHANGE_REQUIRED,
    501: NOT_INTEGRATED,
  })
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateProfileDto,
  ): Promise<CurrentUserDto> {
    return toCurrentUser(await this.users.updateProfile(user.id, dto));
  }

  @Delete()
  @Roles(Role.USER)
  @HttpCode(204)
  @ApiOperation({ summary: 'Deactivate own account (ACC-12)' })
  @ApiNoContentResponse({ description: 'Account deactivated' })
  @ApiErrors({
    400: 'Confirmation missing',
    401: NOT_LOGGED_IN,
    403: 'Not a registered user, or a password change is required',
    409: 'Account has upcoming confirmed bookings',
    501: NOT_INTEGRATED,
  })
  async deactivate(
    @CurrentUser() user: AuthenticatedUser,
    @Body() _dto: DeactivateAccountDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.users.deactivateSelf(user.id);
    clearAuthCookies(res);
  }
}
